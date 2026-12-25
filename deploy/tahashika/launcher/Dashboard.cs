// いどばた 利用状況ダッシュボードの起動用アプリ
//   集計サーバーが動いていなければ Docker ごと起動し、専用ウィンドウ（Edge のアプリ表示）で開く。
//   公開・停止の状態は変えない。ビルドは scripts/build-dashboard.ps1
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("いどばた 利用状況")]
[assembly: AssemblyVersion("1.0.0.0")]

static class Program
{
    // localhost だと IPv6 を先に試して数秒待たされるため、IPv4 を直接指定する
    const string Url = "http://127.0.0.1:8082/";
    const string DockerDesktop = @"C:\Program Files\Docker\Docker\Docker Desktop.exe";
    static string error;

    [STAThread]
    static void Main()
    {
        Application.EnableVisualStyles();
        if (!Ready())
        {
            using (var f = new Form())
            {
                f.Text = "いどばた 利用状況";
                f.ClientSize = new Size(380, 96);
                f.FormBorderStyle = FormBorderStyle.FixedDialog;
                f.MaximizeBox = false;
                f.StartPosition = FormStartPosition.CenterScreen;
                f.Font = new Font("Yu Gothic UI", 10);
                f.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                var label = new Label { Left = 18, Top = 16, Width = 344, Height = 26, Text = "準備しています..." };
                var bar = new ProgressBar { Left = 18, Top = 52, Width = 344, Height = 14, Style = ProgressBarStyle.Marquee };
                f.Controls.Add(label);
                f.Controls.Add(bar);
                bool done = false;
                f.Shown += delegate
                {
                    var t = new Thread(delegate()
                    {
                        try { StartServer(delegate(string s) { Post(f, delegate { label.Text = s; }); }); }
                        catch (Exception e) { error = e.Message; }
                        done = true;
                        Post(f, f.Close);
                    });
                    t.IsBackground = true;
                    t.Start();
                };
                f.ShowDialog();
                if (!done) return; // 途中で閉じられた
            }
            if (error != null)
            {
                MessageBox.Show(error, "いどばた 利用状況", MessageBoxButtons.OK, MessageBoxIcon.Error);
                Environment.ExitCode = 1;
                return;
            }
        }
        OpenWindow();
    }

    static void Post(Form f, Action a)
    {
        try { f.BeginInvoke(a); } catch (InvalidOperationException) { }
    }

    static bool Ready()
    {
        try
        {
            var r = (HttpWebRequest)WebRequest.Create(Url + "healthz");
            r.Timeout = 2000;
            r.Proxy = null;
            using (var res = r.GetResponse())
            using (var s = new StreamReader(res.GetResponseStream()))
                return s.ReadToEnd() == "idobata-stats";
        }
        catch (WebException) { return false; }
    }

    static void StartServer(Action<string> status)
    {
        string dir = AppDomain.CurrentDomain.BaseDirectory;
        if (!File.Exists(Path.Combine(dir, "compose.yml")))
            throw new Exception("compose.yml が見つかりません。このアプリは deploy\\tahashika フォルダに置いたまま、ショートカットから起動してください。");
        string output;
        if (Run("info", dir, 20, out output) != 0)
        {
            status("Docker Desktop を起動しています...（数分かかることがあります）");
            if (!File.Exists(DockerDesktop)) throw new Exception("Docker Desktop が見つかりません。");
            Process.Start(DockerDesktop);
            var limit = DateTime.Now.AddMinutes(4);
            while (Run("info", dir, 20, out output) != 0)
            {
                if (DateTime.Now > limit) throw new Exception("Docker Desktop が起動しませんでした。手動で起動してから、もう一度開いてください。");
                Thread.Sleep(2000);
            }
        }
        status("集計サーバーを起動しています...");
        if (Run("compose up -d --no-deps --no-recreate stats", dir, 300, out output) != 0)
            throw new Exception("集計サーバーを起動できませんでした。\n\n" + (output.Length > 800 ? output.Substring(output.Length - 800) : output));
        for (int i = 0; i < 30; i++)
        {
            if (Ready()) return;
            Thread.Sleep(1000);
        }
        throw new Exception("集計サーバーが応答しません。Docker Desktop で idobata-tahashika の stats を確認してください。");
    }

    static int Run(string args, string dir, int seconds, out string output)
    {
        var text = new System.Text.StringBuilder();
        using (var p = new Process())
        {
            p.StartInfo = new ProcessStartInfo("docker", args)
            {
                WorkingDirectory = dir,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = System.Text.Encoding.UTF8,
                StandardErrorEncoding = System.Text.Encoding.UTF8
            };
            DataReceivedEventHandler h = delegate(object s, DataReceivedEventArgs e) { if (e.Data != null) lock (text) text.AppendLine(e.Data); };
            p.OutputDataReceived += h;
            p.ErrorDataReceived += h;
            try { p.Start(); }
            catch (System.ComponentModel.Win32Exception) { throw new Exception("docker コマンドが見つかりません。Docker Desktop を確認してください。"); }
            p.BeginOutputReadLine();
            p.BeginErrorReadLine();
            bool exited = p.WaitForExit(seconds * 1000);
            if (!exited) try { p.Kill(); } catch (InvalidOperationException) { }
            lock (text) output = text.ToString();
            return exited ? p.ExitCode : -1;
        }
    }

    static void OpenWindow()
    {
        foreach (var root in new[] { Environment.SpecialFolder.ProgramFilesX86, Environment.SpecialFolder.ProgramFiles })
        {
            string edge = Path.Combine(Environment.GetFolderPath(root), @"Microsoft\Edge\Application\msedge.exe");
            if (!File.Exists(edge)) continue;
            Process.Start(edge, "--app=" + Url + " --window-size=1280,900");
            return;
        }
        Process.Start(Url);
    }
}
