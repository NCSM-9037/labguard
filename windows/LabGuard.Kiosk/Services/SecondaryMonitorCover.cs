using System.Windows;
using System.Windows.Forms;
using System.Windows.Media;

namespace LabGuard.Kiosk.Services;

/// <summary>
/// Covers any secondary displays with a solid black TopMost window while the Kiosk lock screen is active.
/// </summary>
public sealed class SecondaryMonitorCover : IDisposable
{
    private readonly List<Window> _covers = [];
    private bool _allowClose;

    public void ShowCovers()
    {
        HideCovers();

        foreach (var screen in Screen.AllScreens)
        {
            if (screen.Primary) continue;

            var bounds = screen.Bounds;
            var cover = new Window
            {
                Title = "LabGuard Lock Cover",
                WindowStyle = WindowStyle.None,
                ResizeMode = ResizeMode.NoResize,
                ShowInTaskbar = false,
                Topmost = true,
                Background = System.Windows.Media.Brushes.Black,
                WindowStartupLocation = WindowStartupLocation.Manual,
                Left = bounds.Left,
                Top = bounds.Top,
                Width = bounds.Width,
                Height = bounds.Height,
            };
            cover.Closing += (_, e) =>
            {
                if (!_allowClose) e.Cancel = true;
            };
            cover.Show();
            _covers.Add(cover);
        }
    }

    public void HideCovers()
    {
        _allowClose = true;
        try
        {
            foreach (var cover in _covers)
            {
                try
                {
                    cover.Close();
                }
                catch
                {
                    // Ignore if already closed
                }
            }
            _covers.Clear();
        }
        finally
        {
            _allowClose = false;
        }
    }

    public void Dispose()
    {
        HideCovers();
        GC.SuppressFinalize(this);
    }
}
