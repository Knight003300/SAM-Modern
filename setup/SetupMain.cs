using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Text;
using System.Windows.Forms;
using Microsoft.Win32;

namespace SAM.Modern.Setup
{
    /// <summary>
    /// SAM Modern 安装程序。
    ///
    /// 单文件 exe：所有要释放的文件都作为嵌入资源（Payload/...）打进程序集，
    /// 运行时按资源清单逐个解出来。这样发布时只需要一个 Setup.exe，不用再附带 zip。
    ///
    /// 安装做的事：
    ///   1. 选目录（默认 %LOCALAPPDATA%\Programs\SAM Modern）
    ///   2. 释放文件到目标目录
    ///   3. 建桌面 / 开始菜单快捷方式（用 WScript.Shell COM，不依赖额外库）
    ///   4. 写 HKCU 卸载注册表项（控制面板「应用和功能」能看到「卸载」）
    ///   5. 复制一份卸载程序到安装目录
    ///
    /// 全部写在 HKCU、用户目录，不需要管理员权限。
    /// </summary>
    internal static class Program
    {
        private const string AppName = "SAM Modern";
        private const string ExeName = "SAM.Modern.exe";
        private const string UninstallExe = "Uninstall.exe";
        private const string UninstallRegPath = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\SAM Modern";

        internal static readonly string DefaultDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "SAM Modern");

        [STAThread]
        private static void Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            // 安装目录里的 Uninstall.exe 就是本程序改名而来，带 /uninstall 走卸载流程。
            if (IsUninstallMode(args))
            {
                bool quiet = HasSwitch(args, "S");
                InstallDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
                try { Uninstall(quiet); }
                catch (Exception e)
                {
                    if (!quiet) MessageBox.Show("卸载时出错：" + e.Message, AppName, MessageBoxButtons.OK, MessageBoxIcon.Error);
                    Environment.ExitCode = 1;
                }
                // 卸载程序自己也在安装目录里，删不掉自己：交给 cmd 延迟删除。
                SelfDelete(InstallDir);
                return;
            }

            // 静默安装给自动化用：/S /D=路径。winexe 没有 stdout，结果写到临时日志，
            // 出错时错误也写进去，方便排查（Setup.exe 本身是 GUI 子系统）。
            if (HasSwitch(args, "S"))
            {
                string silentDir = DirFromArgs(args) ?? DefaultDir;
                try
                {
                    int n = Install(silentDir, true, true);
                    WriteSilentLog("OK installed " + n + " files to " + silentDir);
                }
                catch (Exception e)
                {
                    WriteSilentLog("FAIL " + e);
                    Environment.ExitCode = 1;
                }
                return;
            }
            Application.Run(new SetupForm());
        }

        private static void WriteSilentLog(string text)
        {
            try
            {
                string f = Path.Combine(Path.GetTempPath(), "sam-setup.log");
                File.WriteAllText(f, DateTime.Now.ToString("s") + "  " + text, Encoding.UTF8);
            }
            catch (Exception) { }
        }

        /// <summary>卸载器删不掉正在运行的自己，用 cmd 等进程退出后再删 exe 和空目录。</summary>
        private static void SelfDelete(string dir)
        {
            try
            {
                string self = Assembly.GetExecutingAssembly().Location;
                string bat = Path.Combine(Path.GetTempPath(), "sam-uninstall-" + Guid.NewGuid().ToString("N") + ".cmd");
                var sb = new StringBuilder();
                sb.AppendLine("@echo off");
                sb.AppendLine("timeout /t 2 /nobreak >nul");
                sb.AppendLine("del /f /q \"" + self + "\" 2>nul");
                sb.AppendLine("rmdir /s /q \"" + dir + "\" 2>nul");
                sb.AppendLine("del /f /q \"" + bat + "\" 2>nul");
                File.WriteAllText(bat, sb.ToString(), Encoding.Default);
                Process.Start(new ProcessStartInfo
                {
                    FileName = "cmd.exe",
                    Arguments = "/c \"" + bat + "\"",
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    WindowStyle = ProcessWindowStyle.Hidden
                });
            }
            catch (Exception) { }
        }

        private static bool HasSwitch(string[] args, string name)
        {
            foreach (string a in args)
                if (string.Equals(a, "/" + name, StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(a, "-" + name, StringComparison.OrdinalIgnoreCase)) return true;
            return false;
        }

        private static string DirFromArgs(string[] args)
        {
            foreach (string a in args)
            {
                if (a.StartsWith("/D=", StringComparison.OrdinalIgnoreCase) ||
                    a.StartsWith("-D=", StringComparison.OrdinalIgnoreCase))
                    return a.Substring(3).Trim('"');
            }
            return null;
        }

        internal static string InstallDir { get; set; }

        /// <summary>真正执行安装，返回释放的文件数。供 UI 和静默模式共用。</summary>
        internal static int Install(string dir, bool desktop, bool startMenu)
        {
            dir = Path.GetFullPath(dir);
            Directory.CreateDirectory(dir);

            Assembly asm = Assembly.GetExecutingAssembly();
            string[] names = asm.GetManifestResourceNames();
            int count = 0;

            foreach (string res in names)
            {
                if (res.StartsWith("Payload/", StringComparison.Ordinal) == false) continue;
                string rel = res.Substring("Payload/".Length);
                // 资源名里的目录分隔符统一用 /，还原成磁盘路径
                rel = rel.Replace('/', Path.DirectorySeparatorChar);
                string dest = Path.Combine(dir, rel);
                string destDir = Path.GetFullPath(Path.Combine(dir, Path.GetDirectoryName(rel) ?? ""));
                string rootDir = Path.GetFullPath(dir);
                // 防路径穿越：目标必须落在安装目录内
                if (destDir.StartsWith(rootDir, StringComparison.OrdinalIgnoreCase) == false)
                    throw new InvalidOperationException("非法资源路径：" + rel);

                Directory.CreateDirectory(destDir);
                using (Stream src = asm.GetManifestResourceStream(res))
                {
                    if (src == null) continue;
                    using (var dst = new FileStream(dest, FileMode.Create, FileAccess.Write, FileShare.None))
                    {
                        byte[] buf = new byte[81920];
                        int read;
                        while ((read = src.Read(buf, 0, buf.Length)) > 0) dst.Write(buf, 0, read);
                    }
                }
                count++;
            }

            string exePath = Path.Combine(dir, ExeName);
            if (File.Exists(exePath) == false)
                throw new InvalidOperationException("安装包缺少主程序 " + ExeName);

            // 卸载程序：本 exe 带 /uninstall 运行时就是卸载器；复制一份改名放进去。
            string self = Assembly.GetExecutingAssembly().Location;
            string unPath = Path.Combine(dir, UninstallExe);
            if (string.Equals(Path.GetFullPath(self), Path.GetFullPath(unPath), StringComparison.OrdinalIgnoreCase) == false)
            {
                try { File.Copy(self, unPath, true); } catch (Exception) { }
            }

            WriteUninstallRegistry(dir, exePath, count);
            if (desktop) CreateShortcut(
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), AppName + ".lnk"), exePath, dir);
            if (startMenu) CreateShortcut(
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.StartMenu), "Programs", AppName + ".lnk"), exePath, dir);

            return count;
        }

        private static void WriteUninstallRegistry(string dir, string exePath, int fileCount)
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.CreateSubKey(UninstallRegPath))
                {
                    if (key == null) return;
                    key.SetValue("DisplayName", AppName, RegistryValueKind.String);
                    key.SetValue("DisplayVersion", AppVersion, RegistryValueKind.String);
                    key.SetValue("Publisher", "Knight003300", RegistryValueKind.String);
                    key.SetValue("InstallLocation", dir, RegistryValueKind.String);
                    key.SetValue("DisplayIcon", exePath + ",0", RegistryValueKind.String);
                    key.SetValue("UninstallString", "\"" + Path.Combine(dir, UninstallExe) + "\" /uninstall", RegistryValueKind.String);
                    key.SetValue("QuietUninstallString", "\"" + Path.Combine(dir, UninstallExe) + "\" /uninstall /S", RegistryValueKind.String);
                    key.SetValue("NoModify", 1, RegistryValueKind.DWord);
                    key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                    key.SetValue("EstimatedSize", (int)(EstimatePayloadSize() / 1024), RegistryValueKind.DWord);
                }
            }
            catch (Exception) { /* 注册表写不了不影响安装本身 */ }
        }

        private static long EstimatePayloadSize()
        {
            long sum = 0;
            Assembly asm = Assembly.GetExecutingAssembly();
            foreach (string res in asm.GetManifestResourceNames())
            {
                if (!res.StartsWith("Payload/", StringComparison.Ordinal)) continue;
                using (Stream s = asm.GetManifestResourceStream(res)) { if (s != null) sum += s.Length; }
            }
            return sum;
        }

        private static void CreateShortcut(string lnkPath, string target, string workDir)
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(lnkPath));
                // WScript.Shell 是系统自带的 COM，不用引额外程序集
                Type t = Type.GetTypeFromProgID("WScript.Shell");
                if (t == null) return;
                object shell = Activator.CreateInstance(t);
                object lnk = t.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { lnkPath });
                Type lt = lnk.GetType();
                lt.InvokeMember("TargetPath", BindingFlags.SetProperty, null, lnk, new object[] { target });
                lt.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, lnk, new object[] { workDir });
                lt.InvokeMember("IconLocation", BindingFlags.SetProperty, null, lnk, new object[] { target + ",0" });
                lt.InvokeMember("Description", BindingFlags.SetProperty, null, lnk, new object[] { "Steam 成就管理器 · SAM Modern" });
                lt.InvokeMember("Save", BindingFlags.InvokeMethod, null, lnk, null);
            }
            catch (Exception) { /* 快捷方式失败不致命 */ }
        }

        private static void RemoveShortcuts()
        {
            try
            {
                string d = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), AppName + ".lnk");
                string s = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.StartMenu), "Programs", AppName + ".lnk");
                if (File.Exists(d)) File.Delete(d);
                if (File.Exists(s)) File.Delete(s);
            }
            catch (Exception) { }
        }

        private static void RemoveUninstallRegistry()
        {
            try { Registry.CurrentUser.DeleteSubKeyTree(UninstallRegPath, false); }
            catch (Exception) { }
        }

        /// <summary>卸载：删掉安装目录里的文件、快捷方式、注册表项，最后自删 exe。</summary>
        internal static int Uninstall(bool silent)
        {
            string dir = InstallDir ?? AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            if (!silent)
            {
                DialogResult r = MessageBox.Show(
                    "确定要卸载 " + AppName + " 吗？\n\n安装目录：" + dir + "\n\n程序文件和快捷方式会被删除，Steam 成就数据不会受影响。",
                    "卸载 " + AppName, MessageBoxButtons.OKCancel, MessageBoxIcon.Question);
                if (r != DialogResult.OK) return -1;
            }

            RemoveShortcuts();
            RemoveUninstallRegistry();

            // 逐个删（不 Delete 整个目录，避免用户往里放过自己的东西时误删整个文件夹）
            int removed = 0;
            try
            {
                foreach (string f in Directory.GetFiles(dir, "*", SearchOption.AllDirectories))
                {
                    try { File.Delete(f); removed++; } catch (Exception) { }
                }
            }
            catch (Exception) { }

            if (!silent)
                MessageBox.Show("已卸载 " + AppName + "，共删除 " + removed + " 个文件。", "卸载完成",
                    MessageBoxButtons.OK, MessageBoxIcon.Information);
            return removed;
        }

        /// <summary>版本号放在资源里，由构建脚本写入 Payload/version.txt。</summary>
        internal static string AppVersion
        {
            get
            {
                try
                {
                    using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("Payload/version.txt"))
                    using (var r = new StreamReader(s, Encoding.UTF8))
                        return r.ReadToEnd().Trim();
                }
                catch (Exception) { return "2.0.0"; }
            }
        }

        internal static bool IsUninstallMode(string[] args)
        {
            foreach (string a in args)
                if (string.Equals(a, "/uninstall", StringComparison.OrdinalIgnoreCase)) return true;
            return false;
        }
    }
}
