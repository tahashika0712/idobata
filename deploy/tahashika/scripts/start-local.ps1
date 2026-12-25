# 公開せずにローカルだけで起動する（http://localhost:8080 / http://localhost:8081）
. "$PSScriptRoot\common.ps1"
try {
    Wait-Docker
    Invoke-Compose up -d --build
    Write-Host 'ローカルで起動しました（未公開）: http://localhost:8080 / 管理画面 http://localhost:8081' -ForegroundColor Green
    Start-Process 'http://localhost:8080'
    Exit-WithPause 0
} catch {
    Write-Host "エラー: $_" -ForegroundColor Red
    Exit-WithPause 1
}
