using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Windows.Forms;

namespace LabGuard.Kiosk.Services;

/// <summary>
/// Captures the primary desktop inside Session 1 (the student session) and encodes compressed JPEGs
/// for P2P WebRTC (15 FPS) or fallback relay (~1.5 FPS).
/// </summary>
public static class ScreenCaptureService
{
    private static readonly ImageCodecInfo? JpegCodec = ImageCodecInfo
        .GetImageEncoders()
        .FirstOrDefault(c => c.FormatID == ImageFormat.Jpeg.Guid);

    public static string? CapturePrimaryScreenAsDataUrl(int maxWidth = 1280, long jpegQuality = 65L)
    {
        try
        {
            var screen = Screen.PrimaryScreen;
            if (screen is null) return null;

            Rectangle bounds = screen.Bounds;
            if (bounds.Width <= 0 || bounds.Height <= 0) return null;

            using var raw = new Bitmap(bounds.Width, bounds.Height, PixelFormat.Format24bppRgb);
            using (var g = Graphics.FromImage(raw))
            {
                g.CopyFromScreen(bounds.Left, bounds.Top, 0, 0, bounds.Size, CopyPixelOperation.SourceCopy);
            }

            Bitmap target = raw;
            Bitmap? resized = null;
            if (bounds.Width > maxWidth)
            {
                int targetHeight = Math.Max(1, (int)Math.Round(bounds.Height * (maxWidth / (double)bounds.Width)));
                resized = new Bitmap(maxWidth, targetHeight, PixelFormat.Format24bppRgb);
                using var rg = Graphics.FromImage(resized);
                rg.InterpolationMode = InterpolationMode.Bilinear;
                rg.DrawImage(raw, 0, 0, maxWidth, targetHeight);
                target = resized;
            }

            try
            {
                using var ms = new MemoryStream();
                if (JpegCodec is not null)
                {
                    using var ep = new EncoderParameters(1);
                    ep.Param[0] = new EncoderParameter(Encoder.Quality, jpegQuality);
                    target.Save(ms, JpegCodec, ep);
                }
                else
                {
                    target.Save(ms, ImageFormat.Jpeg);
                }

                return "data:image/jpeg;base64," + Convert.ToBase64String(ms.ToArray());
            }
            finally
            {
                resized?.Dispose();
            }
        }
        catch
        {
            // Secure desktop (UAC / Ctrl+Alt+Del) blocks CopyFromScreen cleanly
            return null;
        }
    }
}
