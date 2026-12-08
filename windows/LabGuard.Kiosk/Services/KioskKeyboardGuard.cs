using System.Diagnostics;
using System.Runtime.InteropServices;
using LabGuard.Shared.Security;

namespace LabGuard.Kiosk.Services;

/// <summary>
/// Installs a low-level Windows keyboard hook (WH_KEYBOARD_LL) while the Kiosk login screen is active.
/// Automatically tracks Win key state and delegates shortcut decisions to KeyboardPolicyEvaluator.
/// </summary>
public sealed class KioskKeyboardGuard : IDisposable
{
    private const int WhKeyboardLl = 13;
    private const int WmKeyDown = 0x0100;
    private const int WmKeyUp = 0x0101;
    private const int WmSysKeyDown = 0x0104;
    private const int WmSysKeyUp = 0x0105;
    private const int LlkhfAltDown = 0x20;
    private const int VkControl = 0x11;
    private const int VkShift = 0x10;

    private delegate IntPtr LowLevelKeyboardProc(int nCode, IntPtr wParam, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)]
    private struct KbdLlHookStruct
    {
        public int vkCode;
        public int scanCode;
        public int flags;
        public int time;
        public IntPtr dwExtraInfo;
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr SetWindowsHookEx(int idHook, LowLevelKeyboardProc lpfn, IntPtr hMod, uint dwThreadId);

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool UnhookWindowsHookEx(IntPtr hhk);

    [DllImport("user32.dll")]
    private static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);

    [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
    private static extern IntPtr GetModuleHandle(string? lpModuleName);

    [DllImport("user32.dll")]
    private static extern short GetAsyncKeyState(int vKey);

    private readonly LowLevelKeyboardProc _proc;
    private IntPtr _hookHandle = IntPtr.Zero;
    private bool _lWinDown;
    private bool _rWinDown;

    public bool IsEnabled { get; private set; }

    public KioskKeyboardGuard()
    {
        _proc = HookCallback;
    }

    public void Enable()
    {
        if (IsEnabled) return;
        using var curProcess = Process.GetCurrentProcess();
        using var curModule = curProcess.MainModule;
        IntPtr hMod = GetModuleHandle(curModule?.ModuleName);
        _hookHandle = SetWindowsHookEx(WhKeyboardLl, _proc, hMod, 0);
        IsEnabled = _hookHandle != IntPtr.Zero;
    }

    public void Disable()
    {
        if (!IsEnabled) return;
        if (_hookHandle != IntPtr.Zero)
        {
            UnhookWindowsHookEx(_hookHandle);
            _hookHandle = IntPtr.Zero;
        }
        _lWinDown = false;
        _rWinDown = false;
        IsEnabled = false;
    }

    private IntPtr HookCallback(int nCode, IntPtr wParam, IntPtr lParam)
    {
        if (nCode >= 0)
        {
            var info = Marshal.PtrToStructure<KbdLlHookStruct>(lParam);
            int msg = wParam.ToInt32();
            bool isDown = msg == WmKeyDown || msg == WmSysKeyDown;
            bool isUp = msg == WmKeyUp || msg == WmSysKeyUp;

            if (info.vkCode == KeyboardPolicyEvaluator.VkLWin)
            {
                _lWinDown = isDown && !isUp;
                return (IntPtr)1;
            }
            if (info.vkCode == KeyboardPolicyEvaluator.VkRWin)
            {
                _rWinDown = isDown && !isUp;
                return (IntPtr)1;
            }

            if (isDown)
            {
                bool altDown = (info.flags & LlkhfAltDown) != 0;
                bool ctrlDown = (GetAsyncKeyState(VkControl) & 0x8000) != 0;
                bool shiftDown = (GetAsyncKeyState(VkShift) & 0x8000) != 0;
                bool winDown = _lWinDown || _rWinDown
                    || (GetAsyncKeyState(KeyboardPolicyEvaluator.VkLWin) & 0x8000) != 0
                    || (GetAsyncKeyState(KeyboardPolicyEvaluator.VkRWin) & 0x8000) != 0;

                if (KeyboardPolicyEvaluator.ShouldBlock(info.vkCode, altDown, ctrlDown, shiftDown, winDown))
                {
                    return (IntPtr)1;
                }
            }
        }

        return CallNextHookEx(_hookHandle, nCode, wParam, lParam);
    }

    public void Dispose()
    {
        Disable();
        GC.SuppressFinalize(this);
    }
}
