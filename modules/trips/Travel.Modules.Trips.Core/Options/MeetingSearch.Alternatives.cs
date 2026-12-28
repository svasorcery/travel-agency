using ErrorOr;

namespace Travel.Modules.Trips.Core.Options;

public sealed record WalkAlternative(
    string? ReleasedPin,
    int DelayMinutes,
    int BufferMinutes,
    int LeaveMinute,
    int ReturnMinute,
    IReadOnlyList<OptionStop> Stops,
    ShorterMeeting? Shorter
);

public sealed record ShorterMeeting(
    int EarliestStart,
    int LatestStart,
    int StartMinute,
    int DurationMinutes,
    int? OriginalStartBuffer
);

internal sealed partial class MeetingSearch
{
    // Probes never leave Core as selections. Each uses the complete planner and the
    // same final revision check as an accepted choice, including the other dates.
    private IReadOnlyList<WalkAlternative> Explore(
        WalkRebuild request,
        Func<WalkRebuild, ErrorOr<RankedTripOptions>> calculate,
        List<int> legal,
        int duration,
        CancellationToken token
    )
    {
        var flex = source.Flexibility!;
        var before = request.HotelBlocks.SingleOrDefault(b =>
            b.WalkAfter && b.Date == meeting.Date
        );
        var later = meeting.Appointment.StartMinute;
        if (before is null || before.Appointment.EndMinute > later)
            return [];
        var other = plan
            .Days.Single(d => d.Date == meeting.Date)
            .Blocks.Where(b =>
                b.BlockId != before.BlockId
                && b.BlockId != meeting.BlockId
                && b.StartTime is not null
                && b.EndTime is not null
            )
            .Select(b => new HotelAppointment(meeting.Date, b.StartTime!, b.EndTime!, "personal"))
            .ToArray();

        // Within each uninterrupted run of legal delays the last start gives
        // the most usable time. A different appointment may split those runs.
        var delays = legal.Where(d => d <= flex.MaxDelayMinutes).ToArray();
        if (delays.Length == 0)
            return [];
        var ends = delays
            .Where((d, i) => i == delays.Length - 1 || delays[i + 1] != d + 1)
            .ToArray();
        var alternatives = new List<WalkAlternative>();
        var visits = prior.Days.Single(d => d.Date == meeting.Date).Stops;
        if (visits.Count == 2 && visits.All(v => decisions.Pinned.Any(p => p.Id == v.Id)))
        {
            foreach (var visit in visits)
            {
                var best = ends.Select(delay => Probe(delay, 0, visit.Id, null))
                    .OfType<WalkAlternative>()
                    .OrderByDescending(a => Math.Min(a.BufferMinutes, flex.BufferMinutes))
                    .ThenBy(a => a.DelayMinutes)
                    .FirstOrDefault();
                if (best is null)
                    continue;
                // Keep the requested buffer if possible, otherwise the best one
                // still available. Avoid moving the meeting further than necessary.
                var goal = Math.Min(best.BufferMinutes, flex.BufferMinutes);
                var delay = EarliestDelay(best, goal);
                if (delay != best.DelayMinutes)
                    best = Probe(delay, goal, visit.Id, null);
                if (best is not null)
                    alternatives.Add(best);
            }
        }

        var original = before.Appointment.StartMinute;
        if (duration >= before.Appointment.EndMinute - original)
            return alternatives;
        var checkIn = prior.Hotel.CheckInAt;
        var earliest =
            meeting.Date == DateOnly.FromDateTime(checkIn.DateTime)
                ? (int)checkIn.TimeOfDay.TotalMinutes
                : 0;
        if (earliest > original)
            return alternatives;
        var starts = Enumerable
            .Range(earliest, original - earliest + 1)
            .Where(at => !other.Any(b => b.StartMinute < at + duration && b.EndMinute > at))
            .ToArray();
        var delayForBoth = ends.Where(d =>
                !other.Any(b =>
                    b.StartMinute < later + d && b.EndMinute > later + d - flex.BufferMinutes
                )
            )
            .Select(d => (int?)d)
            .LastOrDefault();
        if (delayForBoth is not { } shift)
            return alternatives;

        // On legal starts, finishing earlier only adds possible walk time.
        // Search the last feasible minute, then report a contiguous range.
        var low = 0;
        var high = starts.Length;
        while (low < high)
        {
            var mid = (low + high) / 2;
            if (Probe(shift, flex.BufferMinutes, null, starts[mid]) is null)
                high = mid;
            else
                low = mid + 1;
        }
        if (low == 0)
            return alternatives;
        var last = starts[low - 1];
        var begin = low - 1;
        while (begin > 0 && starts[begin - 1] == starts[begin] - 1)
            begin--;
        // Keep the whole advertised start range feasible at the proposed delay,
        // including its latest minute, even when the rounded start is earlier.
        var latest = Probe(shift, flex.BufferMinutes, null, last);
        if (latest is null)
            return alternatives;
        shift = EarliestDelay(latest, flex.BufferMinutes);
        var quarter = last / 15 * 15;
        var at = last == original || quarter < starts[begin] ? last : quarter;
        if (Probe(shift, flex.BufferMinutes, null, at) is { } both)
        {
            var unchanged = Probe(shift, 0, null, original);
            alternatives.Add(
                both with
                {
                    Shorter = new(starts[begin], last, at, duration, unchanged?.BufferMinutes),
                }
            );
        }
        return alternatives;

        int EarliestDelay(WalkAlternative candidate, int buffer) =>
            delays.First(d =>
                later + d - buffer >= candidate.ReturnMinute
                && !other.Any(b => b.StartMinute < later + d && b.EndMinute > later + d - buffer)
            );

        WalkAlternative? Probe(int delay, int buffer, string? released, int? start)
        {
            token.ThrowIfCancellationRequested();
            var choice = new MeetingFlexibility(
                meeting.BlockId,
                flex.MaxDelayMinutes,
                buffer,
                delay,
                ReleasedPin: released,
                FirstStartMinute: start,
                FirstDurationMinutes: start.HasValue ? duration : null
            );
            var proposed = source with { Flexibility = choice };
            var candidate = request with
            {
                Pinned = request.Pinned.Where(id => id != released).ToArray(),
                Source = proposed,
            };
            var bound = candidate.BindCalendar(plan, prior, decisions);
            if (bound.IsError)
                return null;
            var checkedPlan = calculate(bound.Value.AtDelay(delay));
            if (checkedPlan.IsError || checkedPlan.Value.First.Option is not { } option)
                return null;
            if (
                PlanRevision
                    .Build(
                        plan,
                        plan.TripId,
                        plan.Title,
                        plan.UpdatedAt,
                        source.EventBlockId,
                        source.EventBlockId,
                        prior.HotelEvent,
                        option,
                        proposed,
                        checkedPlan.Value.Decisions,
                        prior,
                        decisions
                    )
                    .IsError
            )
                return null;
            var day = option.Days.Single(d => d.Date == meeting.Date);
            var leave = HotelAppointment.Minute(day.WindowStart!) - option.HotelToWalkMinutes;
            var back = ReturnMinute(day);
            var freeFrom = other
                .Where(b => b.EndMinute <= later + delay)
                .Select(b => b.EndMinute)
                .Append(back)
                .Max();
            return new(released, delay, later + delay - freeFrom, leave, back, day.Stops, null);
        }
    }
}
