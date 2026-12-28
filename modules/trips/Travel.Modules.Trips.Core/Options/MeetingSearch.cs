using ErrorOr;

namespace Travel.Modules.Trips.Core.Options;

public sealed record MeetingFlexibility(
    Guid BlockId,
    int MaxDelayMinutes,
    int BufferMinutes,
    [property: System.Text.Json.Serialization.JsonIgnore(
        Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull
    )]
        int? DelayMinutes = null
)
{
    public bool IsValid() =>
        BlockId != Guid.Empty
        && MaxDelayMinutes is >= 0 and < 1440
        && BufferMinutes is >= 0 and < 1440
        && (DelayMinutes is null || DelayMinutes >= 0 && DelayMinutes <= MaxDelayMinutes);

    internal ErrorOr<HotelBlock[]> Shift(IReadOnlyList<HotelBlock> entries, int delay)
    {
        var block = entries.SingleOrDefault(b => b.BlockId == BlockId);
        if (
            block is null
            || block.WalkAfter
            || delay < 0
            || delay >= 1440 - block.Appointment.EndMinute
        )
            return TripErrors.InvalidInput;
        var moved = block with
        {
            Start = StopWindow.Clock(block.Appointment.StartMinute + delay),
            End = StopWindow.Clock(block.Appointment.EndMinute + delay),
        };
        return entries
            .Select(b => b == block ? moved : b)
            .OrderBy(b => b.Date)
            .ThenBy(b => b.Start, StringComparer.Ordinal)
            .ToArray();
    }
}

public sealed record MeetingAdvice(
    int LeaveMinute,
    int ReturnMinute,
    int MinimumDelay,
    int? QuarterDelay,
    int? BufferedDelay,
    int? SuggestedDelay,
    int? SelectedDelay,
    IReadOnlyList<OptionStop> Stops
);

internal sealed class MeetingSearch(
    TripPlan plan,
    TripOption prior,
    HotelBlock meeting,
    RebuildSource source
)
{
    private readonly HotelAppointment[] fixedTimes = plan
        .Days.Single(d => d.Date == meeting.Date)
        .Blocks.Where(b =>
            b.BlockId != meeting.BlockId && b.StartTime is not null && b.EndTime is not null
        )
        .Select(b => new HotelAppointment(meeting.Date, b.StartTime!, b.EndTime!, "personal"))
        .ToArray();

    // These intervals limit departure and return. They are never saved as hotel marks.
    internal IReadOnlyList<HotelAppointment> Unmarked { get; } =
        plan
            .Days.Single(d => d.Date == meeting.Date)
            .Blocks.Where(b =>
                b.StartTime is not null
                && b.EndTime is not null
                && b.BlockId != source.EventBlockId
                && !source.HotelBlockIds!.Contains(b.BlockId)
            )
            .Select(b => new HotelAppointment(meeting.Date, b.StartTime!, b.EndTime!, "personal"))
            .ToArray();

    internal static bool Preserves(
        TripPlan plan,
        TripOption prior,
        WalkDecisions? decisions,
        WalkRebuild walk
    )
    {
        if (
            walk.FlightId != prior.Flight.Id
            || walk.HotelId != prior.Hotel.Id
            || decisions is null
            || !decisions.Pinned.All(p => walk.Pinned.Contains(p.Id))
            || !decisions.Excluded.All(p => walk.Excluded.Contains(p.Id))
            || !decisions.WalkDates.All(walk.WalkDates.Contains)
            // Reapply decisions to the current timed IDs. Times come from this revision,
            // including entries explicitly marked again after a manual edit.
            || decisions.HotelBlocks?.Any(old =>
                plan.Days.Any(d =>
                    d.Blocks.Any(b =>
                        b.BlockId == old.BlockId && b.StartTime is not null && b.EndTime is not null
                    )
                )
                && !walk.HotelBlocks.Any(b =>
                    b.BlockId == old.BlockId && (!old.WalkAfter || b.WalkAfter)
                )
            ) == true
        )
            return false;
        if (walk.Source?.EventBlockId is not { } eventId)
            return walk.HotelEvent is null && prior.HotelEvent is null;
        return walk.HotelEvent is { } call
            && call.Kind == prior.HotelEvent?.Kind
            && plan.Days.Any(d =>
                d.Date == call.Date
                && d.Blocks.Any(b =>
                    b.BlockId == eventId && b.StartTime == call.Start && b.EndTime == call.End
                )
            );
    }

    // Only catalogue C is eligible, with a single allowance for every stop.
    internal int ReturnMinute(OptionDay day) =>
        day.Date == meeting.Date
            ? HotelAppointment.Minute(day.Stops[^1].End) + prior.WalkToHotelMinutes
            : 0;

    internal bool Free(int start, int end) =>
        !fixedTimes.Any(b => b.StartMinute < end && b.EndMinute > start);

    internal bool Allows(OptionDay day, IReadOnlyList<HotelBlock> entries)
    {
        var saved = prior.Days.Single(d => d.Date == day.Date);
        if (day.Date != meeting.Date)
            // An edited calendar can change the free window of an otherwise
            // unchanged date. Preserve the actual timed visits, including none.
            return day.Stops.SequenceEqual(saved.Stops);

        if (day.Stops.Count == 0 || saved.Stops.Any(s => !day.Stops.Any(p => p.Id == s.Id)))
            return false;
        var leave = HotelAppointment.Minute(day.WindowStart!) - prior.HotelToWalkMinutes;
        var back = ReturnMinute(day);
        return back <= entries.Single(b => b.BlockId == meeting.BlockId).Appointment.StartMinute
            && !fixedTimes.Any(b => b.StartMinute < back && b.EndMinute > leave);
    }

    internal ErrorOr<RankedTripOptions> Find(
        WalkRebuild request,
        Func<WalkRebuild, ErrorOr<RankedTripOptions>> calculate,
        TripOptionPreview conflict,
        CancellationToken token
    )
    {
        var flex = request.Source!.Flexibility!;
        var start = meeting.Appointment.StartMinute;
        var end = meeting.Appointment.EndMinute;
        var lastEnd =
            meeting.Date == DateOnly.FromDateTime(prior.Hotel.CheckOutAt.DateTime)
                ? Math.Min(1439, (int)prior.Hotel.CheckOutAt.TimeOfDay.TotalMinutes)
                : 1439;
        var unavailable = new RankedTripOptions(conflict);

        // Enumerate cheap calendar intervals, not a full route search per minute.
        // Never assume that feasible starts remain feasible across a later commitment.
        var legal = new List<int>();
        for (var delay = 0; delay <= lastEnd - end; delay++)
        {
            token.ThrowIfCancellationRequested();
            if (Free(start + delay, end + delay))
                legal.Add(delay);
        }
        if (legal.Count == 0)
            return unavailable;

        // Every route before an earlier legal start is also available before the latest one.
        // Search all complete programmes there, preferring the earliest possible return.
        var probe = calculate(request.AtDelay(legal[^1]));
        if (probe.IsError || probe.Value.First.Option is not { } option)
            return probe;
        // A conflict elsewhere (including an unmarked block over a flight)
        // invalidates even the explanatory minimum.
        if (
            !PreservesProgramme(prior, option, meeting.Date)
            || plan.Days.Any(d =>
                d.Blocks.Any(b =>
                    b.BlockId != meeting.BlockId
                    && b.BlockId != request.Source.EventBlockId
                    && PlanRevision.Overlaps(
                        b.ToInput(),
                        d.Date,
                        option.HotelEvent,
                        option.Days.Single(day => day.Date == d.Date),
                        option
                    )
                )
            )
        )
            return unavailable;
        var day = option.Days.Single(d => d.Date == meeting.Date);
        var leave = HotelAppointment.Minute(day.WindowStart!) - option.HotelToWalkMinutes;
        var back = ReturnMinute(day);
        var fitting = legal.Where(d => start + d >= back).ToArray();
        // A buffer is uninterrupted time immediately before the meeting. Elapsed
        // time since the return can include other appointments.
        bool FitsBuffer(int delay, int buffer) =>
            start + delay - back >= buffer && Free(start + delay - buffer, start + delay);
        int? First(int buffer, bool quarter) =>
            fitting
                .Where(d => FitsBuffer(d, buffer) && (!quarter || (start + d) % 15 == 0))
                .Select(d => (int?)d)
                .FirstOrDefault();

        var exact = First(flex.BufferMinutes, false);
        var rounded = First(flex.BufferMinutes, true);
        var selected = flex.DelayMinutes ?? (rounded <= flex.MaxDelayMinutes ? rounded : exact);
        if (
            selected > flex.MaxDelayMinutes
            || selected is { } shift
                && (!fitting.Contains(shift) || !FitsBuffer(shift, flex.BufferMinutes))
        )
            selected = null;
        var advice = new MeetingAdvice(
            leave,
            back,
            fitting[0],
            First(0, true),
            exact,
            rounded,
            selected,
            day.Stops
        );
        if (selected is null)
            return unavailable with { Meeting = advice };
        var chosen = calculate(request.AtDelay(selected.Value));
        if (chosen.IsError || chosen.Value.First.Option is not { } result)
            return chosen;
        if (
            !PreservesProgramme(prior, result, meeting.Date)
            || !day.Stops.SequenceEqual(result.Days.Single(d => d.Date == day.Date).Stops)
        )
            return unavailable;
        return chosen.Value with { Meeting = advice };
    }

    internal static bool PreservesProgramme(TripOption original, TripOption next, DateOnly date) =>
        original.Flight == next.Flight
        && original.Hotel == next.Hotel
        && original.Price.Components.SequenceEqual(next.Price.Components)
        && original.Price.KnownSubtotal == next.Price.KnownSubtotal
        && original.Days.Count == next.Days.Count
        && original.Days.All(day =>
            next.Days.Any(d =>
                d.Date == day.Date
                && (
                    d.Date == date
                        ? day.Stops.All(stop => d.Stops.Any(s => s.Id == stop.Id))
                        : d.Stops.SequenceEqual(day.Stops)
                )
            )
        );
}
