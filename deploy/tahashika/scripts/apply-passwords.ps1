# admin-credentials.txt に書かれた管理画面のログイン用パスワードを、実際の管理者アカウントに反映する
# （データベースを直接更新する。再起動不要・公開状態は変えない）
. "$PSScriptRoot\common.ps1"

function Get-Credentials {
    $path = Join-Path $DeployDir 'admin-credentials.txt'
    if (-not (Test-Path $path)) { throw "admin-credentials.txt が見つかりません: $path" }
    $email = $null; $pw = $null
    foreach ($raw in (Get-Content $path -Encoding UTF8)) {
        if ($raw.Trim() -match '^(メール|パスワード)\s*[:：]\s*(.*)$') {
            $val = $Matches[2].Trim()
            if ($Matches[1] -eq 'メール' -and -not $email) { $email = $val }
            if ($Matches[1] -eq 'パスワード' -and -not $pw) { $pw = $val }
        }
    }
    if (-not $email -or -not $pw) { throw '「メール:」「パスワード:」の行が読み取れません。' }
    if ($pw.Length -lt 12) { throw 'パスワードは12文字以上にしてください（インターネットに公開される管理画面のため）。' }
    return @{ Email = $email; Password = $pw }
}

function Test-Login($email, $pw) {
    $body = [Text.Encoding]::UTF8.GetBytes((@{ email = $email; password = $pw } | ConvertTo-Json -Compress))
    try {
        $r = Invoke-WebRequest 'http://localhost:8081/api/auth/login' -Method Post -Body $body -ContentType 'application/json; charset=utf-8' -UseBasicParsing -TimeoutSec 15
        return $r.StatusCode -eq 200
    } catch { return $false }
}

try {
    Write-Host '=== いどばた 管理画面パスワード反映 ===' -ForegroundColor Cyan
    $c = Get-Credentials
    Write-Host "対象アカウント: $($c.Email)"
    Wait-Docker

    # アプリが止まっていればローカルで起動（公開状態は変えない）
    Push-Location $DeployDir
    $ErrorActionPreference = 'Continue'
    $running = (& docker compose ps --status running --services 2>$null) -join ' '
    $ErrorActionPreference = 'Stop'
    Pop-Location
    if ($running -notmatch '\bbackend\b' -or $running -notmatch '\bgateway\b') {
        Write-Host 'アプリが起動していないため、ローカルで起動します...'
        Invoke-Compose up -d
        Start-Sleep -Seconds 8
    }

    # バックエンドのコンテナ内で管理者アカウントのパスワードを更新する
    # （パスワードは標準入力で渡し、コマンドラインや画面には出さない）
    $js = "import mongoose from 'mongoose'; import AdminUser from './models/AdminUser.js'; let r=''; for await (const c of process.stdin) r+=c; const d=JSON.parse(r.trim().replace(/^\uFEFF/,'')); await mongoose.connect(process.env.MONGODB_URI); const u=await AdminUser.findOne({email:d.email}); if(!u){console.log('NOUSER'); process.exit(2);} u.password=d.password; await u.save(); await mongoose.disconnect(); console.log('UPDATED');"
    $payload = @{ email = $c.Email; password = $c.Password } | ConvertTo-Json -Compress
    $OutputEncoding = New-Object System.Text.UTF8Encoding $false
    $ErrorActionPreference = 'Continue'
    $out = $payload | & docker compose -f (Join-Path $DeployDir 'compose.yml') exec -T backend node --input-type=module -e $js 2>&1
    $code = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
    $text = $out -join "`n"
    if ($text -match 'NOUSER') {
        throw "管理者アカウント $($c.Email) がデータベースにありません。メールアドレスは変更できないので、元のアドレスに戻してください。"
    }
    if ($code -ne 0 -or $text -notmatch 'UPDATED') {
        # 出力にはパスワードが含まれうるので表示しない
        throw "パスワードの更新に失敗しました（終了コード $code）。アプリが動いているか確認してから、もう一度実行してください。"
    }

    Write-Host ''
    if (Test-Login $c.Email $c.Password) {
        Write-Host '反映しました。新しいパスワードでログインできることを確認しました。' -ForegroundColor Green
        Write-Host '（すでにログイン中の画面は、ログイン期限が切れるまでそのまま使えます）'
        Exit-WithPause 0
    } else {
        Write-Host '更新はしましたが、ログイン確認に失敗しました。1分ほど待ってから管理画面で試してください（ログインの回数制限の可能性）。' -ForegroundColor Yellow
        Exit-WithPause 1
    }
} catch {
    Write-Host "エラー: $_" -ForegroundColor Red
    Exit-WithPause 1
}
