using LabGuard.Shared.Models;

namespace LabGuard.Shared.Scheduling;

/// <summary>
/// Evaluates lab computer lock schedules against local wall-clock time.
/// Supports same-day windows (e.g. 13:00-14:00) and overnight wraps (e.g. 21:00-07:00).
/// </summary>
public static class ScheduleEvaluator
{
    public static bool TryParseTimeMinutes(string? hhmm, out int totalMinutes)
    {
        totalMinutes = 0;
        if (string.IsNullOrWhiteSpace(hhmm)) return false;

        string[] parts = hhmm.Trim().Split(':');
        if (parts.Length != 2) return false;
        if (!int.TryParse(parts[0], out int hour) || !int.TryParse(parts[1], out int minute))
        {
            return false;
        }
        if (hour < 0 || hour > 23 || minute < 0 || minute > 59)
        {
            return false;
        }

        totalMinutes = (hour * 60) + minute;
        return true;
    }

    public static bool IsScheduleActiveAt(ScheduleRuleDto rule, DateTime localNow)
    {
        if (rule.DaysOfWeek is null || rule.DaysOfWeek.Count == 0) return false;
        if (!TryParseTimeMinutes(rule.StartTime, out int startMin)) return false;
        if (!TryParseTimeMinutes(rule.EndTime, out int endMin)) return false;
        if (startMin == endMin) return false;

        int today = (int)localNow.DayOfWeek;
        int nowMin = (localNow.Hour * 60) + localNow.Minute;

        if (startMin < endMin)
        {
            return rule.DaysOfWeek.Contains(today) && nowMin >= startMin && nowMin < endMin;
        }

        int yesterday = (today + 6) % 7;
        return (rule.DaysOfWeek.Contains(today) && nowMin >= startMin)
            || (rule.DaysOfWeek.Contains(yesterday) && nowMin < endMin);
    }

    public static ScheduleRuleDto? GetActiveLock(IEnumerable<ScheduleRuleDto> rules, DateTime localNow)
    {
        foreach (var rule in rules)
        {
            if (IsScheduleActiveAt(rule, localNow))
            {
                return rule;
            }
        }
        return null;
    }
}
