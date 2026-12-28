# 変更を試すための環境を起動する。本番とは別のデータを使い、このPCからしか見えない
#   使い方:   trial.ps1              … 今のフォルダのコードで起動する（変更したら、もう一度実行すると入れ替わる）
#             trial.ps1 -FromBackup  … 一番新しいバックアップの意見や画像を、試す環境に写してから起動する
#             trial.ps1 -Stop        … 止める（試したデータは残る）
#             trial.ps1 -Reset       … 止めて、試したデータも消す
#   設定は .env.trial（最初の実行で作る）。AI を試すときだけ、そこに OPENROUTER_API_KEY を書く（費用がかかる）
param([switch]$FromBackup, [switch]$Stop, [switch]$Reset)
. "$PSScriptRoot\common.ps1"

$Project = 'idobata-trial'
$EnvFile = Join-Path $DeployDir '.env.trial'
$Web = 'http://localhost:18080'
$Admin = 'http://localhost:18081'
$AdminEmail = 'trial@example.com'

function New-Secret { -join ((1..2) | ForEach-Object { [Guid]::NewGuid().ToString('N') }) }

function Invoke-Trial {
    # -p が一番優先されるので、設定ファイルを書き間違えても本番のプロジェクトには触らない
    Invoke-Compose -p $Project --env-file $EnvFile @args
}

function Get-TrialValue([string]$name) {
    foreach ($line in (Get-Content $EnvFile -Encoding UTF8)) { if ($line -match "^$name=(.+)$") { return $Matches[1].Trim() } }
    throw ".env.trial に $name がありません。.env.trial を消すと、次の実行で作り直します。"
}

function Wait-Url([string]$url) {
    for ($i = 0; $i -lt 40; $i++) {
        try { if ((Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 5).StatusCode -eq 200) { return } } catch { }
        Start-Sleep -Seconds 1
    }
    throw "応答がありません: $url"
}

function Import-Backup {
    $from = Get-ChildItem (Join-Path $env:USERPROFILE 'idobata-backups') -Directory -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -match '^\d{4}-\d{2}-\d{2}_\d{6}$' } | Sort-Object Name -Descending | Select-Object -First 1
    if (-not $from) { throw 'バックアップがありません。先に本番のフォルダで scripts/backup.ps1 を実行してください。' }
    Write-Host "バックアップ $($from.Name) を、試す環境に写しています..."
    Invoke-Trial cp (Join-Path $from.FullName 'mongo.archive.gz') mongo:/tmp/trial.gz *> $null
    Invoke-Trial exec -T mongo mongorestore --quiet --drop --stopOnError --gzip --archive=/tmp/trial.gz *> $null
    # 本番の管理者のアカウントは使わない（下で試す用の管理者を作る）
    Invoke-Trial exec -T mongo mongosh --quiet idea_discussion_db --eval 'db.adminusers.deleteMany({})' *> $null
    Invoke-Trial exec -T mongo rm -f /tmp/trial.gz *> $null
    Invoke-Trial cp "$(Join-Path $from.FullName 'uploads')\." backend:/app/vision/idea-discussion/backend/uploads *> $null
}

try {
    Write-Host '=== いどばた 試す環境 ===' -ForegroundColor Cyan
    Wait-Docker
    if (-not (Test-Path $EnvFile)) {
        $text = @"
# 試す環境の設定（scripts/trial.ps1 が作ったもの。Git 管理外）
ENV_FILE=.env.trial
WEB_PORT=18080
ADMIN_PORT=18081
STATS_PORT=18082
JWT_SECRET=$(New-Secret)
JWT_EXPIRES_IN=1d
ADMIN_BOOTSTRAP_TOKEN=$(New-Secret)
TRIAL_ADMIN_PASSWORD=$((New-Secret).Substring(0, 16))
PYTHON_SERVICE_API_KEY=$(New-Secret)
# AI を試すときだけ書く（費用がかかる）。空なら、チャットやレポート作成は失敗する
OPENROUTER_API_KEY=
# Google に直接つなぐのを試すとき（Google AI Studio の API キー）
GEMINI_API_KEY=
"@
        [IO.File]::WriteAllText($EnvFile, $text.Replace("`r`n", "`n") + "`n")
    }

    if ($Reset) {
        Invoke-Trial down --volumes --remove-orphans
        Write-Host '試す環境を止めて、試したデータを消しました。本番には触っていません。' -ForegroundColor Green
        Exit-WithPause 0
    }
    if ($Stop) {
        Invoke-Trial stop
        Write-Host '試す環境を止めました（試したデータは残っています）。' -ForegroundColor Green
        Exit-WithPause 0
    }

    Write-Host '起動しています（最初は数分かかることがあります）...'
    Invoke-Trial up -d --build
    Invoke-Trial exec -T gateway nginx -s reload *> $null
    Wait-Url "$Web/api/health"
    if ($FromBackup) { Import-Backup; Invoke-Trial restart backend *> $null; Wait-Url "$Web/api/health" }

    # 管理者がいなければ作る
    $password = Get-TrialValue 'TRIAL_ADMIN_PASSWORD'
    $count = Invoke-Trial exec -T mongo mongosh --quiet idea_discussion_db --eval 'db.adminusers.countDocuments()' | Select-Object -Last 1
    if ([int]$count -eq 0) {
        $body = @{ email = $AdminEmail; password = $password; name = 'trial' } | ConvertTo-Json -Compress
        Invoke-WebRequest "$Admin/api/auth/initialize" -Method Post -Body $body -ContentType 'application/json' -UseBasicParsing -TimeoutSec 20 `
            -Headers @{ 'x-admin-bootstrap-token' = (Get-TrialValue 'ADMIN_BOOTSTRAP_TOKEN') } | Out-Null
    }

    Write-Host ''
    Write-Host '試す環境を起動しました（このPCからだけ見えます。本番とは別のデータです）。' -ForegroundColor Green
    Write-Host "  利用者画面: $Web"
    Write-Host "  管理画面  : $Admin （メール $AdminEmail / パスワードは .env.trial の TRIAL_ADMIN_PASSWORD）"
    Write-Host '  止めるには trial.ps1 -Stop、試したデータも消すには trial.ps1 -Reset'
    Exit-WithPause 0
} catch {
    Write-Host "エラー: $_" -ForegroundColor Red
    Exit-WithPause 1
}
