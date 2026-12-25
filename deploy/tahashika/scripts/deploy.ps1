# GitHub にある最新のコードを、このフォルダで動いているサイトに反映する（本番用のフォルダで実行する）
#   順番: 変更の確認 → GitHub の自動テストの確認 → バックアップ → ビルド → 入れ替え → 動作確認
#   ビルドが失敗したら入れ替えない。入れ替えた後の動作確認で問題が見つかったら、自動で前の版に戻す
#   使い方:   deploy.ps1            … 内容を見て、y を入力すると反映する（-Yes で確認を省く）
#             deploy.ps1 -Rollback  … 1 つ前の版に戻す（データは戻さない。データは restore.ps1 で戻す）
#             deploy.ps1 -Force     … 変更が無くても作り直す。前に失敗した版も、もう一度試す
#             deploy.ps1 -SkipCi    … GitHub の自動テストの結果を待たない
param([switch]$Yes, [switch]$Rollback, [switch]$Force, [switch]$SkipCi)
. "$PSScriptRoot\common.ps1"
# git と docker の日本語の出力を正しく読む
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false

$Repo = (Resolve-Path (Join-Path $DeployDir '..\..')).Path
$StateFile = Join-Path $DeployDir '.last-deploy.json'
$Services = 'backend', 'python-service', 'web', 'admin', 'stats'

function Invoke-Git {
    $ErrorActionPreference = 'Continue'
    $out = & git -c core.quotePath=false -C $Repo @args 2>&1 | ForEach-Object { "$_" }
    if ($LASTEXITCODE -ne 0) { throw "git $($args[0]) が失敗しました: $($out -join ' ')" }
    return $out
}

function Invoke-Docker {
    $ErrorActionPreference = 'Continue'
    $out = & docker @args 2>&1 | ForEach-Object { "$_" }
    if ($LASTEXITCODE -ne 0) { throw "docker $($args[0]) が失敗しました: $($out -join ' ')" }
    return $out
}

function Read-State {
    if (Test-Path $StateFile) { return (Get-Content $StateFile -Raw -Encoding UTF8 | ConvertFrom-Json) }
    return $null
}

function Save-State($state) { [IO.File]::WriteAllText($StateFile, ($state | ConvertTo-Json)) }

# 意見などの件数。入れ替えの前後で比べ、別の（空の）データにつながっていないかを確かめる
function Get-DataCounts {
    $js = "print(['themes','sharpquestions','problems','solutions','chatthreads','users'].map(c=>db[c].countDocuments()).join(','))"
    $line = Invoke-Compose exec -T mongo mongosh --quiet idea_discussion_db --eval $js | Select-Object -Last 1
    if ("$line" -notmatch '^\d+(,\d+){5}$') { throw 'データの件数を読み取れません' }
    return @("$line".Split(',') | ForEach-Object { [int]$_ })
}

function Get-Status([string]$url) {
    try { return [int](Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 15).StatusCode }
    catch { if ($_.Exception.Response) { return [int]$_.Exception.Response.StatusCode }; return 0 }
}

# 部品ごとの、再起動した回数と状態
function Get-Parts {
    $parts = @{}
    foreach ($id in (Invoke-Compose ps -aq)) {
        $v = "$(Invoke-Docker inspect --format '{{.Name}}|{{.Id}}|{{.RestartCount}}|{{.State.Status}}|{{.State.StartedAt}}' $id)".Split('|')
        $recent = $v[4] -match '^(\S{19})' -and ([DateTime]::UtcNow - [DateTime]::ParseExact($Matches[1], 's', $null)).TotalMinutes -lt 5
        $parts[$v[0].TrimStart('/')] = @{ Id = $v[1]; Restarts = [int]$v[2]; Running = $v[3] -eq 'running'; Recent = $recent }
    }
    return $parts
}

# 反映の前から止まっている、または再起動を繰り返している部品
function Get-Unstable([hashtable]$parts) {
    return @($parts.Keys | Where-Object { -not $parts[$_].Running -or ($parts[$_].Restarts -gt 0 -and $parts[$_].Recent) })
}

# 問題があれば、その内容を返す。無ければ何も返さない
function Test-Site([int[]]$before, [bool]$public, [hashtable]$parts) {
    $web = "http://localhost:$(Get-EnvValue 'WEB_PORT' '8080')"
    $admin = "http://localhost:$(Get-EnvValue 'ADMIN_PORT' '8081')"
    $ok = $false
    for ($i = 0; $i -lt 40 -and -not $ok; $i++) {
        $ok = (Get-Status "$web/api/health") -eq 200
        if (-not $ok) { Start-Sleep -Seconds 1 }
    }
    if (-not $ok) { return 'サーバーが応答しません' }
    foreach ($check in @("$web/", 200), @("$web/api/themes", 200), @("$admin/", 200), @("$admin/api/themes", 401)) {
        $status = Get-Status $check[0]
        if ($status -ne $check[1]) { return "$($check[0]) の応答が $status です（正しくは $($check[1])）" }
    }
    # 画面のプログラム本体も読めるか
    foreach ($site in $web, $admin) {
        $html = (Invoke-WebRequest "$site/" -UseBasicParsing -TimeoutSec 15).Content
        if ($html -notmatch 'src="(/assets/[^"]+\.js)"') { return "$site の画面にプログラムが含まれていません" }
        if ((Get-Status "$site$($Matches[1])") -ne 200) { return "$site の画面のプログラムを読めません" }
    }
    $after = Get-DataCounts
    for ($i = 0; $i -lt $before.Count; $i++) {
        if ($after[$i] -lt $before[$i]) { return "データの件数が減っています（前 $($before -join ',') / 後 $($after -join ',')）" }
    }
    if ($public) {
        $status = 0
        for ($i = 0; $i -lt 20 -and $status -ne 200; $i++) {
            $status = Get-Status "$PublicUrl/api/health"
            if ($status -ne 200) { Start-Sleep -Seconds 2 }
        }
        if ($status -ne 200) { return "$PublicUrl の応答が $status です" }
    }
    # 起動と停止を繰り返していないか（前から不安定だった部品は、今回の変更のせいではないので除く）
    Start-Sleep -Seconds 5
    $ignore = Get-Unstable $parts
    $now = Get-Parts
    foreach ($name in $parts.Keys) {
        if ($ignore -contains $name) { continue }
        $p = $now[$name]
        if (-not $p -or -not $p.Running) { return "$name が止まっています" }
        $base = if ($p.Id -eq $parts[$name].Id) { $parts[$name].Restarts } else { 0 }
        if ($p.Restarts -gt $base) { return "$name が再起動を繰り返しています" }
    }
}

function Start-Site([bool]$public) {
    if ($public) { Invoke-Compose --profile public up -d } else { Invoke-Compose up -d }
    # nginx の設定ファイルは差し替わると読み直されないので、入口は毎回作り直す（1〜2 秒）
    Invoke-Compose up -d --no-deps --force-recreate gateway
}

function Set-Images([string]$project, [string]$from, [string]$to) {
    foreach ($s in $Services) { Invoke-Docker tag "$project-${s}:$from" "$project-${s}:$to" | Out-Null }
}

function Restore-Version([string]$project, [string]$sha, [int[]]$before, [bool]$public, [hashtable]$parts) {
    Invoke-Git reset --hard $sha | Out-Null
    Set-Images $project 'previous' 'latest'
    Start-Site $public
    return (Test-Site $before $public $parts)
}

function Wait-Ci([string]$sha) {
    if ("$(Invoke-Git remote get-url origin)" -notmatch 'github\.com[/:]([^/]+/[^/]+?)(\.git)?$') { throw 'GitHub のリポジトリではないので、自動テストの結果を確認できません（-SkipCi で省略できます）。' }
    $url = "https://api.github.com/repos/$($Matches[1])/commits/$sha/check-runs"
    Write-Host 'GitHub の自動テストの結果を確認しています...'
    for ($i = 0; $i -lt 40; $i++) {
        $runs = @((Invoke-RestMethod $url -UseBasicParsing -TimeoutSec 20 -Headers @{ 'User-Agent' = 'idobata-deploy' }).check_runs)
        $bad = @($runs | Where-Object { $_.status -eq 'completed' -and $_.conclusion -notin 'success', 'skipped', 'neutral' })
        if ($bad) { throw "GitHub の自動テストに失敗しています: $(($bad | ForEach-Object { $_.name }) -join '、')" }
        if ($runs -and -not ($runs | Where-Object { $_.status -ne 'completed' })) { Write-Host '  合格'; return }
        Start-Sleep -Seconds 15
    }
    throw 'GitHub の自動テストが終わりません。時間をおいて、もう一度実行してください。'
}

$code = 1
try {
    Write-Host '=== いどばた 反映 ===' -ForegroundColor Cyan
    Wait-Docker
    if (Invoke-Git status --porcelain) { throw 'このフォルダに、コミットしていない変更があります。本番用のフォルダでは編集しないでください。' }

    # 今のデータにつながる設定になっているか
    $project = (Invoke-Compose config --format json | Out-String | ConvertFrom-Json).name
    if (-not (Invoke-Compose ps --status running -q mongo)) { throw "データベース（$project）が動いていません。このフォルダのサイトを先に起動してください。" }
    $before = Get-DataCounts
    $public = Test-LocalTunnel
    $parts = Get-Parts
    foreach ($name in (Get-Unstable $parts)) { Write-Host "注意: $name は、反映の前から止まっているか、再起動を繰り返しています。" -ForegroundColor Yellow }
    $state = Read-State
    $old = "$(Invoke-Git rev-parse HEAD)"

    if ($Rollback) {
        if (-not $state -or $state.current -ne $old) { throw '戻せる版の記録がありません。' }
        Write-Host "$($old.Substring(0, 7)) から、1 つ前の $($state.previous.Substring(0, 7)) に戻します。"
        if (-not $Yes -and (Read-Host '続けるには y を入力') -ne 'y') { throw '中止しました。何も変更していません。' }
        $problem = Restore-Version $project $state.previous $before $public $parts
        if ($problem) { throw "前の版に戻しましたが、問題があります: $problem" }
        Save-State @{ failed = $old }
        Write-Host '1 つ前の版に戻しました。' -ForegroundColor Green
        Exit-WithPause 0
    }

    Invoke-Git fetch origin | Out-Null
    $branch = "$(Invoke-Git rev-parse --abbrev-ref HEAD)"
    $new = "$(Invoke-Git rev-parse "origin/$branch")"
    if ($new -eq $old -and -not $Force) { Write-Host 'すでに最新です。' -ForegroundColor Green; Exit-WithPause 0 }
    if ($state -and $state.failed -eq $new -and -not $Force) { throw "この版（$($new.Substring(0, 7))）は、前に反映して元に戻しています。直してから、新しくプッシュしてください（-Force で再挑戦）。" }
    Invoke-Git merge-base --is-ancestor $old $new | Out-Null

    Write-Host "反映する変更（$($old.Substring(0, 7)) → $($new.Substring(0, 7))）:"
    Invoke-Git log --first-parent --format='  %h %s' "$old..$new" | ForEach-Object { Write-Host $_ }
    if (-not $SkipCi) { Wait-Ci $new }
    if (-not $Yes -and (Read-Host 'サイトに反映するには y を入力（入れ替えの間、数秒〜1分ほど止まります）') -ne 'y') { throw '中止しました。何も変更していません。' }

    Write-Host 'バックアップを取っています...'
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'backup.ps1')
    if ($LASTEXITCODE -notin 0, 3) { throw 'バックアップに失敗したため、中止しました。サイトは変更していません。' }

    # 今動いている部品に、戻すための印を付ける
    foreach ($s in $Services) {
        $id = "$(Invoke-Compose ps -q $s)"
        if (-not $id) { throw "$s が動いていないため、中止しました。サイトは変更していません。" }
        Invoke-Docker tag "$(Invoke-Docker inspect --format '{{.Image}}' $id)" "$project-${s}:previous" | Out-Null
    }

    Write-Host '新しい版を作っています（サイトは動いたままです）...'
    Invoke-Git merge --ff-only $new | Out-Null
    try { Invoke-Compose build }
    catch {
        Invoke-Git reset --hard $old | Out-Null
        Set-Images $project 'previous' 'latest'
        throw "新しい版を作れませんでした。サイトは前の版のまま動いています。$_"
    }

    Write-Host '入れ替えています...'
    $problem = $null
    try { Start-Site $public; $problem = Test-Site $before $public $parts } catch { $problem = "$_" }
    if ($problem) {
        Write-Host "問題が見つかったため、前の版に戻します: $problem" -ForegroundColor Yellow
        Save-State @{ failed = $new }
        $again = Restore-Version $project $old $before $public $parts
        if ($again) { throw "前の版に戻しましたが、まだ問題があります: $again" }
        throw '反映は取りやめました。サイトは前の版で動いています。'
    }
    Save-State @{ current = $new; previous = $old; time = (Get-Date -Format 's') }
    Write-Host ''
    Write-Host '反映しました。画面・ログインの保護・データの件数も確認済みです。' -ForegroundColor Green
    Write-Host '  元に戻すには deploy.ps1 -Rollback'
    $code = 0
} catch {
    Write-Host "エラー: $_" -ForegroundColor Red
}
Exit-WithPause $code
