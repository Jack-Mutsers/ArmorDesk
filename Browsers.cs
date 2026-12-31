using System.Diagnostics;
using Microsoft.Win32;

namespace ArmorDesk;

/// <summary>The web browsers on this PC, as Windows lists them.</summary>
public static class Browsers
{
    private const string List = @"SOFTWARE\Clients\StartMenuInternet";

    /// <summary>name -> program</summary>
    public static SortedDictionary<string, string> Installed()
    {
        var found = new SortedDictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var root in new[] { Registry.CurrentUser, Registry.LocalMachine })
        {
            using var list = root.OpenSubKey(List);
            foreach (var id in list?.GetSubKeyNames() ?? [])
            {
                using var entry = list!.OpenSubKey(id);
                using var command = entry?.OpenSubKey(@"shell\open\command");
                var program = Program(command?.GetValue(null) as string ?? "");
                if (id == "IEXPLORE.EXE" || !System.IO.File.Exists(program)) continue; // Internet Explorer no longer opens pages
                found.TryAdd(entry!.GetValue(null) as string is { Length: > 0 } name ? name : id, program);
            }
        }
        return found;
    }

    /// <summary>The program in a command such as "C:\...\browser.exe" --flag.</summary>
    private static string Program(string command)
    {
        command = command.Trim();
        if (command.StartsWith('"')) return command[1..].Split('"')[0];
        var end = command.IndexOf(".exe", StringComparison.OrdinalIgnoreCase);
        return end < 0 ? command : command[..(end + 4)];
    }

    /// <summary>Opens a page in the browser with this name, or in the default one.</summary>
    public static void Open(string url, string name)
    {
        if (name == "") { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); return; }
        if (!Installed().TryGetValue(name, out var program)) throw new InvalidOperationException($"{name} isn't on this PC any more. Choose another browser.");
        Process.Start(new ProcessStartInfo(program) { ArgumentList = { url } });
    }
}
