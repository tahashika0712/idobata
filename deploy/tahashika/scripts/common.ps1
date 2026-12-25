$ErrorActionPreference = 'Stop'
$DeployDir = Split-Path -Parent $PSScriptRoot
# 公開 URL は .env の PUBLIC_URL / ADMIN_URL から読む
function Get-EnvValue([string]$name, [string]$default) {
    $file = Join-Path $DeployDir '.env'
    if (Test-Path $file) {
        foreach ($line in (Get-Content $file -Encoding UTF8)) {
            if ($line -match "^$name=(\S+)") { return $Matches[1].Trim('"', "'").TrimEnd('/') }
        }
    }
    return $default
}
$PublicUrl = Get-EnvValue 'PUBLIC_URL' 'http://localhost:8080'
$AdminUrl = Get-EnvValue 'ADMIN_URL' 'http://localhost:8081'

function Wait-Docker {
    # PowerShell 5.1 ではネイティブコマンドの stderr リダイレクトが Stop 時に例外化するため一時的に緩める
    $ErrorActionPreference = 'Continue'
    docker info *> $null
    if ($LASTEXITCODE -eq 0) { return }
    Write-Host 'Docker Desktop を起動しています...' -ForegroundColor Yellow
    Start-Process 'C:\Program Files\Docker\Docker\Docker Desktop.exe'
    for ($i = 0; $i -lt 90; $i++) {
        Start-Sleep -Seconds 2
        docker info *> $null
        if ($LASTEXITCODE -eq 0) { return }
    }
    throw 'Docker Desktop が起動しませんでした。手動で起動してから再実行してください。'
}

function Invoke-Compose {
    # docker compose は進捗を stderr に出すため、ここでは Stop にしない（終了コードで判定する）
    $ErrorActionPreference = 'Continue'
    Push-Location $DeployDir
    try {
        & docker compose @args
        if ($LASTEXITCODE -ne 0) { throw "docker compose $args が失敗しました" }
    } finally { Pop-Location }
}

function Test-TunnelConfig {
    $cfg = Join-Path $DeployDir 'cloudflared\config.yml'
    $cred = Join-Path $DeployDir 'cloudflared\credentials.json'
    if (-not (Test-Path $cfg) -or -not (Test-Path $cred)) {
        throw "Cloudflare Tunnel の設定が見つかりません（$cfg / $cred）。README の「インターネットに公開する」を参照してください。"
    }
}

# ドメインが今どこかで公開されているかを外側から調べる
#   Free    … どのPCも公開していない（Cloudflare がトンネル未接続のエラー 530 を返す）
#   InUse   … どこかのPCのトンネルが繋がっている（アプリの不調で 502 などが返る場合も含む）
#   Unknown … 応答が無く判定できない（ネット接続や DNS の問題など）
function Get-PublicState([string]$Url = "$PublicUrl/api/health") {
    try {
        Invoke-WebRequest $Url -UseBasicParsing -TimeoutSec 15 | Out-Null
        return 'InUse'
    } catch {
        $res = $_.Exception.Response
        if (-not $res) { return 'Unknown' }
        if ([int]$res.StatusCode -eq 530) { return 'Free' }
        return 'InUse'
    }
}

# このPCのトンネルが動いているか
function Test-LocalTunnel {
    $ErrorActionPreference = 'Continue'
    Push-Location $DeployDir
    try { return [bool](& docker compose --profile public ps --status running -q cloudflared 2>$null) }
    finally { Pop-Location }
}

# 別のPCが公開中なら警告して $false を返す（2台同時公開は書き込みが2台に分かれ、データが食い違うため）
function Confirm-DomainFree {
    if (Test-LocalTunnel) { return $true }   # このPCが公開中（再実行・更新の反映）
    Write-Host 'ほかのPCが公開していないか確認しています...'
    switch (Get-PublicState) {
        'Free' { return $true }
        'InUse' {
            Write-Host ''
            Write-Host "警告: $PublicUrl は、別のPCですでに公開されています。" -ForegroundColor Red
            Write-Host '2台で同時に公開すると、書き込みが2台に分かれてデータが食い違うため、中止しました。' -ForegroundColor Yellow
            Write-Host 'このPCから公開したい場合は、先に公開中のPCで scripts/unpublish.ps1 を実行してください。'
            return $false
        }
        default {
            Write-Host '注意: ほかのPCが公開中かどうかを確認できませんでした（ネット接続を確認してください）。' -ForegroundColor Yellow
            if ($env:IDOBATA_NO_PAUSE -eq '1') { return $false }
            return ((Read-Host 'ほかのPCで公開していないと確かな場合だけ y を入力して続行') -eq 'y')
        }
    }
}

function Exit-WithPause([int]$code = 0) {
    Write-Host ''
    # IDOBATA_NO_PAUSE=1 のときは待たずに終了（自動テスト用）
    if ($env:IDOBATA_NO_PAUSE -ne '1') { Read-Host 'Enter キーで閉じます' | Out-Null }
    exit $code
}

[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
