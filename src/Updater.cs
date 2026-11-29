using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Text;

namespace SAM.Modern
{
    /// <summary>
    /// 自动更新：下载新版 zip → 解压到临时目录 → 写一个批处理在进程退出后替换文件 → 重启。
    ///
    /// 为什么必须用批处理：正在运行的 exe / dll 被 Windows 锁住，本进程没法覆盖自己。
    /// 标准做法是启动一个脱离本进程的 cmd 脚本，等本进程退出（等 PID 消失）后再 robocopy 覆盖，
    /// 最后重新拉起新版本。脚本放在临时目录，替换完自己删掉。
    /// </summary>
    internal static class Updater
    {
        /// <summary>下载 zip 到临时目录。progress 回调 0..100，可能被高频调用，调用方自己节流。</summary>
        public static string Download(string url, Action<int> progress)
        {
            if (string.IsNullOrEmpty(url)) throw new InvalidOperationException("没有可下载的地址。");
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;

            string dir = Path.Combine(Path.GetTempPath(), "SAM.Modern.Update");
            Directory.CreateDirectory(dir);
            string zipPath = Path.Combine(dir, "update.zip");
            if (File.Exists(zipPath)) File.Delete(zipPath);

            var request = (HttpWebRequest)WebRequest.Create(url);
            request.UserAgent = "SAM.Modern/" + AppInfo.Version;
            request.Timeout = 30000;
            request.ReadWriteTimeout = 30000;
            request.KeepAlive = false;
            request.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;

            using (var response = (HttpWebResponse)request.GetResponse())
            {
                long total = response.ContentLength;
                using (var stream = response.GetResponseStream())
                using (var file = new FileStream(zipPath, FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    var buffer = new byte[81920];
                    long got = 0;
                    int lastPct = -1;
                    int read;
                    while ((read = stream.Read(buffer, 0, buffer.Length)) > 0)
                    {
                        file.Write(buffer, 0, read);
                        got += read;
                        if (total > 0 && progress != null)
                        {
                            int pct = (int)Math.Min(100, got * 100 / total);
                            if (pct != lastPct) { lastPct = pct; progress(pct); }
                        }
                    }
                }
            }
            Log.Write("update: downloaded " + zipPath + " (" + new FileInfo(zipPath).Length + " bytes)");
            return zipPath;
        }

        /// <summary>解压到临时目录，返回解压后的根目录（里面应有 SAM.Modern.exe）。</summary>
        public static string Extract(string zipPath)
        {
            string dir = Path.Combine(Path.GetTempPath(), "SAM.Modern.Update", "staged");
            if (Directory.Exists(dir)) Directory.Delete(dir, true);
            Directory.CreateDirectory(dir);
            ZipFile.ExtractToDirectory(zipPath, dir);

            // zip 里可能多包了一层目录（SAM-Modern-zhCN/...），找到真正含 exe 的那一层。
            if (File.Exists(Path.Combine(dir, "SAM.Modern.exe"))) return dir;
            foreach (string sub in Directory.GetDirectories(dir))
            {
                if (File.Exists(Path.Combine(sub, "SAM.Modern.exe"))) return sub;
            }
            throw new InvalidOperationException("更新包里没有找到 SAM.Modern.exe。");
        }

        /// <summary>
        /// 写一个「等本进程退出 → 覆盖安装目录 → 重启」的批处理并启动它。
        /// 脚本会自己等待 PID 消失，所以这里可以立刻返回，由调用方去关闭窗口。
        /// </summary>
        public static void LaunchInstaller(string stagedDir, string targetDir, string exePath, int waitPid)
        {
            string dir = Path.Combine(Path.GetTempPath(), "SAM.Modern.Update");
            Directory.CreateDirectory(dir);
            string script = Path.Combine(dir, "apply-update.cmd");

            var sb = new StringBuilder();
            sb.AppendLine("@echo off");
            sb.AppendLine("chcp 65001 >nul");
            sb.AppendLine("setlocal");
            // 等本进程退出（最多 60 秒）
            sb.AppendLine("set /a tries=0");
            sb.AppendLine(":waitloop");
            sb.AppendLine("tasklist /FI \"PID eq " + waitPid.ToString(CultureInfo.InvariantCulture) + "\" 2>nul | find \"" +
                waitPid.ToString(CultureInfo.InvariantCulture) + "\" >nul");
            sb.AppendLine("if not errorlevel 1 goto waitmore");
            sb.AppendLine("goto ready");
            sb.AppendLine(":waitmore");
            sb.AppendLine("set /a tries+=1");
            sb.AppendLine("if %tries% geq 120 goto ready");
            sb.AppendLine("timeout /t 1 /nobreak >nul");
            sb.AppendLine("goto waitloop");
            sb.AppendLine(":ready");
            sb.AppendLine("timeout /t 1 /nobreak >nul");
            // 用 robocopy 覆盖：/E 含子目录，/IS 覆盖已存在文件，失败重试 3 次
            sb.AppendLine("robocopy \"" + stagedDir + "\" \"" + targetDir + "\" /E /IS /R:3 /W:1 /NFL /NDL /NJH /NJS >nul");
            // 重新拉起新版本
            sb.AppendLine("start \"\" \"" + exePath + "\"");
            // 清理：staged 目录和自身
            sb.AppendLine("timeout /t 2 /nobreak >nul");
            sb.AppendLine("rmdir /s /q \"" + stagedDir + "\" 2>nul");
            sb.AppendLine("del /f /q \"" + script + "\" 2>nul");
            sb.AppendLine("endlocal");

            File.WriteAllText(script, sb.ToString(), new UTF8Encoding(false));
            var info = new ProcessStartInfo();
            info.FileName = "cmd.exe";
            info.Arguments = "/c \"" + script + "\"";
            info.UseShellExecute = false;
            info.CreateNoWindow = true;
            info.WindowStyle = ProcessWindowStyle.Hidden;
            Process.Start(info);
            Log.Write("update: installer launched, waiting for pid " + waitPid);
        }
    }
}
