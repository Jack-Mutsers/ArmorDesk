using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

namespace ArmorDesk;

/// <summary>
/// After signing in, the browser opens armordesk://signin?code=…, which starts ArmorDesk a second time.
/// That second one only hands the address to the ArmorDesk that is already open, and closes.
/// </summary>
public static class SignInLink
{
    private const int MaxLength = 4096;

    /// <summary>One line per data folder, so a test never talks to the user's own ArmorDesk.</summary>
    private static string Name(string folder) =>
        "ArmorDesk-" + Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(Path.GetFullPath(folder).ToLowerInvariant())))[..24];

    /// <summary>Gives the address to the open ArmorDesk. False when there is none.</summary>
    public static bool Send(string folder, string link)
    {
        try
        {
            using var pipe = new NamedPipeClientStream(".", Name(folder), PipeDirection.Out, PipeOptions.CurrentUserOnly);
            pipe.Connect(3000);
            // Windows only lets the program in front pass that on: now the browser's helper, so this one.
            if (GetNamedPipeServerProcessId(pipe.SafePipeHandle, out var id)) AllowSetForegroundWindow(id);
            pipe.Write(Encoding.UTF8.GetBytes(link.Length > MaxLength ? link[..MaxLength] : link));
            return true;
        }
        catch (Exception ex) when (ex is TimeoutException or IOException or UnauthorizedAccessException) { return false; }
    }

    /// <summary>Waits for addresses for as long as the app is open.</summary>
    public static async Task ListenAsync(string folder, Action<string> received, CancellationToken stop)
    {
        while (!stop.IsCancellationRequested)
        {
            try
            {
                using var pipe = new NamedPipeServerStream(Name(folder), PipeDirection.In, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly);
                await pipe.WaitForConnectionAsync(stop);
                var buffer = new byte[MaxLength];
                using var limit = CancellationTokenSource.CreateLinkedTokenSource(stop);
                limit.CancelAfter(5000);
                var length = await pipe.ReadAtLeastAsync(buffer, MaxLength, throwOnEndOfStream: false, limit.Token);
                received(Encoding.UTF8.GetString(buffer, 0, length));
            }
            catch (OperationCanceledException) { /* closing, or nothing was sent */ }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                // Another ArmorDesk window is listening; try again later.
                try { await Task.Delay(2000, stop); } catch (OperationCanceledException) { }
            }
        }
    }

    [DllImport("kernel32.dll")] private static extern bool GetNamedPipeServerProcessId(SafeHandle pipe, out uint id);
    [DllImport("user32.dll")] private static extern bool AllowSetForegroundWindow(uint id);
}
