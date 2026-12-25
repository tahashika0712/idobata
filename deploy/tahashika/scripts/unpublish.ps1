# インターネット公開を停止する（アプリ自体と localhost:8080/8081 は動いたまま）
. "$PSScriptRoot\common.ps1"
try {
    Write-Host '=== いどばたビジョン 公開停止 ===' -ForegroundColor Cyan
    Wait-Docker
    Invoke-Compose --profile public stop cloudflared
    Invoke-Compose --profile public rm -f cloudflared
    Write-Host '公開を停止しました（外部からはアクセスできません）。' -ForegroundColor Green
    Write-Host 'ローカル確認用: http://localhost:8080 / http://localhost:8081'
    Exit-WithPause 0
} catch {
    Write-Host "エラー: $_" -ForegroundColor Red
    Exit-WithPause 1
}
