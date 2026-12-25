# いどばたビジョンを Cloudflare Tunnel でインターネットに公開する（公開先は .env の PUBLIC_URL）
. "$PSScriptRoot\common.ps1"
try {
    Write-Host '=== いどばたビジョン 公開 ===' -ForegroundColor Cyan
    Test-TunnelConfig
    if ($PublicUrl -notmatch '^https://') { throw '.env の PUBLIC_URL に、公開する https:// の URL を設定してください。' }
    Wait-Docker
    if (-not (Confirm-DomainFree)) { Exit-WithPause 1 }

    $envText = Get-Content (Join-Path $DeployDir '.env') -Raw -Encoding UTF8
    if ($envText -notmatch '(?m)^OPENROUTER_API_KEY=\S+') {
        Write-Host '注意: .env の OPENROUTER_API_KEY が未設定のため、AIチャットは動きません。' -ForegroundColor Yellow
    }

    Write-Host 'アプリを起動しています...'
    Invoke-Compose up -d --build
    Write-Host 'Cloudflare Tunnel を接続しています...'
    Invoke-Compose --profile public up -d cloudflared

    $ok = $false
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Seconds 3
        try {
            $r = Invoke-WebRequest "$PublicUrl/api/health" -UseBasicParsing -TimeoutSec 10
            if ($r.StatusCode -eq 200) { $ok = $true; break }
        } catch { }
    }
    if ($ok) {
        Write-Host ''
        Write-Host '公開しました！' -ForegroundColor Green
        Write-Host "  ユーザー画面: $PublicUrl"
        Write-Host "  管理画面    : $AdminUrl"
        Write-Host '  停止するには scripts/unpublish.ps1 を実行してください。'
        Start-Process $PublicUrl
        Exit-WithPause 0
    } else {
        Write-Host 'トンネルは起動しましたが、まだ外部から応答を確認できません。1〜2分後にブラウザで開いてみてください。' -ForegroundColor Yellow
        Invoke-Compose --profile public logs --tail 20 cloudflared
        Exit-WithPause 1
    }
} catch {
    Write-Host "エラー: $_" -ForegroundColor Red
    Exit-WithPause 1
}
