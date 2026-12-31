using System.Windows;

namespace ArmorDesk;

public partial class App : Application
{
    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);
        // Opened by the browser at the end of a sign-in.
        if (e.Args.FirstOrDefault(a => a.StartsWith("armordesk:", StringComparison.OrdinalIgnoreCase)) is { } link)
        {
            if (!SignInLink.Send(ArmorDesk.MainWindow.DataFolder, link))
                MessageBox.Show("ArmorDesk isn't open any more. Open it and sign in again.", "ArmorDesk", MessageBoxButton.OK, MessageBoxImage.Information);
            Shutdown();
            return;
        }
        new MainWindow().Show();
    }
}
