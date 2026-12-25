# バックアップから、いどばたのデータを元に戻す（backup.ps1 と対になるもの）
#   戻すもの: mongo（テーマ・チャット・設定など）/ uploads（画像）/ chroma（分析用データ）/ stats（利用状況の統計）
#   使い方:   restore.ps1                          … 一覧から選ぶ
#             restore.ps1 -From <フォルダ か zip>    … Google ドライブの zip などを指定する
#             restore.ps1 -Only stats              … 一部だけ戻す（例: -Only uploads,chroma）
#   今のデータが残っていれば、先に自動でバックアップを取る。Docker のボリュームが全部消えた後でも使える。
#   公開・停止の状態は変えない（復元中の 1 分ほどは、サイトがエラー表示になる）
param([string]$From = '', [string[]]$Only = @('mongo', 'uploads', 'chroma', 'stats'), [switch]$Yes)
. "$PSScriptRoot\common.ps1"

$BackupRoot = Join-Path $env:USERPROFILE 'idobata-backups'
$Parts = [ordered]@{
    mongo   = @{ File = 'mongo.archive.gz';       Label = 'テーマ・チャット・設定など' }
    uploads = @{ File = 'uploads';                Label = '画像' }
    chroma  = @{ File = 'chroma\chroma.sqlite3';  Label = '分析用データ' }
    stats   = @{ File = 'stats.db';               Label = '利用状況の統計' }
}

function Select-Backup {
    $list = @(Get-ChildItem $BackupRoot -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^\d{4}-\d{2}-\d{2}_\d{6}$' } | Sort-Object Name -Descending)
    if (-not $list) { throw "このPCにバックアップがありません: $BackupRoot（Google ドライブの zip は -From で指定できます）" }
    Write-Host 'どの時点に戻しますか？'
    for ($i = 0; $i -lt $list.Count; $i++) { Write-Host ("  {0,2}: {1}" -f ($i + 1), $list[$i].Name) }
    $n = (Read-Host '番号') -as [int]
    if ($n -lt 1 -or $n -gt $list.Count) { throw '番号が正しくありません。何も変更していません。' }
    return $list[$n - 1].FullName
}

function Wait-Mongo {
    for ($i = 0; $i -lt 30; $i++) {
        try { Invoke-Compose exec -T mongo mongosh --quiet --eval 'db.runCommand({ping:1}).ok' *> $null; return } catch { Start-Sleep -Seconds 1 }
    }
    throw 'データベースが起動しません'
}

# ボリュームの中身をバックアップと入れ替え、全ファイルが一致することまで確かめる
function Copy-IntoVolume([string]$service, [string]$script) {
    Invoke-Compose run --rm -T --no-deps -v "${stage}:/backup:ro" --entrypoint sh $service -c "set -e; $script" *> $null
}

$stage = Join-Path $env:TEMP "idobata-restore-$(Get-Date -Format 'yyyyMMdd_HHmmss')"
$stopped = $false
$code = 1
try {
    Write-Host '=== いどばた 復元 ===' -ForegroundColor Cyan
    $Only = @($Only | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })
    foreach ($p in $Only) { if (-not $Parts.Contains($p)) { throw "-Only に指定できるのは $($Parts.Keys -join ' / ') です: $p" } }
    if (-not $From) { $From = Select-Backup }
    if (-not (Test-Path -LiteralPath $From)) { throw "バックアップが見つかりません: $From" }

    # 先に手元へ写す（途中で自動バックアップの整理により消えたり、ドライブが切れたりしても影響しないように）
    if ($From -like '*.zip') {
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        [IO.Compression.ZipFile]::ExtractToDirectory((Resolve-Path -LiteralPath $From).ProviderPath, $stage)
    } else { Copy-Item -LiteralPath $From $stage -Recurse }

    $targets = @()
    foreach ($p in $Parts.Keys) {
        if ($Only -notcontains $p) { continue }
        if (Test-Path (Join-Path $stage $Parts[$p].File)) { $targets += $p }
        else { Write-Host "注意: このバックアップには「$($Parts[$p].Label)」が入っていないため、今のまま残します。" -ForegroundColor Yellow }
    }
    if (-not $targets) { throw '戻せるデータがありません。' }

    Write-Host ''
    Write-Host "戻す元  : $From"
    Write-Host "戻すもの: $(($targets | ForEach-Object { $Parts[$_].Label }) -join '、')"
    Write-Host '今のデータは、この時点の内容に置き換わります。' -ForegroundColor Yellow
    if (-not $Yes -and (Read-Host '続けるには y を入力') -ne 'y') { throw '中止しました。何も変更していません。' }

    Wait-Docker
    # 無くなったボリュームとコンテナがあれば作る（動いているものには触らない）
    Invoke-Compose create --no-recreate *> $null
    Invoke-Compose start mongo *> $null
    Wait-Mongo

    if ($targets -contains 'mongo') {
        Invoke-Compose cp (Join-Path $stage 'mongo.archive.gz') mongo:/tmp/restore.gz *> $null
        # 壊れたバックアップで今のデータを消さないよう、別名のデータベースへ最後まで戻せるかを先に試す
        # （mongorestore --dryRun では、途中で切れたファイルを見つけられない）
        Write-Host 'バックアップが壊れていないか確認しています...'
        $drop = 'db.getSiblingDB(''idobata_restore_check'').dropDatabase()'
        Invoke-Compose exec -T mongo mongosh --quiet --eval $drop *> $null
        try { Invoke-Compose exec -T mongo mongorestore --quiet --stopOnError --gzip --archive=/tmp/restore.gz '--nsFrom=idea_discussion_db.*' '--nsTo=idobata_restore_check.*' *> $null }
        catch { throw 'このバックアップは壊れているため、中止しました。データは変更していません。別の日時のものを選んでください。' }
        finally { Invoke-Compose exec -T mongo mongosh --quiet --eval $drop *> $null }
    }

    $now = [int](Invoke-Compose exec -T mongo mongosh --quiet idea_discussion_db --eval 'db.themes.countDocuments()+db.users.countDocuments()+db.chatthreads.countDocuments()' | Select-Object -Last 1)
    if ($now -gt 0) {
        Write-Host '念のため、今の状態をバックアップしています...'
        & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'backup.ps1')
        if ($LASTEXITCODE -notin 0, 3) { throw '今の状態のバックアップに失敗したため、中止しました。データは変更していません。' }
    } else { Write-Host '今のデータベースは空なので、事前のバックアップは省略します。' }

    Write-Host '復元しています...'
    $stopped = $true
    Invoke-Compose stop gateway backend python-service stats *> $null
    foreach ($p in $targets) {
        switch ($p) {
            'mongo' { Invoke-Compose exec -T mongo mongorestore --quiet --drop --stopOnError --gzip --archive=/tmp/restore.gz *> $null }
            'uploads' { Copy-IntoVolume backend 'cd /app/vision/idea-discussion/backend/uploads; find . -mindepth 1 -delete; cp -r /backup/uploads/. .; diff -r /backup/uploads .' }
            'chroma' { Copy-IntoVolume python-service 'cd /data/chroma; find . -mindepth 1 -delete; cp -r /backup/chroma/. .; diff -r /backup/chroma .' }
            'stats' { Copy-IntoVolume stats 'rm -f /data/stats.db*; cp /backup/stats.db /data/stats.db; cmp /backup/stats.db /data/stats.db' }
        }
        Write-Host "  OK $($Parts[$p].Label)"
    }
    $code = 0
} catch {
    Write-Host "エラー: $_" -ForegroundColor Red
    if ($stopped) { Write-Host '途中で失敗しました。もう一度実行するか、直前に取ったバックアップを選んで元に戻してください。' -ForegroundColor Yellow }
} finally {
    if ($stopped) {
        try {
            Write-Host 'アプリを起動しています...'
            Invoke-Compose up -d --no-recreate *> $null
            $ok = $false
            for ($i = 0; $i -lt 40 -and -not $ok; $i++) {
                try { Invoke-Compose exec -T gateway wget -q -O /dev/null http://127.0.0.1/api/health *> $null; $ok = $true } catch { Start-Sleep -Seconds 2 }
            }
            if (-not $ok) { throw 'アプリが応答しません（docker compose logs backend を確認してください）' }
            Invoke-Compose exec -T mongo rm -f /tmp/restore.gz *> $null
        } catch { Write-Host "エラー: $_" -ForegroundColor Red; $code = 1 }
    }
    # チャット全文を含む写しを残さない
    if (Test-Path $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
}
if ($code -eq 0) {
    Write-Host '復元しました。画面を開いて内容を確認してください: http://localhost:8080' -ForegroundColor Green
    if (-not (Test-LocalTunnel)) { Write-Host 'いまは公開していません。公開するには scripts/publish.ps1 を実行してください。' }
}
Exit-WithPause $code
