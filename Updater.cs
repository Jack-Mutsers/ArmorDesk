using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Reflection;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace ArmorDesk;

/// <summary>A newer release. Installable: this copy can update itself; otherwise only the page can be opened.</summary>
public sealed record UpdateInfo(string Version, bool Installable);

/// <summary>Looks for a newer ArmorDesk among the public GitHub releases, downloads its installer, checks it and runs it.</summary>
public sealed class Updater(string folder)
{
    private const string Repo = "Jack-Mutsers/ArmorDesk";
    private static readonly HttpClient Http = CreateHttp();

    private static HttpClient CreateHttp()
    {
        var http = new HttpClient { Timeout = TimeSpan.FromMinutes(10) };
        http.DefaultRequestHeaders.UserAgent.ParseAdd("DesktopApp/1.0"); // GitHub refuses requests without one
        return http;
    }

    private static readonly Assembly App = typeof(Updater).Assembly;
    /// <summary>Only in builds made by tests/update.mjs: a local address that plays GitHub.</summary>
    private static readonly string? TestFeed = App.GetCustomAttributes<AssemblyMetadataAttribute>().FirstOrDefault(a => a.Key == "UpdateFeed")?.Value;
    private static readonly string Latest = TestFeed ?? $"https://api.github.com/repos/{Repo}/releases/latest";
    private static readonly string Downloads = TestFeed != null ? new Uri(new Uri(TestFeed), "/").ToString() : $"https://github.com/{Repo}/releases/download/";

    /// <summary>The version as it was built, such as 1.7.0, or 1.7.0-local for a test version.</summary>
    public static string VersionText { get; } = App.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion.Split('+')[0] ?? "0.0.0-local";

    /// <summary>Null for test versions, which never update themselves.</summary>
    private static readonly Version? Current = Release(VersionText);

    /// <summary>The uninstaller sits beside an installed copy; a copy run from a build folder has nothing to update.</summary>
    private static readonly bool Installed = File.Exists(Path.Combine(AppContext.BaseDirectory, "unins000.exe"));

    private static Version? Release(string? text) => text != null && Regex.IsMatch(text, @"^v?\d+\.\d+\.\d+$") ? Version.Parse(text.TrimStart('v')) : null;

    private sealed class RefusedException(string message) : Exception(message);
    private sealed record Found(Version Version, string Url, string Sha256);
    private Found? _found;

    /// <summary>The newer release, or null when this is the newest.</summary>
    public async Task<UpdateInfo?> CheckAsync()
    {
        if (Current == null) throw new InvalidOperationException("This is a test version, so it doesn't look for updates.");
        try
        {
            using var limit = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            using var req = new HttpRequestMessage(HttpMethod.Get, Latest);
            req.Headers.Accept.ParseAdd("application/vnd.github+json");
            using var res = await Http.SendAsync(req, limit.Token);
            // GitHub answers 60 anonymous requests per hour from one connection.
            if ((int)res.StatusCode is 403 or 429)
            {
                var at = res.Headers.TryGetValues("X-RateLimit-Reset", out var v) && long.TryParse(v.First(), out var reset) ? DateTimeOffset.FromUnixTimeSeconds(reset).ToLocalTime() : DateTimeOffset.Now.AddHours(1);
                throw new RefusedException($"GitHub got too many requests from your connection. ArmorDesk looks again after {at:HH:mm}.");
            }
            res.EnsureSuccessStatusCode();
            using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync(limit.Token));
            var root = doc.RootElement;
            if (Release(root.GetProperty("tag_name").GetString()) is not { } version || version <= Current) { _found = null; return null; }
            var name = $"ArmorDesk-Setup-{version}.exe";
            foreach (var a in root.GetProperty("assets").EnumerateArray().Where(a => a.GetProperty("name").GetString() == name))
            {
                var url = a.GetProperty("browser_download_url").GetString() ?? "";
                var digest = a.TryGetProperty("digest", out var d) ? d.GetString() ?? "" : "";
                // Without GitHub's checksum the download can't be checked, so it isn't offered.
                if (!url.StartsWith(Downloads, StringComparison.Ordinal) || !Regex.IsMatch(digest, "^sha256:[0-9a-fA-F]{64}$")) continue;
                _found = new(version, url, digest[7..]);
                return new(version.ToString(), Installed);
            }
            return null; // the release has no installer yet
        }
        catch (RefusedException ex) { throw new InvalidOperationException(ex.Message); }
        catch (Exception ex) when (ex is HttpRequestException or OperationCanceledException or JsonException or KeyNotFoundException or InvalidOperationException)
        {
            throw new InvalidOperationException("Couldn't look for updates. Try again later.");
        }
    }

    /// <summary>Downloads and checks the installer that was found and starts it. It waits for ArmorDesk to close and opens it again.</summary>
    public async Task InstallAsync()
    {
        if (_found is not { } found || !Installed) throw new InvalidOperationException("There is no update to install.");
        var path = Path.Combine(folder, "Update", $"ArmorDesk-Setup-{found.Version}.exe");
        try
        {
            if (Directory.Exists(Path.GetDirectoryName(path))) Directory.Delete(Path.GetDirectoryName(path)!, true); // earlier updates
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            await using (var file = File.Create(path))
            {
                using var res = await Http.GetAsync(found.Url, HttpCompletionOption.ResponseHeadersRead);
                res.EnsureSuccessStatusCode();
                await res.Content.CopyToAsync(file);
            }
            // Kept open for reading until the installer runs, so nothing can swap the file after the check.
            await using var check = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read);
            if (!Convert.ToHexString(await SHA256.HashDataAsync(check)).Equals(found.Sha256, StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException();
            using var _ = Process.Start(new ProcessStartInfo(path, Arguments()) { UseShellExecute = true });
        }
        catch (InvalidDataException) { throw new InvalidOperationException("The download was damaged, so it wasn't installed. Try again."); }
        catch (System.ComponentModel.Win32Exception) { throw new InvalidOperationException("Windows didn't start the update."); }
        catch (Exception ex) when (ex is HttpRequestException or OperationCanceledException) { throw new InvalidOperationException("The update couldn't be downloaded. Try again later."); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { throw new InvalidOperationException("The update couldn't be saved on this PC."); }
    }

    /// <summary>Same place and same kind of install as this copy.</summary>
    private static string Arguments()
    {
        var own = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles) + Path.DirectorySeparatorChar;
        var everyone = AppContext.BaseDirectory.StartsWith(own, StringComparison.OrdinalIgnoreCase);
        return $"/SILENT /SUPPRESSMSGBOXES /NORESTART /CLOSEAPPLICATIONS {(everyone ? "/ALLUSERS" : "/CURRENTUSER")} /RELAUNCH=1";
    }

    public static void OpenPage() => Process.Start(new ProcessStartInfo($"https://github.com/{Repo}/releases") { UseShellExecute = true });
}
