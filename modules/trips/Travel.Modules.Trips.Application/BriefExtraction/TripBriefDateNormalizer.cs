using System.Globalization;
using System.Text.RegularExpressions;
using Travel.IntegrationContracts.AI.TripsBriefExtraction;
using Travel.Modules.Trips.Core;

namespace Travel.Modules.Trips.Application.BriefExtraction;

public sealed record TripBriefDateResult(
    TripsBriefField StartDate,
    TripsBriefField EndDate,
    TripsBriefField DurationDays,
    TripsBriefIssue[] Issues,
    bool HasRelativeWords
);

public static class TripBriefDateNormalizer
{
    public const string Version = "trips-brief-dates-v1";
    private static readonly string[] Months =
    [
        "января",
        "февраля",
        "марта",
        "апреля",
        "мая",
        "июня",
        "июля",
        "августа",
        "сентября",
        "октября",
        "ноября",
        "декабря",
    ];
    private static readonly string[] Weekdays =
    [
        "воскресенье|воскресенья",
        "понедельник|понедельника",
        "вторник|вторника",
        "среда|среду|среды",
        "четверг|четверга",
        "пятница|пятницу|пятницы",
        "суббота|субботу|субботы",
    ];

    public static DateOnly? LocalDate(DateTimeOffset instant, string? zone) =>
        zone is "Europe/Moscow" or "Europe/Kaliningrad"
            ? DateOnly.FromDateTime(
                TimeZoneInfo
                    .ConvertTime(instant, TimeZoneInfo.FindSystemTimeZoneById(zone))
                    .DateTime
            )
            : null;

    public static DateTimeOffset ExpiresAt(DateTimeOffset instant, string? zone, bool relative)
    {
        var expiry = instant.AddMinutes(10);
        if (!relative || LocalDate(instant, zone) is not { } local)
            return expiry;
        var midnight = new DateTimeOffset(
            TimeZoneInfo.ConvertTimeToUtc(
                local.AddDays(1).ToDateTime(TimeOnly.MinValue),
                TimeZoneInfo.FindSystemTimeZoneById(zone!)
            ),
            TimeSpan.Zero
        );
        return midnight < expiry ? midnight : expiry;
    }

    public static TripBriefDateResult Normalize(
        string text,
        DateTimeOffset referenceInstant,
        string? referenceZone
    ) => Normalize(text, referenceInstant, referenceZone, requireExplicitPair: false, default);

    internal static TripBriefDateResult ExplicitPair(
        string text,
        CancellationToken cancellationToken
    ) => Normalize(text, default, null, requireExplicitPair: true, cancellationToken);

    private static TripBriefDateResult Normalize(
        string text,
        DateTimeOffset referenceInstant,
        string? referenceZone,
        bool requireExplicitPair,
        CancellationToken cancellationToken
    )
    {
        var start = BriefFields.Missing();
        var end = BriefFields.Missing();
        var duration = BriefFields.Missing();
        var issues = new List<TripsBriefIssue>();
        var dates = new List<(TripsBriefSpan Span, DateOnly? Date, string? Problem, bool End)>();
        var sharedRanges = new HashSet<TripsBriefSpan>();
        var relative = false;
        var sharedMonthRange = requireExplicitPair
            ? @"с\s+(?<first>[0-9]{1,2})\s+по\s+(?<last>[0-9]{1,2})\s+(?<month>"
                + string.Join('|', Months)
                + @")(?:\s+(?<year>[0-9]{4})(?:\s+года)?)?|"
            : "";
        var datePattern =
            @"(?<![\p{L}\p{N}])(?:"
            + sharedMonthRange
            + @"[0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{2}\.[0-9]{2}\.[0-9]{4}|[0-9]{1,2}\s+(?:"
            + string.Join('|', Months)
            + @")(?:\s+[0-9]{4}(?:\s+года)?)?|[0-9]{1,2}/[0-9]{1,2}/[0-9]{4}|послезавтра|завтра|сегодня)(?![\p{L}\p{N}])";
        foreach (Match match in TripBriefLexicon.Regex(datePattern).Matches(text))
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (TripBriefLexicon.IsNegative(text, match.Index))
                continue;
            var value = match.Value.ToLowerInvariant();
            var span = new TripsBriefSpan(match.Index, match.Index + match.Length);
            if (match.Groups["first"].Success)
            {
                sharedRanges.Add(span);
                var month = match.Groups["month"].Value.ToLowerInvariant();
                var year = match.Groups["year"].Value;
                foreach (var (day, endOfRange) in new[] { ("first", false), ("last", true) })
                {
                    var dateInRange = RussianDate(match.Groups[day].Value, month, year);
                    dates.Add((span, dateInRange.Date, dateInRange.Problem, endOfRange));
                }
                continue;
            }
            var isEnd = TripBriefLexicon
                .Regex(
                    @"(?:^|\s)(?:по|до)\s+(?:(?:(?:в|во)\s+)?(?:"
                        + string.Join("|", Weekdays)
                        + @")\s+)?$"
                )
                .IsMatch(text[..match.Index]);
            DateOnly? date = null;
            string? problem = null;
            if (value is "сегодня" or "завтра" or "послезавтра")
            {
                relative = true;
                var local = LocalDate(referenceInstant, referenceZone);
                if (local is null)
                    problem = requireExplicitPair
                        ? "unsupportedDateExpression"
                        : "referenceZoneMissing";
                else
                {
                    try
                    {
                        date = local.Value.AddDays(
                            value == "сегодня" ? 0
                            : value == "завтра" ? 1
                            : 2
                        );
                    }
                    catch (ArgumentOutOfRangeException)
                    {
                        problem = "invalidDate";
                    }
                }
            }
            else if (value.Contains('/'))
                problem = "dateFormatAmbiguous";
            else if (TripBriefLexicon.Regex(@"^[0-9]{1,2}\s+\p{L}+").IsMatch(value))
            {
                var parts = value.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
                (date, problem) = RussianDate(parts[0], parts[1], parts.ElementAtOrDefault(2));
            }
            else if (
                DateOnly.TryParseExact(
                    value,
                    ["yyyy-MM-dd", "dd.MM.yyyy"],
                    CultureInfo.InvariantCulture,
                    DateTimeStyles.None,
                    out var parsed
                )
            )
                date = parsed;
            else
                problem = "invalidDate";
            dates.Add((span, date, problem, isEnd));
        }
        var durations = TripBriefLexicon
            .Regex(
                @"(?<!\p{L})на\s+(?<n>"
                    + TripBriefLexicon.NumberPattern
                    + @")\s+(?:день|дня|дней)(?!\p{L})"
            )
            .Matches(text)
            .Cast<Match>()
            .Where(match => !TripBriefLexicon.IsNegative(text, match.Index))
            .ToArray();
        if (durations.Length > 0)
        {
            var counts = durations
                .Select(x => TripBriefLexicon.Number(x.Groups["n"].Value))
                .Distinct()
                .ToArray();
            var evidence = durations
                .Select(x => new TripsBriefSpan(x.Index, x.Index + x.Length))
                .ToArray();
            if (counts.Any(x => x is < 1 or > 14))
            {
                duration = BriefFields.State("invalid", evidence);
                issues.Add(BriefFields.Issue("durationBounds", ["durationDays"], evidence));
            }
            else if (counts.Length > 1)
            {
                duration = BriefFields.State("ambiguous", evidence);
                issues.Add(BriefFields.Issue("dateDurationConflict", ["durationDays"], evidence));
            }
            else
                duration = BriefFields.Extract(counts[0], evidence);
        }
        foreach (var item in dates)
        {
            var field = item.Date is { } date
                ? BriefFields.Extract(
                    date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                    item.Span
                )
                : BriefFields.State(
                    item.Problem == "invalidDate" ? "invalid" : "ambiguous",
                    [item.Span]
                );
            if (item.End && end.State == "missing")
                end = field;
            else if (!item.End && start.State == "missing")
                start = field;
            else
            {
                start = BriefFields.State("ambiguous", dates.Select(x => x.Span));
                end = start;
                issues.Add(
                    BriefFields.Issue(
                        "dateConflict",
                        ["startDate", "endDate"],
                        dates.Select(x => x.Span).ToArray()
                    )
                );
            }
            if (item.Problem is { } problem)
                issues.Add(
                    BriefFields.Issue(problem, [item.End ? "endDate" : "startDate"], item.Span)
                );
        }
        var group = dates
            .Select(x => x.Span)
            .Concat(duration.Evidence)
            .Distinct()
            .Take(4)
            .ToArray();
        if (
            dates.Any(x =>
                x.Problem is "yearMissing" or "dateFormatAmbiguous" or "referenceZoneMissing"
            )
        )
        {
            start = BriefFields.State("ambiguous", group);
            end = BriefFields.State("ambiguous", group);
        }
        var weekdayConflicts = new List<TripsBriefSpan>();
        foreach (var dated in dates.Where(date => date.Date is not null))
        {
            cancellationToken.ThrowIfCancellationRequested();
            var shared = sharedRanges.Contains(dated.Span);
            foreach (var (aliases, index) in Weekdays.Select((aliases, index) => (aliases, index)))
            {
                if (index == (int)dated.Date!.Value.DayOfWeek)
                    continue;
                var before = TripBriefLexicon
                    .Regex(
                        @"(?<![\p{L}\p{M}\p{N}_-])(?<weekday>"
                            + aliases
                            + @")(?![\p{L}\p{M}\p{N}_-])\s*\)?\s*,?\s*$"
                    )
                    .Match(text[..dated.Span.Start]);
                var after = TripBriefLexicon
                    .Regex(
                        @"^\s*(?:,\s*)?(?:\(\s*)?(?:(?:в|во)\s+)?(?<weekday>"
                            + aliases
                            + @")(?![\p{L}\p{M}\p{N}_-])"
                    )
                    .Match(text[dated.Span.End..]);
                if (before.Success && (!shared || !dated.End))
                {
                    var weekday = before.Groups["weekday"];
                    weekdayConflicts.Add(new(weekday.Index, weekday.Index + weekday.Length));
                }
                if (after.Success && (!shared || dated.End))
                {
                    var weekday = after.Groups["weekday"];
                    weekdayConflicts.Add(
                        new(
                            dated.Span.End + weekday.Index,
                            dated.Span.End + weekday.Index + weekday.Length
                        )
                    );
                }
            }
        }
        if (weekdayConflicts.Count > 0)
        {
            var evidence = weekdayConflicts.Concat(group).Distinct().Take(4).ToArray();
            start = BriefFields.State("ambiguous", evidence);
            end = BriefFields.State("ambiguous", evidence);
            issues.Add(
                BriefFields.Issue("weekdayDateConflict", ["startDate", "endDate"], evidence)
            );
        }
        if (start.State == "extracted" && end.State == "extracted")
        {
            var s = DateOnly.ParseExact(
                start.Value!.Value.GetString()!,
                "yyyy-MM-dd",
                CultureInfo.InvariantCulture
            );
            var e = DateOnly.ParseExact(
                end.Value!.Value.GetString()!,
                "yyyy-MM-dd",
                CultureInfo.InvariantCulture
            );
            if (e < s)
            {
                start = BriefFields.State("invalid", group);
                end = BriefFields.State("invalid", group);
                issues.Add(BriefFields.Issue("reversedDates", ["startDate", "endDate"], group));
            }
            else if (
                duration.State == "extracted"
                && duration.Value!.Value.GetInt32() != e.DayNumber - s.DayNumber + 1
            )
            {
                start = BriefFields.State("ambiguous", group);
                end = BriefFields.State("ambiguous", group);
                duration = BriefFields.State("ambiguous", group);
                issues.Add(
                    BriefFields.Issue(
                        "dateDurationConflict",
                        ["startDate", "endDate", "durationDays"],
                        group
                    )
                );
            }
            else if (TripDateRange.Create(s, e).IsError)
            {
                start = BriefFields.State("invalid", group);
                end = BriefFields.State("invalid", group);
                issues.Add(BriefFields.Issue("dateBounds", ["startDate", "endDate"], group));
            }
        }
        else if (
            !requireExplicitPair
            && start.State == "extracted"
            && end.State == "missing"
            && duration.State == "extracted"
        )
        {
            try
            {
                var s = DateOnly.ParseExact(
                    start.Value!.Value.GetString()!,
                    "yyyy-MM-dd",
                    CultureInfo.InvariantCulture
                );
                end = BriefFields.Extract(
                    s.AddDays(duration.Value!.Value.GetInt32() - 1)
                        .ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                    group
                );
            }
            catch (ArgumentOutOfRangeException)
            {
                start = BriefFields.State("invalid", group);
                end = BriefFields.State("invalid", group);
                issues.Add(BriefFields.Issue("invalidDate", ["startDate", "endDate"], group));
            }
        }
        var unsupported = TripBriefLexicon
            .Regex(
                @"следующие\s+выходные|выходные|следующ(?:ую|ая|ий)\s+\p{L}+|праздники|летом|зимой|весной|осенью|на\s+(?:"
                    + TripBriefLexicon.NumberPattern
                    + @")\s+(?:ночи|ночей|ночь|рабочих\s+дней)"
                    + (
                        requireExplicitPair && dates.Count == 0
                            ? @"|(?<!\p{L})в\s+(?:"
                                + TripBriefLexicon.MonthAfterPreposition
                                + @")(?!\p{L})"
                            : ""
                    )
            )
            .Match(text);
        if (unsupported.Success)
        {
            var span = new TripsBriefSpan(
                unsupported.Index,
                unsupported.Index + unsupported.Length
            );
            if (unsupported.Value.Contains("ноч", StringComparison.OrdinalIgnoreCase))
                duration = BriefFields.State("unsupported", [span]);
            else
            {
                start = BriefFields.State("unsupported", [span]);
                end = start;
            }
            issues.Add(
                BriefFields.Issue(
                    "unsupportedDateExpression",
                    unsupported.Value.Contains("ноч", StringComparison.OrdinalIgnoreCase)
                        ? ["durationDays"]
                        : ["startDate", "endDate"],
                    span
                )
            );
        }
        if (requireExplicitPair)
        {
            // A duration has no separate review row in the local rules contract.
            // Keep its evidence and require an explicit decision on the date pair.
            var pairIssue = issues.FirstOrDefault(issue => issue.Slots.Contains("durationDays"));
            if (
                pairIssue is not null
                && duration.State is "invalid" or "ambiguous" or "unsupported"
            )
                start = end = BriefFields.State(duration.State, pairIssue.Evidence);
            if (dates.Any(item => item.Problem == "invalidDate"))
                start = end = BriefFields.State("invalid", group);
            else if (relative)
                start = end = BriefFields.State("unsupported", group);
            else if (group.Length > 0 && (start.State == "missing" || end.State == "missing"))
            {
                start = end = BriefFields.State("ambiguous", group);
                issues.Add(
                    BriefFields.Issue("incompleteDatePair", ["startDate", "endDate"], group)
                );
            }
            issues = issues
                .Select(issue => issue with { Slots = ["startDate", "endDate"] })
                .ToList();
        }
        return new(start, end, duration, issues.DistinctBy(x => x.Code).ToArray(), relative);
    }

    private static (DateOnly? Date, string? Problem) RussianDate(
        string day,
        string month,
        string? year
    )
    {
        if (string.IsNullOrEmpty(year))
            return (null, "yearMissing");
        var y = int.Parse(year, CultureInfo.InvariantCulture);
        var m = Array.IndexOf(Months, month) + 1;
        var d = int.Parse(day, CultureInfo.InvariantCulture);
        return y is >= 1 and <= 9999 && m > 0 && d >= 1 && d <= DateTime.DaysInMonth(y, m)
            ? (new DateOnly(y, m, d), null)
            : (null, "invalidDate");
    }
}
