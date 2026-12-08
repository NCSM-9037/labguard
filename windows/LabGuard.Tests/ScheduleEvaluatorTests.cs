using LabGuard.Shared.Models;
using LabGuard.Shared.Scheduling;
using Xunit;

namespace LabGuard.Tests;

public class ScheduleEvaluatorTests
{
    [Fact]
    public void SameDayWindow_EnforcesStartInclusiveEndExclusive()
    {
        var rule = new ScheduleRuleDto
        {
            Id = "lunch",
            Title = "Lunch Break",
            DaysOfWeek = [1, 2, 3, 4, 5],
            StartTime = "13:00",
            EndTime = "14:00",
        };

        // Monday Dec 7, 2026
        Assert.False(ScheduleEvaluator.IsScheduleActiveAt(rule, new DateTime(2026, 12, 7, 12, 59, 0)));
        Assert.True(ScheduleEvaluator.IsScheduleActiveAt(rule, new DateTime(2026, 12, 7, 13, 0, 0)));
        Assert.True(ScheduleEvaluator.IsScheduleActiveAt(rule, new DateTime(2026, 12, 7, 13, 59, 0)));
        Assert.False(ScheduleEvaluator.IsScheduleActiveAt(rule, new DateTime(2026, 12, 7, 14, 0, 0)));

        // Sunday Dec 6, 2026 -> not scheduled
        Assert.False(ScheduleEvaluator.IsScheduleActiveAt(rule, new DateTime(2026, 12, 6, 13, 30, 0)));
    }

    [Fact]
    public void OvernightWindow_WrapsAcrossMidnightIntoNextDay()
    {
        var rule = new ScheduleRuleDto
        {
            Id = "night",
            Title = "Night Lock",
            DaysOfWeek = [6], // Saturday 21:00 -> Sunday 07:00
            StartTime = "21:00",
            EndTime = "07:00",
        };

        // Saturday 21:00 -> locked
        Assert.True(ScheduleEvaluator.IsScheduleActiveAt(rule, new DateTime(2026, 12, 5, 21, 0, 0)));
        // Sunday 06:59 -> locked
        Assert.True(ScheduleEvaluator.IsScheduleActiveAt(rule, new DateTime(2026, 12, 6, 6, 59, 0)));
        // Sunday 07:00 -> unlocked
        Assert.False(ScheduleEvaluator.IsScheduleActiveAt(rule, new DateTime(2026, 12, 6, 7, 0, 0)));
        // Sunday 22:00 -> unlocked because Sunday isn't in DaysOfWeek
        Assert.False(ScheduleEvaluator.IsScheduleActiveAt(rule, new DateTime(2026, 12, 6, 22, 0, 0)));
    }

    [Fact]
    public void GetActiveLock_ReturnsFirstMatchingRuleOrNull()
    {
        var rules = new List<ScheduleRuleDto>
        {
            new() { Id = "1", Title = "Morning Prep", DaysOfWeek = [2], StartTime = "08:00", EndTime = "09:00" },
            new() { Id = "2", Title = "Exam Lock", DaysOfWeek = [2], StartTime = "10:00", EndTime = "12:00" },
        };

        var active = ScheduleEvaluator.GetActiveLock(rules, new DateTime(2026, 12, 8, 10, 30, 0));
        Assert.NotNull(active);
        Assert.Equal("Exam Lock", active!.Title);

        var inactive = ScheduleEvaluator.GetActiveLock(rules, new DateTime(2026, 12, 8, 9, 30, 0));
        Assert.Null(inactive);
    }
}
