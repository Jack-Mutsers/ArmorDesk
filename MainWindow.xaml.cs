using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Text.Json;
using System.Windows;
using Microsoft.Web.WebView2.Core;

namespace ArmorDesk;

/// <summary>Hosts the interface in web\. Calculations run there; only the Bungie account goes through this class.</summary>
public partial class MainWindow : Window
{
    private const string Host = "app.armordesk";
    // --data=<folder> keeps automated tests away from the real keys and settings.
    internal static readonly string DataFolder =
        Environment.GetCommandLineArgs().FirstOrDefault(a => a.StartsWith("--data=", StringComparison.Ordinal))?[7..]
        ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ArmorDesk");
    private readonly BungieClient _bungie = new(DataFolder);
    private readonly Updater _updater = new(DataFolder);
    private CoreWebView2Environment? _env;
    private string _browserState = ""; // of the sign-in that is open in the user's own browser
    private TaskCompletionSource<string> _link = new();
    private readonly CancellationTokenSource _closing = new();

    public MainWindow()
    {
        InitializeComponent();
        Title = $"ArmorDesk {Updater.VersionText}";
        if (Environment.GetCommandLineArgs().Contains("--offscreen")) // for automated tests
        {
            WindowStartupLocation = WindowStartupLocation.Manual;
            Left = -20000;
            ShowActivated = false;
            ShowInTaskbar = false;
        }
        Loaded += OnLoaded;
        Closed += (_, _) => _closing.Cancel();
        _ = SignInLink.ListenAsync(DataFolder, link => Dispatcher.BeginInvoke(() =>
        {
            if (!_link.TrySetResult(link)) return; // nobody is signing in
            if (WindowState == WindowState.Minimized) WindowState = WindowState.Normal;
            if (ShowActivated) Activate();
        }), _closing.Token);
    }

    private async void OnLoaded(object sender, RoutedEventArgs e)
    {
        try
        {
            var dataDir = Path.Combine(DataFolder, "WebView2");
            Directory.CreateDirectory(dataDir);
            _env = await CoreWebView2Environment.CreateAsync(null, dataDir);
            await Web.EnsureCoreWebView2Async(_env);

            var core = Web.CoreWebView2;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.SetVirtualHostNameToFolderMapping(
                Host, Path.Combine(AppContext.BaseDirectory, "web"), CoreWebView2HostResourceAccessKind.Allow);
            core.NewWindowRequested += (_, args) => args.Handled = true;
            core.NavigationStarting += (_, args) => args.Cancel = !args.Uri.StartsWith($"https://{Host}/", StringComparison.Ordinal);
            core.WebMessageReceived += OnMessage;
            core.Navigate($"https://{Host}/index.html");
        }
        catch (Exception ex)
        {
            MessageBox.Show(
                "ArmorDesk needs the Microsoft Edge WebView2 runtime, which could not be started.\n\n" +
                "Install it from https://developer.microsoft.com/microsoft-edge/webview2/ and start ArmorDesk again.\n\n" +
                ex.Message, "ArmorDesk", MessageBoxButton.OK, MessageBoxImage.Error);
        }
    }

    private async void OnMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        var id = -1;
        string reply;
        string? page = null;
        UpdateInfo? update = null;
        var close = false;
        try
        {
            using var doc = JsonDocument.Parse(e.TryGetWebMessageAsString());
            var m = doc.RootElement;
            id = m.GetProperty("id").GetInt32();
            string Text(string name) => m.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString()! : "";
            var method = Text("method");
            switch (method)
            {
                case "api":
                    // Bungie's answer is already JSON, so it is passed on as it is.
                    var body = m.TryGetProperty("body", out var b) && b.ValueKind == JsonValueKind.Object ? b.GetRawText() : null;
                    var answer = await _bungie.CallAsync(Text("path"), body);
                    reply = $"{{\"id\":{id},\"result\":{answer}}}";
                    Web.CoreWebView2?.PostWebMessageAsString(reply);
                    return;
                case "saveKeys": _bungie.SetKeys(Text("apiKey"), Text("clientId"), Text("clientSecret")); break;
                case "signIn": await SignInAsync(); break;
                case "openSignIn":
                    if (!_bungie.Configured) throw new InvalidOperationException("Fill in the keys of your Bungie app first.");
                    if (_browserState == "") _browserState = Convert.ToHexString(RandomNumberGenerator.GetBytes(16));
                    page = _bungie.AuthorizeUrl(_browserState, m.TryGetProperty("again", out var g) && g.ValueKind == JsonValueKind.True);
                    // Without "open" the page only asks for the link, to copy it.
                    if (m.TryGetProperty("open", out var o) && o.ValueKind == JsonValueKind.True) Browsers.Open(page, Text("browser"));
                    break;
                case "waitSignIn": // answers when the browser comes back; a new wait or a cancel ends this one
                    _link.TrySetCanceled();
                    _link = new();
                    var code = BungieClient.ReadCode(await _link.Task, _browserState);
                    _browserState = ""; // a code works once
                    await _bungie.FinishSignInAsync(code);
                    break;
                case "cancelSignIn": _link.TrySetCanceled(); _browserState = ""; break;
                case "signOut":
                    _bungie.SignOut();
                    // Also forget Bungie's own sign-in, so someone else can sign in afterwards.
                    await Web.CoreWebView2.Profile.ClearBrowsingDataAsync(CoreWebView2BrowsingDataKinds.Cookies);
                    break;
                case "openKeysPage":
                    Process.Start(new ProcessStartInfo("https://www.bungie.net/en/Application") { UseShellExecute = true });
                    break;
                case "openDim":
                    var link = Text("url");
                    if (!link.StartsWith("https://app.destinyitemmanager.com/loadouts?loadout=", StringComparison.Ordinal) || !Uri.IsWellFormedUriString(link, UriKind.Absolute))
                        throw new InvalidOperationException("This address isn't allowed.");
                    Process.Start(new ProcessStartInfo(link) { UseShellExecute = true });
                    break;
                case "checkUpdate": update = await _updater.CheckAsync(); break;
                case "installUpdate": await _updater.InstallAsync(); close = true; break; // the installer is waiting for that
                case "openReleases": Updater.OpenPage(); break;
                case "status": break;
                default: throw new InvalidOperationException("Unknown request.");
            }
            reply = JsonSerializer.Serialize(new { id, result = new { configured = _bungie.Configured, signedIn = _bungie.SignedIn, builtIn = _bungie.SharedKeys, version = Updater.VersionText, update = update == null ? null : new { version = update.Version, installable = update.Installable }, redirect = BungieClient.RedirectUrl, page, browsers = Browsers.Installed().Keys } });
        }
        catch (Exception ex)
        {
            reply = JsonSerializer.Serialize(new { id, error = ex is TaskCanceledException ? "Bungie took too long to answer." : ex.Message });
        }
        try { Web.CoreWebView2?.PostWebMessageAsString(reply); } catch (ObjectDisposedException) { /* closing */ }
        if (close) Close();
    }

    private async Task SignInAsync()
    {
        // Leave the message handler first: WebView2 loads no other page while one of its events is being handled.
        await System.Windows.Threading.Dispatcher.Yield();
        var window = new SignInWindow(_env!, _bungie) { Owner = this, ShowActivated = ShowActivated };
        window.ShowDialog();
        if (window.Error != null) throw new InvalidOperationException(window.Error);
        if (window.Code == null) throw new InvalidOperationException("Sign-in was closed before it finished.");
        await _bungie.FinishSignInAsync(window.Code);
    }
}
