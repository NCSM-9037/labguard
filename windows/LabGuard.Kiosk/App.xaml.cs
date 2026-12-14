using System.Threading;
using System.Windows;

namespace LabGuard.Kiosk;

public partial class App : System.Windows.Application
{
    private Mutex? _singleInstanceMutex;
    private MainWindow? _mainWindow;

    protected override void OnStartup(StartupEventArgs e)
    {
        bool windowShown = false;
        DispatcherUnhandledException += (_, args) =>
        {
            // Never keep a windowless zombie process alive if startup fails before MainWindow shows
            if (!windowShown)
            {
                args.Handled = false;
                Shutdown(1);
                return;
            }
            args.Handled = true;
        };

        _singleInstanceMutex = new Mutex(true, @"Local\LabGuardKioskSingleInstance", out bool createdNew);
        if (!createdNew)
        {
            _singleInstanceMutex.Dispose();
            _singleInstanceMutex = null;
            Shutdown();
            return;
        }

        base.OnStartup(e);
        _mainWindow = new MainWindow();
        _mainWindow.Show();
        windowShown = true;
    }

    protected override void OnExit(ExitEventArgs e)
    {
        _mainWindow?.DisposeTray();
        if (_singleInstanceMutex is not null)
        {
            try { _singleInstanceMutex.ReleaseMutex(); } catch { }
            _singleInstanceMutex.Dispose();
            _singleInstanceMutex = null;
        }
        base.OnExit(e);
    }
}
