# いどばたのデータを 1 つのフォルダにバックアップする（公開中でも止めずに実行できる）
#   中身: mongo.archive.gz（テーマ・チャット・設定など全データ）/ uploads（画像）/ chroma（分析用データ）/ stats.db（利用状況の統計）
#   保存先: %USERPROFILE%\idobata-backups\<日時>。新しい $Keep 個だけ残す。
#   -Install を付けると、毎日 4:00 に自動実行するタスクを登録する（管理者の PowerShell で実行）
#   -CopyTo <フォルダ> を付けると、成功後に zip 1 個にまとめてそこへもコピーする（Google ドライブなど。新しい $KeepCopies 個を残す）
#     例: backup.ps1 -Install -CopyTo 'G:\マイドライブ\idobata-backups'
param([switch]$Install, [int]$Keep = 14, [string]$CopyTo = '', [int]$KeepCopies = 30)
. "$PSScriptRoot\common.ps1"

$BackupRoot = Join-Path $env:USERPROFILE 'idobata-backups'
$LogFile = Join-Path $BackupRoot 'backup.log'
$TaskName = 'idobata-daily-backup'
# SSH 経由では USERDOMAIN が実際と違う値になるので、名前ではなく SID で本人を指定する
$Me = [Security.Principal.WindowsIdentity]::GetCurrent()

function Write-Log([string]$text) {
    $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $text"
    Write-Host $line
    Add-Content -Path $LogFile -Value $line -Encoding UTF8
}

function Initialize-BackupRoot {
    if (Test-Path $BackupRoot) { return }
    New-Item -ItemType Directory -Path $BackupRoot | Out-Null
    # チャット履歴を含むので、本人・管理者・SYSTEM だけが読めるようにする
    & icacls $BackupRoot /inheritance:r /grant "*$($Me.User.Value):(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
    if ($LASTEXITCODE -ne 0) { Remove-Item $BackupRoot; throw 'バックアップ先のアクセス権を設定できませんでした' }
}

function Copy-ToSecondPlace([string]$folder, [string]$name) {
    # 親フォルダが無い = ドライブが繋がっていない。勝手に別の場所へ作らない
    if (-not (Test-Path (Split-Path $CopyTo -Parent))) { throw "コピー先が見つかりません: $CopyTo（Google ドライブのアプリが動いているか確認）" }
    New-Item -ItemType Directory -Path $CopyTo -Force | Out-Null
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $tmp = Join-Path $BackupRoot "_作業中_$name.zip"
    $dest = Join-Path $CopyTo "idobata_$name.zip"
    try {
        [IO.Compression.ZipFile]::CreateFromDirectory($folder, $tmp)
        Copy-Item $tmp $dest
        if ((Get-FileHash $tmp).Hash -ne (Get-FileHash $dest).Hash) { throw 'コピーした zip の中身が一致しません' }
    } finally { Remove-Item $tmp -Force -ErrorAction SilentlyContinue }
    $zips = @(Get-ChildItem $CopyTo -File | Where-Object { $_.Name -match '^idobata_\d{4}-\d{2}-\d{2}_\d{6}\.zip$' } | Sort-Object Name -Descending)
    $zips | Select-Object -Skip $KeepCopies | Remove-Item -Force
    Write-Log "OK コピー $dest（$([math]::Round((Get-Item $dest).Length / 1MB, 1)) MB、保存数 $([math]::Min($zips.Count, $KeepCopies))）"
}

if ($Install) {
    Initialize-BackupRoot
    $arg = "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$PSCommandPath`""
    if ($CopyTo) { $arg += " -CopyTo `"$CopyTo`"" }
    $action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -Argument $arg
    $trigger = New-ScheduledTaskTrigger -Daily -At '04:00'
    # S4U: パスワードを保存せず、画面も出さずに本人として実行する
    $principal = New-ScheduledTaskPrincipal -UserId $Me.Name -LogonType S4U -RunLevel Highest
    # 4:00 に電源が切れていたら、次に起動したときに実行する
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
    Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'いどばたのデータを毎日バックアップする' -Force | Out-Null
    Write-Host "毎日 4:00 の自動バックアップを登録しました: $BackupRoot"
    exit 0
}

Initialize-BackupRoot
$env:DOCKER_HOST = 'npipe:////./pipe/dockerDesktopLinuxEngine'
$name = Get-Date -Format 'yyyy-MM-dd_HHmmss'
$work = Join-Path $BackupRoot "_作業中_$name"
try {
    New-Item -ItemType Directory -Path $work | Out-Null
    Invoke-Compose exec -T mongo mongodump --quiet --db idea_discussion_db --gzip --archive=/tmp/idobata-backup.gz
    Invoke-Compose cp mongo:/tmp/idobata-backup.gz (Join-Path $work 'mongo.archive.gz') *> $null
    Invoke-Compose exec -T mongo rm -f /tmp/idobata-backup.gz
    Invoke-Compose cp backend:/app/vision/idea-discussion/backend/uploads (Join-Path $work 'uploads') *> $null
    Invoke-Compose cp python-service:/data/chroma (Join-Path $work 'chroma') *> $null

    # 壊れていないか: gzip として最後まで読めること
    $in = [IO.File]::OpenRead((Join-Path $work 'mongo.archive.gz'))
    try {
        $gz = New-Object IO.Compression.GZipStream($in, [IO.Compression.CompressionMode]::Decompress)
        $buf = New-Object byte[] 65536; $total = 0
        while (($n = $gz.Read($buf, 0, $buf.Length)) -gt 0) { $total += $n }
    } finally { $in.Dispose() }
    if ($total -lt 1000) { throw 'データベースのバックアップが空です' }

    # 利用状況の統計。集計が止まっていても、本体のバックアップは成功させる
    $statsError = $null
    try {
        # 書き込み中でも整合の取れた写しを作る。接続元の対応表（短時間しか使わない）は含めない
        $js = "const {DatabaseSync:D}=require('node:sqlite'),f='/tmp/stats-backup.db';require('fs').rmSync(f,{force:true});new D('/data/stats.db').exec('VACUUM INTO \''+f+'\'');const d=new D(f);d.exec('DELETE FROM clients; VACUUM');if(d.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')process.exit(1)"
        try { Invoke-Compose exec -T stats node -e $js } catch { throw 'stats コンテナが動いていないか、統計データを読み取れません' }
        Invoke-Compose cp stats:/tmp/stats-backup.db (Join-Path $work 'stats.db') *> $null
        Invoke-Compose exec -T stats rm -f /tmp/stats-backup.db
        if ((Get-Item (Join-Path $work 'stats.db')).Length -lt 4096) { throw '統計データの写しが空です' }
    } catch {
        $statsError = "$_"
        Remove-Item (Join-Path $work 'stats.db') -Force -ErrorAction SilentlyContinue
    }

    Rename-Item $work $name
    # 古いものを消すのは、今回の分が完成してから（名前が日時のフォルダだけが対象）
    $done = @(Get-ChildItem $BackupRoot -Directory | Where-Object { $_.Name -match '^\d{4}-\d{2}-\d{2}_\d{6}$' } | Sort-Object Name -Descending)
    $done | Select-Object -Skip $Keep | Remove-Item -Recurse -Force
    Write-Log "OK $name（展開後 $([math]::Round($total / 1MB, 1)) MB、保存数 $([math]::Min($done.Count, $Keep))）"
    if ($statsError) { Write-Log "統計データだけ失敗（ほかのバックアップは成功） $statsError" }
} catch {
    Write-Log "失敗 $_"
    if (Test-Path $work) { Remove-Item $work -Recurse -Force }
    exit 1
}

if ($CopyTo) {
    try { Copy-ToSecondPlace (Join-Path $BackupRoot $name) $name }
    catch { Write-Log "コピー失敗（このPC内のバックアップは成功） $_"; exit 2 }
}
if ($statsError) { exit 3 }
exit 0
