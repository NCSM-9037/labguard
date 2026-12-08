using LabGuard.Shared.Security;
using Xunit;

namespace LabGuard.Tests;

public sealed class KeyboardPolicyEvaluatorTests
{
    [Theory]
    [InlineData(KeyboardPolicyEvaluator.VkLWin, false, false, false, false)]
    [InlineData(KeyboardPolicyEvaluator.VkRWin, false, false, false, false)]
    [InlineData(KeyboardPolicyEvaluator.VkTab, false, false, false, true)]     // Win+Tab
    [InlineData(KeyboardPolicyEvaluator.VkLeft, false, true, false, true)]     // Win+Ctrl+Left (Desktop Switch)
    [InlineData(KeyboardPolicyEvaluator.VkRight, false, true, false, true)]    // Win+Ctrl+Right (Desktop Switch)
    [InlineData(KeyboardPolicyEvaluator.VkD, false, true, false, true)]        // Win+Ctrl+D (New Desktop)
    [InlineData(KeyboardPolicyEvaluator.VkF4, false, true, false, true)]       // Win+Ctrl+F4 (Close Desktop)
    [InlineData(KeyboardPolicyEvaluator.VkD, false, false, false, true)]       // Win+D
    [InlineData(KeyboardPolicyEvaluator.VkTab, true, false, false, false)]     // Alt+Tab
    [InlineData(KeyboardPolicyEvaluator.VkTab, true, true, false, false)]      // Ctrl+Alt+Tab
    [InlineData(KeyboardPolicyEvaluator.VkEscape, true, false, false, false)]  // Alt+Esc
    [InlineData(KeyboardPolicyEvaluator.VkF4, true, false, false, false)]      // Alt+F4
    [InlineData(KeyboardPolicyEvaluator.VkSpace, true, false, false, false)]   // Alt+Space
    [InlineData(KeyboardPolicyEvaluator.VkEscape, false, true, false, false)]  // Ctrl+Esc
    [InlineData(KeyboardPolicyEvaluator.VkEscape, false, true, true, false)]   // Ctrl+Shift+Esc
    [InlineData(KeyboardPolicyEvaluator.VkF11, false, false, false, false)]    // F11
    [InlineData(KeyboardPolicyEvaluator.VkF12, false, false, false, false)]    // F12
    [InlineData(KeyboardPolicyEvaluator.VkSnapshot, false, false, false, false)] // PrintScreen
    [InlineData(KeyboardPolicyEvaluator.VkR, false, true, false, false)]       // Ctrl+R
    [InlineData(KeyboardPolicyEvaluator.VkI, false, true, true, false)]        // Ctrl+Shift+I
    public void BlocksUnauthorizedSystemAndDesktopSwitchShortcuts(
        int vkCode, bool altDown, bool ctrlDown, bool shiftDown, bool winDown)
    {
        Assert.True(KeyboardPolicyEvaluator.ShouldBlock(vkCode, altDown, ctrlDown, shiftDown, winDown));
    }

    [Theory]
    [InlineData(0x41, false, false, false, false)] // 'A'
    [InlineData(0x41, false, false, true, false)]  // 'Shift+A'
    [InlineData(0x31, false, false, false, false)] // '1'
    [InlineData(0x08, false, false, false, false)] // Backspace
    [InlineData(0x0D, false, false, false, false)] // Enter
    [InlineData(KeyboardPolicyEvaluator.VkTab, false, false, false, false)] // Tab between fields
    [InlineData(KeyboardPolicyEvaluator.VkLeft, false, false, false, false)] // Cursor Left in input
    [InlineData(KeyboardPolicyEvaluator.VkRight, false, false, false, false)] // Cursor Right in input
    public void AllowsAuthorizedTypingAndNavigationKeys(
        int vkCode, bool altDown, bool ctrlDown, bool shiftDown, bool winDown)
    {
        Assert.False(KeyboardPolicyEvaluator.ShouldBlock(vkCode, altDown, ctrlDown, shiftDown, winDown));
    }
}
