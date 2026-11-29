using System;
using System.Drawing;
using System.IO;
using System.Windows.Forms;

namespace SAM.Modern.Setup
{
    /// <summary>
    /// 安装向导：一页搞定 —— 显示简介、选目录、两个快捷方式开关、安装进度。
    /// 故意不做多页向导：这个工具只有「装到哪」一个真正需要用户决定的问题。
    /// </summary>
    internal sealed class SetupForm : Form
    {
        private readonly TextBox _dirBox;
        private readonly CheckBox _desktop;
        private readonly CheckBox _startMenu;
        private readonly Button _ok;
        private readonly Button _browse;
        private readonly Label _status;
        private readonly ProgressBar _bar;
        private bool _busy;
        private bool _done;

        public SetupForm()
        {
            Text = "安装 SAM Modern";
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(520, 330);
            Font = new Font("Microsoft YaHei UI", 9f);
            BackColor = Color.FromArgb(24, 24, 28);
            ForeColor = Color.FromArgb(230, 230, 235);

            var head = new Label
            {
                Text = "SAM Modern · Steam 成就管理器",
                Font = new Font("Microsoft YaHei UI", 13f, FontStyle.Bold),
                AutoSize = false,
                Height = 30,
                Dock = DockStyle.Top,
                Padding = new Padding(18, 14, 0, 0)
            };
            var sub = new Label
            {
                Text = "版本 " + Program.AppVersion + "   ·   免安装依赖，装完直接从桌面打开",
                Dock = DockStyle.Top,
                Height = 28,
                Padding = new Padding(20, 2, 0, 0),
                ForeColor = Color.FromArgb(150, 150, 165)
            };

            var line = new Label
            {
                Text = "安装位置",
                Location = new Point(20, 82),
                AutoSize = true
            };
            _dirBox = new TextBox
            {
                Text = Program.DefaultDir,
                Location = new Point(20, 104),
                Size = new Size(390, 26),
                BackColor = Color.FromArgb(34, 34, 40),
                ForeColor = ForeColor,
                BorderStyle = BorderStyle.FixedSingle
            };
            _browse = new Button
            {
                Text = "浏览…",
                Location = new Point(418, 103),
                Size = new Size(80, 27),
                FlatStyle = FlatStyle.Flat,
                BackColor = Color.FromArgb(44, 44, 52)
            };
            _browse.FlatAppearance.BorderColor = Color.FromArgb(70, 70, 82);
            _browse.Click += OnBrowse;

            _desktop = new CheckBox
            {
                Text = "创建桌面快捷方式",
                Checked = true,
                Location = new Point(20, 146),
                AutoSize = true
            };
            _startMenu = new CheckBox
            {
                Text = "创建开始菜单快捷方式",
                Checked = true,
                Location = new Point(20, 174),
                AutoSize = true
            };

            _bar = new ProgressBar
            {
                Location = new Point(20, 214),
                Size = new Size(478, 10),
                Style = ProgressBarStyle.Continuous,
                Minimum = 0,
                Maximum = 100,
                Value = 0
            };
            _status = new Label
            {
                Text = "准备就绪。",
                Location = new Point(20, 232),
                Size = new Size(478, 34),
                ForeColor = Color.FromArgb(150, 150, 165)
            };

            _ok = new Button
            {
                Text = "安装",
                Location = new Point(390, 278),
                Size = new Size(108, 34),
                FlatStyle = FlatStyle.Flat,
                BackColor = Color.FromArgb(58, 105, 220),
                ForeColor = Color.White,
                Font = new Font("Microsoft YaHei UI", 9f, FontStyle.Bold)
            };
            _ok.FlatAppearance.BorderSize = 0;
            _ok.Click += OnInstall;
            var cancel = new Button
            {
                Text = "取消",
                Location = new Point(292, 278),
                Size = new Size(86, 34),
                FlatStyle = FlatStyle.Flat,
                BackColor = Color.FromArgb(44, 44, 52),
                ForeColor = ForeColor
            };
            cancel.FlatAppearance.BorderColor = Color.FromArgb(70, 70, 82);
            cancel.Click += delegate { Close(); };

            Controls.AddRange(new Control[] { head, sub, line, _dirBox, _browse, _desktop, _startMenu, _bar, _status, _ok, cancel });
            AcceptButton = _ok;
        }

        private void OnBrowse(object sender, EventArgs e)
        {
            using (var dlg = new FolderBrowserDialog())
            {
                dlg.Description = "选择安装位置";
                dlg.SelectedPath = _dirBox.Text;
                if (dlg.ShowDialog(this) == DialogResult.OK) _dirBox.Text = dlg.SelectedPath;
            }
        }

        private void OnInstall(object sender, EventArgs e)
        {
            if (_busy) return;
            string dir = _dirBox.Text.Trim();
            if (string.IsNullOrEmpty(dir))
            {
                MessageBox.Show(this, "请先选择安装位置。", "提示", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            // 装到已有目录时提醒一下，避免覆盖用户放进去的东西
            if (Directory.Exists(dir) && Directory.GetFileSystemEntries(dir).Length > 0)
            {
                var r = MessageBox.Show(this,
                    "该目录已经有内容：\n" + dir + "\n\n继续会把程序文件覆盖进去。要继续吗？",
                    "目录非空", MessageBoxButtons.YesNo, MessageBoxIcon.Question);
                if (r != DialogResult.Yes) return;
            }

            _busy = true;
            _ok.Enabled = false;
            _browse.Enabled = false;
            _dirBox.Enabled = false;
            _status.Text = "正在安装…";
            _bar.Value = 10;
            Application.DoEvents();

            try
            {
                int n = Program.Install(dir, _desktop.Checked, _startMenu.Checked);
                _bar.Value = 100;
                _done = true;
                _status.Text = "完成：已释放 " + n + " 个文件到 " + dir;
                _ok.Text = "完成";
                _ok.Enabled = true;
                _ok.Click -= OnInstall;
                _ok.Click += delegate { Close(); };
                var run = MessageBox.Show(this,
                    "安装完成。\n\n要现在启动 SAM Modern 吗？",
                    "安装完成", MessageBoxButtons.YesNo, MessageBoxIcon.Information);
                if (run == DialogResult.Yes)
                {
                    try
                    {
                        System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo
                        {
                            FileName = Path.Combine(dir, "SAM.Modern.exe"),
                            WorkingDirectory = dir,
                            UseShellExecute = true
                        });
                    }
                    catch (Exception) { }
                }
                if (_done) Close();
            }
            catch (Exception ex)
            {
                _busy = false;
                _ok.Enabled = true;
                _browse.Enabled = true;
                _dirBox.Enabled = true;
                _bar.Value = 0;
                _status.Text = "安装失败：" + ex.Message;
                MessageBox.Show(this, "安装失败：\n" + ex.Message, "错误", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }
    }
}
