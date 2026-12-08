namespace LabGuard.Shared.Security;

/// <summary>
/// Pure, O(1) evaluator for deciding whether a keystroke is blocked while the Kiosk lock screen is active.
/// </summary>
public static class KeyboardPolicyEvaluator
{
    public const int VkTab = 0x09;
    public const int VkEscape = 0x1B;
    public const int VkSpace = 0x20;
    public const int VkSnapshot = 0x2C;
    public const int VkLeft = 0x25;
    public const int VkRight = 0x27;
    public const int VkD = 0x44;
    public const int VkI = 0x49;
    public const int VkN = 0x4E;
    public const int VkP = 0x50;
    public const int VkR = 0x52;
    public const int VkT = 0x54;
    public const int VkW = 0x57;
    public const int VkLWin = 0x5B;
    public const int VkRWin = 0x5C;
    public const int VkF4 = 0x73;
    public const int VkF5 = 0x74;
    public const int VkF11 = 0x7A;
    public const int VkF12 = 0x7B;

    public static bool ShouldBlock(
        int vkCode,
        bool altDown,
        bool ctrlDown,
        bool shiftDown,
        bool winDown)
    {
        // Block Windows key and all Win+* shortcuts (Win+Tab, Win+D, Win+Ctrl+Left/Right/D/F4, Win+R, Win+L, etc.)
        if (vkCode == VkLWin || vkCode == VkRWin || winDown)
        {
            return true;
        }

        // Block Alt+Tab, Ctrl+Alt+Tab, Alt+Shift+Tab, Alt+Esc, Alt+F4, Alt+Space
        if (altDown && (vkCode == VkTab || vkCode == VkEscape || vkCode == VkF4 || vkCode == VkSpace))
        {
            return true;
        }

        // Block Ctrl+Esc (Start Menu) and Ctrl+Shift+Esc (Task Manager)
        if (ctrlDown && vkCode == VkEscape)
        {
            return true;
        }

        // Block browser/system function keys and PrintScreen
        if (vkCode == VkF5 || vkCode == VkF11 || vkCode == VkF12 || vkCode == VkSnapshot)
        {
            return true;
        }

        // Block browser reload/tab/window/devtools shortcuts inside WebView2
        if (ctrlDown && (vkCode == VkR || vkCode == VkW || vkCode == VkN || vkCode == VkT || vkCode == VkP))
        {
            return true;
        }

        if (ctrlDown && shiftDown && vkCode == VkI)
        {
            return true;
        }

        return false;
    }
}
