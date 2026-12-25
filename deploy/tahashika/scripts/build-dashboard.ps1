# 利用状況ダッシュボードの EXE を作り、デスクトップにショートカットを置く（Windows 標準のコンパイラだけで作れる）
. "$PSScriptRoot\common.ps1"
try {
    $exe = Join-Path $DeployDir 'IdobataDashboard.exe'
    $src = Join-Path $DeployDir 'launcher\Dashboard.cs'
    $ico = Join-Path $env:TEMP 'idobata-dashboard.ico'

    # アイコン（棒グラフ）を PNG で描いて .ico に包む
    Add-Type -AssemblyName System.Drawing
    $bmp = New-Object Drawing.Bitmap 256, 256
    $g = [Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = 'AntiAlias'
    $path = New-Object Drawing.Drawing2D.GraphicsPath
    $path.AddArc(8, 8, 100, 100, 180, 90); $path.AddArc(148, 8, 100, 100, 270, 90)
    $path.AddArc(148, 148, 100, 100, 0, 90); $path.AddArc(8, 148, 100, 100, 90, 90); $path.CloseFigure()
    $g.FillPath((New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(37, 125, 224))), $path)
    $pen = New-Object Drawing.Pen ([Drawing.Color]::White), 32
    $pen.StartCap = 'Round'; $pen.EndCap = 'Round'
    $g.DrawLine($pen, 74, 188, 74, 140); $g.DrawLine($pen, 128, 188, 128, 68); $g.DrawLine($pen, 182, 188, 182, 106)
    $g.Dispose()
    $ms = New-Object IO.MemoryStream
    $bmp.Save($ms, [Drawing.Imaging.ImageFormat]::Png)
    $png = $ms.ToArray()
    [byte[]]$head = 0,0,1,0,1,0, 0,0,0,0,1,0,32,0
    [IO.File]::WriteAllBytes($ico, $head + [BitConverter]::GetBytes([int]$png.Length) + [BitConverter]::GetBytes([int]22) + $png)

    & "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /codepage:65001 /target:winexe /optimize "/win32icon:$ico" "/out:$exe" /r:System.Windows.Forms.dll /r:System.Drawing.dll $src
    if ($LASTEXITCODE -ne 0) { throw 'EXE を作れませんでした（ダッシュボードを開く小さな画面が出ていたら閉じてください）。' }

    $lnk = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'いどばた 利用状況.lnk'))
    $lnk.TargetPath = $exe
    $lnk.WorkingDirectory = $DeployDir
    $lnk.IconLocation = "$exe,0"
    $lnk.Save()
    Write-Host "作成しました: $exe" -ForegroundColor Green
    Write-Host 'デスクトップの「いどばた 利用状況」から起動できます。'
    Exit-WithPause 0
} catch {
    Write-Host "エラー: $_" -ForegroundColor Red
    Exit-WithPause 1
}
