using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Threading;
using System.Windows.Forms;

namespace RevisionLauncher
{
    public class MainForm : Form
    {
        private Process _serverProcess;
        private Label _statusLabel;
        private Label _mobileLabel;
        private Button _openBtn;
        private Button _stopBtn;
        private NotifyIcon _trayIcon;
        private readonly string _appDir;
        private const int Port = 3000;

        public MainForm()
        {
            _appDir = AppDomain.CurrentDomain.BaseDirectory;

            Icon appIcon = null;
            try { appIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

            Text = "Revision — Private Study Server";
            if (appIcon != null) Icon = appIcon;
            Size = new Size(440, 260);
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.FromArgb(18, 18, 22);
            ForeColor = Color.FromArgb(244, 244, 245);
            Font = new Font("Segoe UI", 9.5f);

            var title = new Label
            {
                Text = "Revision",
                Font = new Font("Segoe UI", 16f, FontStyle.Bold),
                ForeColor = Color.FromArgb(129, 140, 248),
                Location = new Point(24, 18),
                AutoSize = true
            };

            _statusLabel = new Label
            {
                Text = "Starting private server...",
                ForeColor = Color.FromArgb(212, 212, 216),
                Location = new Point(26, 56),
                Size = new Size(380, 24)
            };

            var pcLabel = new Label
            {
                Text = "PC:     http://localhost:" + Port,
                Font = new Font("Consolas", 9.5f),
                ForeColor = Color.FromArgb(161, 161, 170),
                Location = new Point(26, 88),
                Size = new Size(380, 22)
            };

            _mobileLabel = new Label
            {
                Text = "Mobile: " + GetMobileUrlText(),
                Font = new Font("Consolas", 9.5f),
                ForeColor = Color.FromArgb(161, 161, 170),
                Location = new Point(26, 112),
                Size = new Size(380, 22)
            };

            _openBtn = new Button
            {
                Text = "Open Revision",
                Location = new Point(26, 156),
                Size = new Size(180, 38),
                FlatStyle = FlatStyle.Flat,
                BackColor = Color.FromArgb(79, 70, 229),
                ForeColor = Color.White,
                Font = new Font("Segoe UI", 9.5f, FontStyle.Bold),
                Enabled = false,
                Cursor = Cursors.Hand
            };
            _openBtn.FlatAppearance.BorderSize = 0;
            _openBtn.Click += (s, e) => OpenAppWindow();

            _stopBtn = new Button
            {
                Text = "Stop Server & Quit",
                Location = new Point(220, 156),
                Size = new Size(180, 38),
                FlatStyle = FlatStyle.Flat,
                BackColor = Color.FromArgb(39, 39, 42),
                ForeColor = Color.FromArgb(228, 228, 231),
                Cursor = Cursors.Hand
            };
            _stopBtn.FlatAppearance.BorderColor = Color.FromArgb(63, 63, 70);
            _stopBtn.Click += (s, e) => Close();

            Controls.Add(title);
            Controls.Add(_statusLabel);
            Controls.Add(pcLabel);
            Controls.Add(_mobileLabel);
            Controls.Add(_openBtn);
            Controls.Add(_stopBtn);

            _trayIcon = new NotifyIcon
            {
                Icon = appIcon ?? SystemIcons.Application,
                Text = "Revision (Port 3000)",
                Visible = true
            };
            _trayIcon.DoubleClick += (s, e) =>
            {
                Show();
                WindowState = FormWindowState.Normal;
                Activate();
            };

            Load += (s, e) => StartServerAsync();
            FormClosing += (s, e) => StopServer();
        }

        private string GetMobileUrlText()
        {
            var urls = new List<string>();
            try
            {
                foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
                {
                    if (ni.OperationalStatus != OperationalStatus.Up) continue;
                    if (ni.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
                    foreach (var ip in ni.GetIPProperties().UnicastAddresses)
                    {
                        if (ip.Address.AddressFamily == AddressFamily.InterNetwork)
                        {
                            urls.Add("http://" + ip.Address + ":" + Port);
                        }
                    }
                }
            }
            catch { }
            return urls.Count > 0 ? urls[0] : "Same Wi-Fi on port " + Port;
        }

        private bool IsPortOpen()
        {
            try
            {
                using (var client = new TcpClient())
                {
                    var result = client.BeginConnect("127.0.0.1", Port, null, null);
                    bool success = result.AsyncWaitHandle.WaitOne(TimeSpan.FromMilliseconds(250));
                    if (success) client.EndConnect(result);
                    return success;
                }
            }
            catch
            {
                return false;
            }
        }

        private void StartServerAsync()
        {
            new Thread(() =>
            {
                if (IsPortOpen())
                {
                    Invoke((Action)(() =>
                    {
                        _statusLabel.Text = "Already running privately on port " + Port + ".";
                        _statusLabel.ForeColor = Color.FromArgb(52, 211, 153);
                        _openBtn.Enabled = true;
                        OpenAppWindow();
                    }));
                    return;
                }

                string nextBin = Path.Combine(_appDir, "node_modules", "next", "dist", "bin", "next");
                string buildId = Path.Combine(_appDir, ".next", "BUILD_ID");

                if (!File.Exists(nextBin) || !File.Exists(buildId))
                {
                    Invoke((Action)(() =>
                    {
                        _statusLabel.Text = "Missing .next build. Run 'npm run build' once first.";
                        _statusLabel.ForeColor = Color.FromArgb(251, 113, 133);
                    }));
                    return;
                }

                var psi = new ProcessStartInfo
                {
                    FileName = "node",
                    Arguments = "\"" + nextBin + "\" start -H 0.0.0.0 -p " + Port,
                    WorkingDirectory = _appDir,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    WindowStyle = ProcessWindowStyle.Hidden
                };

                try
                {
                    _serverProcess = Process.Start(psi);
                }
                catch (Exception ex)
                {
                    Invoke((Action)(() =>
                    {
                        _statusLabel.Text = "Failed to start node: " + ex.Message;
                        _statusLabel.ForeColor = Color.FromArgb(251, 113, 133);
                    }));
                    return;
                }

                for (int i = 0; i < 40; i++)
                {
                    if (IsPortOpen()) break;
                    Thread.Sleep(250);
                }

                Invoke((Action)(() =>
                {
                    _statusLabel.Text = "Running privately (PC + Mobile Wi-Fi ready)";
                    _statusLabel.ForeColor = Color.FromArgb(52, 211, 153);
                    _openBtn.Enabled = true;
                    OpenAppWindow();
                }));
            }) { IsBackground = true }.Start();
        }

        private void OpenAppWindow()
        {
            string url = "http://localhost:" + Port;
            string[] appBrowsers = new[]
            {
                Environment.ExpandEnvironmentVariables(@"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"),
                Environment.ExpandEnvironmentVariables(@"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"),
                Environment.ExpandEnvironmentVariables(@"%ProgramFiles%\Google\Chrome\Application\chrome.exe")
            };

            foreach (var browser in appBrowsers)
            {
                if (File.Exists(browser))
                {
                    Process.Start(browser, "--app=" + url + " --start-fullscreen --window-position=0,0");
                    return;
                }
            }

            Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
        }

        private void StopServer()
        {
            try
            {
                if (_trayIcon != null)
                {
                    _trayIcon.Visible = false;
                    _trayIcon.Dispose();
                }
                if (_serverProcess != null && !_serverProcess.HasExited)
                {
                    _serverProcess.Kill();
                }
            }
            catch { }
        }

        [STAThread]
        public static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new MainForm());
        }
    }
}
