using System.Security.Cryptography;
using System.Windows;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;

namespace ArmorDesk;

/// <summary>Shows Bungie's own sign-in page and catches the one-time code it sends back.</summary>
public sealed class SignInWindow : Window
{
    private readonly string _state = Convert.ToHexString(RandomNumberGenerator.GetBytes(16));
    public string? Code { get; private set; }
    public string? Error { get; private set; }

    public SignInWindow(CoreWebView2Environment env, BungieClient client)
    {
        Title = "Sign in to Bungie"; Width = 620; Height = 820;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        var web = new WebView2();
        Content = web;
        Loaded += async (_, _) =>
        {
            try
            {
                await web.EnsureCoreWebView2Async(env);
                web.CoreWebView2.Settings.AreDevToolsEnabled = false;
                web.CoreWebView2.NavigationStarting += (_, a) =>
                {
                    Title = "Sign in to Bungie - " + (Uri.TryCreate(a.Uri, UriKind.Absolute, out var u) ? u.Host : "");
                    if (!BungieClient.IsRedirect(a.Uri)) return;
                    a.Cancel = true;
                    try { Code = BungieClient.ReadCode(a.Uri, _state); }
                    catch (InvalidOperationException ex) { Error = ex.Message; }
                    Dispatcher.BeginInvoke(Close);
                };
                web.CoreWebView2.Navigate(client.AuthorizeUrl(_state));
            }
            catch (Exception ex) { Error = ex.Message; Close(); }
        };
        Closed += (_, _) => web.Dispose();
    }
}
