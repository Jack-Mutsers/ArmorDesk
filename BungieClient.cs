using System.IO;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace ArmorDesk;

/// <summary>
/// Talks to Bungie's API. The app keys and tokens stay here, encrypted for this Windows user;
/// the interface only ever sees answers.
/// </summary>
public sealed class BungieClient
{
    /// <summary>Must match the redirect URL of the Bungie application. The installer makes Windows open these addresses with ArmorDesk.</summary>
    public const string RedirectUrl = "armordesk://signin";
    /// <summary>For Bungie applications made before 1.6. Nothing listens there; only the sign-in window catches it.</summary>
    private const string OldRedirectUrl = "https://localhost:5179/signin";

    public static bool IsRedirect(string address) => Uri.TryCreate(address, UriKind.Absolute, out var uri)
        && uri.GetLeftPart(UriPartial.Path).TrimEnd('/').ToLowerInvariant() is RedirectUrl or OldRedirectUrl;
    private const string Root = "https://www.bungie.net/Platform";
    private const string Destiny1 = "/D1/Platform/Destiny/"; // the first game has its own address
    private const string TokenUrl = Root + "/App/OAuth/Token/";
    private static readonly HttpClient Http = CreateHttp();

    /// <summary>Bungie wants every client to send a User-Agent, sign-in included.</summary>
    private static HttpClient CreateHttp()
    {
        var http = new HttpClient { Timeout = TimeSpan.FromSeconds(60) };
        http.DefaultRequestHeaders.UserAgent.ParseAdd("DesktopApp/1.0");
        return http;
    }

    private sealed class Secrets
    {
        public string ApiKey { get; set; } = "";
        public string ClientId { get; set; } = "";
        public string ClientSecret { get; set; } = "";
        /// <summary>Came with ArmorDesk, not typed in by the user.</summary>
        public bool Shared { get; set; }
        public string? AccessToken { get; set; }
        public DateTime AccessExpires { get; set; }
        public string? RefreshToken { get; set; }
        public DateTime RefreshExpires { get; set; }
    }

    /// <summary>The app registration built into a release (see build-installer.ps1), so people only have to sign in.</summary>
    private static readonly Secrets? BuiltIn = ReadBuiltIn();
    public bool SharedKeys => _s.Shared;

    private static Secrets? ReadBuiltIn()
    {
        using var s = typeof(BungieClient).Assembly.GetManifestResourceStream("bungie-app.json");
        var app = s == null ? null : JsonSerializer.Deserialize<Secrets>(s);
        return app is { ApiKey: not "", ClientId: not "" } ? app : null;
    }

    private readonly string _file;
    private readonly SemaphoreSlim _tokenLock = new(1, 1);
    private Secrets _s;

    public BungieClient(string folder)
    {
        _file = Path.Combine(folder, "account.bin");
        try
        {
            _s = JsonSerializer.Deserialize<Secrets>(
                ProtectedData.Unprotect(File.ReadAllBytes(_file), null, DataProtectionScope.CurrentUser)) ?? new();
        }
        catch { _s = new(); } // not there yet, or from another Windows user
        if (BuiltIn is not { } app) return;
        if (_s.ClientId != app.ClientId) _s = new(); // a sign-in only works with the app it was made for
        if (_s.Shared && (_s.ApiKey, _s.ClientId, _s.ClientSecret) == (app.ApiKey, app.ClientId, app.ClientSecret)) return;
        (_s.ApiKey, _s.ClientId, _s.ClientSecret, _s.Shared) = (app.ApiKey, app.ClientId, app.ClientSecret, true);
        // Kept on this PC, so signing in also works in a test version, which has none.
        try { Save(); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
    }

    public bool Configured => _s.ApiKey != "" && _s.ClientId != "";
    public bool SignedIn => _s.AccessToken != null && (_s.AccessExpires > DateTime.UtcNow || _s.RefreshExpires > DateTime.UtcNow);

    private void Save()
    {
        Directory.CreateDirectory(Path.GetDirectoryName(_file)!);
        File.WriteAllBytes(_file, ProtectedData.Protect(JsonSerializer.SerializeToUtf8Bytes(_s), null, DataProtectionScope.CurrentUser));
    }

    public void SetKeys(string apiKey, string clientId, string clientSecret)
    {
        apiKey = apiKey.Trim(); clientId = clientId.Trim();
        if (apiKey == "" || !clientId.All(char.IsAsciiDigit) || clientId == "")
            throw new InvalidOperationException("Fill in the API key and the client ID. The client ID is a number.");
        _s = new Secrets { ApiKey = apiKey, ClientId = clientId, ClientSecret = clientSecret.Trim() };
        Save();
    }

    public void SignOut()
    {
        _s.AccessToken = _s.RefreshToken = null;
        _s.AccessExpires = _s.RefreshExpires = default;
        Save();
    }

    /// <summary>again: Bungie asks which account to use, also when someone is still signed in there.</summary>
    public string AuthorizeUrl(string state, bool again = false) =>
        $"https://www.bungie.net/en/OAuth/Authorize?client_id={_s.ClientId}&response_type=code&state={state}{(again ? "&reauth=true" : "")}";

    /// <summary>Takes the one-time code out of the address Bungie sends people back to.</summary>
    public static string ReadCode(string address, string state)
    {
        if (!IsRedirect(address)) throw new InvalidOperationException("This isn't an address from Bungie's sign-in.");
        var q = System.Web.HttpUtility.ParseQueryString(new Uri(address).Query);
        if (state == "" || q["state"] != state) throw new InvalidOperationException("This answer belongs to another sign-in. Open the page again.");
        return q["code"] is { Length: > 0 } code ? code : throw new InvalidOperationException("Bungie didn't give access.");
    }

    public Task FinishSignInAsync(string code) => TokenAsync(new() { ["grant_type"] = "authorization_code", ["code"] = code });

    private async Task TokenAsync(Dictionary<string, string> form)
    {
        using var req = new HttpRequestMessage(HttpMethod.Post, TokenUrl);
        req.Headers.Add("X-API-Key", _s.ApiKey); // the sign-in code is tied to this key
        if (_s.ClientSecret != "")
            req.Headers.Authorization = new AuthenticationHeaderValue("Basic",
                Convert.ToBase64String(Encoding.UTF8.GetBytes($"{_s.ClientId}:{_s.ClientSecret}")));
        else
            form["client_id"] = _s.ClientId;
        req.Content = new FormUrlEncodedContent(form);
        using var res = await Http.SendAsync(req);
        var text = await res.Content.ReadAsStringAsync();
        JsonNode? j = null;
        try { j = JsonNode.Parse(text); } catch (JsonException) { }
        if (!res.IsSuccessStatusCode || j?["access_token"] is not JsonNode access)
        {
            var why = j?["error_description"]?.GetValue<string>() ?? $"status {(int)res.StatusCode}";
            // Only a definite "no" ends the sign-in; an outage must not.
            if ((int)res.StatusCode is 400 or 401) { SignOut(); throw new InvalidOperationException($"Bungie didn't accept the sign-in ({why}). Check your keys and sign in again."); }
            throw new InvalidOperationException($"Bungie's sign-in service isn't working right now ({why}).");
        }
        _s.AccessToken = access.GetValue<string>();
        _s.AccessExpires = DateTime.UtcNow.AddSeconds((j["expires_in"]?.GetValue<int>() ?? 3600) - 60);
        _s.RefreshToken = j["refresh_token"]?.GetValue<string>();
        _s.RefreshExpires = _s.RefreshToken == null ? default : DateTime.UtcNow.AddSeconds((j["refresh_expires_in"]?.GetValue<int>() ?? 7776000) - 60);
        Save();
    }

    /// <summary>Calls the API and returns Bungie's answer as JSON, also when it is an error answer.</summary>
    public async Task<string> CallAsync(string path, string? body)
    {
        if (!(path.StartsWith("/Destiny2/", StringComparison.Ordinal) || path.StartsWith(Destiny1, StringComparison.Ordinal) || path == "/User/GetMembershipsForCurrentUser/") || path.Contains("..") || path.Contains('%'))
            throw new InvalidOperationException("This address isn't allowed.");
        await _tokenLock.WaitAsync();
        try
        {
            if (!SignedIn) throw new InvalidOperationException("Sign in to Bungie first.");
            if (_s.AccessExpires <= DateTime.UtcNow)
                await TokenAsync(new() { ["grant_type"] = "refresh_token", ["refresh_token"] = _s.RefreshToken! });
        }
        finally { _tokenLock.Release(); }

        using var req = new HttpRequestMessage(body == null ? HttpMethod.Get : HttpMethod.Post, (path.StartsWith(Destiny1, StringComparison.Ordinal) ? "https://www.bungie.net" : Root) + path);
        req.Headers.Add("X-API-Key", _s.ApiKey);
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _s.AccessToken);
        if (body != null) req.Content = new StringContent(body, Encoding.UTF8, "application/json");
        using var res = await Http.SendAsync(req);
        var text = await res.Content.ReadAsStringAsync();
        if (text.TrimStart().StartsWith('{')) return text;
        throw new InvalidOperationException($"Bungie's servers gave no usable answer (status {(int)res.StatusCode}).");
    }
}
