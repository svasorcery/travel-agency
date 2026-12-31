using ErrorOr;

namespace Travel.Modules.Trips.Core.Options;

public sealed record MeetingFlexibility(
    Guid BlockId,
    int MaxDelayMinutes,
    int BufferMinutes,
    [property: System.Text.Json.Serialization.JsonIgnore(
        Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull
    )]
        int? DelayMinutes = null,
    [property: System.Text.Json.Serialization.JsonIgnore(
        Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull
    )]
        int? ExploreMinutes = null,
    [property: System.Text.Json.Serialization.JsonIgnore(
        Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull
    )]
        string? ReleasedPin = null,
    [property: System.Text.Json.Serialization.JsonIgnore(
        Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull
    )]
        int? FirstStartMinute = null,
    [property: System.Text.Json.Serialization.JsonIgnore(
        Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull
    )]
        int? FirstDurationMinutes = null
)
{
    public bool IsValid() =>
        BlockId != Guid.Empty
        && MaxDelayMinutes is >= 0 and < 1440
        && BufferMinutes is >= 0 and < 1440
        && (DelayMinutes is null || DelayMinutes >= 0 && DelayMinutes <= MaxDelayMinutes)
        && (ExploreMinutes is null || ExploreMinutes is > 0 and < 1440 && DelayMinutes is null)
        && (
            ReleasedPin is null
            || ReleasedPin.Length is > 0 and <= 64
                && DelayMinutes is not null
                && FirstStartMinute is null
        )
        && (
            (FirstStartMinute is null && FirstDurationMinutes is null)
            || (
                DelayMinutes is not null
                && FirstStartMinute is >= 0 and < 1440
                && FirstDurationMinutes is > 0 and < 1440
                && FirstStartMinute + FirstDurationMinutes < 1440
            )
        );

    internal ErrorOr<HotelBlock[]> AdjustFirst(HotelBlock[] entries)
    {
        if (FirstStartMinute is not { } start)
            return entries;
        var first = entries.SingleOrDefault(b => b.WalkAfter);
        var second = entries.Single(b => b.BlockId == BlockId);
        var duration = FirstDurationMinutes!.Value;
        if (
            first is null
            || first.Date != second.Date
            || first.Appointment.EndMinute > second.Appointment.StartMinute
            || start > first.Appointment.StartMinute
            || duration >= first.Appointment.EndMinute - first.Appointment.StartMinute
        )
            return TripErrors.CalendarConflict;

        return entries
            .Select(b =>
                b == first
                    ? b with
                    {
                        Start = StopWindow.Clock(start),
                        End = StopWindow.Clock(start + duration),
                    }
                    : b
            )
            .OrderBy(b => b.Date)
            .ThenBy(b => b.Start, StringComparer.Ordinal)
            .ToArray();
    }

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

internal sealed partial class MeetingSearch(
    TripPlan plan,
    TripOption prior,
    HotelBlock meeting,
    RebuildSource source,
    WalkDecisions decisions,
    HotelBlock? first
)
{
    private readonly HotelAppointment[] fixedTimes = plan
        .Days.Single(d => d.Date == meeting.Date)
        .Blocks.Where(b =>
            b.BlockId != meeting.BlockId && b.StartTime is not null && b.EndTime is not null
        )
        .Select(b =>
            b.BlockId == first?.BlockId
                ? first.Appointment
                : new HotelAppointment(meeting.Date, b.StartTime!, b.EndTime!, "personal")
        )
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
        var released = walk.Source?.Flexibility?.ReleasedPin;
        if (released is not null)
        {
            var second = walk.HotelBlocks.Single(b =>
                b.BlockId == walk.Source!.Flexibility!.BlockId
            );
            var visits = prior.Days.SingleOrDefault(d => d.Date == second.Date)?.Stops;
            if (
                visits is not { Count: 2 }
                || !visits.Any(v => v.Id == released)
                || !visits.All(v => decisions?.Pinned.Any(p => p.Id == v.Id) == true)
                || walk.Pinned.Contains(released)
                || walk.Excluded.Contains(released)
                || !walk.HotelBlocks.Any(b =>
                    b.WalkAfter
                    && b.Date == second.Date
                    && b.Appointment.EndMinute <= second.Appointment.StartMinute
                )
            )
                return false;
        }
        // An evening stores the second mark. Rechecking that pair or explicitly
        // returning to the first meeting still requires both known timed entries.
        bool EveningPair(HotelBlock second) =>
            prior.Evening is not null
            && second.Date == plan.Brief.StartDate
            && second.BlockId
                == (walk.Source?.HotelWalk?.SecondBlockId ?? walk.Source?.Flexibility?.BlockId)
            && walk.HotelBlocks.Any(first =>
                first.WalkAfter
                && first.Date == second.Date
                && first.Appointment.EndMinute <= second.Appointment.StartMinute
                && decisions?.HotelBlocks?.Any(old =>
                    old.BlockId == first.BlockId && old.Date == first.Date
                ) == true
            );

        if (
            plan.Brief.Adults != prior.Flight.Adults
            || plan.Brief.Currency != prior.Price.Currency
            || walk.FlightId != prior.Flight.Id
            || walk.HotelId != prior.Hotel.Id
            || decisions is null
            || !decisions.Pinned.All(p => p.Id == released || walk.Pinned.Contains(p.Id))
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
                    b.BlockId == old.BlockId && (!old.WalkAfter || b.WalkAfter || EveningPair(b))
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

        if (day.Stops.Count == 0 || !KeepsVisits(saved, day, source.Flexibility!.ReleasedPin))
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
        if (probe.IsError)
            return probe;
        // A shorter route or earlier departure can still fit even when the
        // full walk would cross closing time. Do not invent timing advice.
        RankedTripOptions Refusal(MeetingAdvice? advice = null) =>
            unavailable with
            {
                Meeting = advice,
                Alternatives = flex.ExploreMinutes is { } minutes
                    ? Explore(request, calculate, legal, minutes, token)
                    : null,
            };
        if (probe.Value.First.Option is not { } option)
            // Shortening the first meeting can also remove an existing overlap
            // with another confirmed entry. Each proposal must still pass PlanRevision.
            return
                flex.ExploreMinutes is not null
                && probe.Value.First.Reasons.Any(r => r is "noWalks" or "calendarConflict")
                ? Refusal()
                : probe;
        // A conflict elsewhere (including an unmarked block over a flight)
        // invalidates even the explanatory minimum.
        if (
            !PreservesProgramme(prior, option, meeting.Date, flex.ReleasedPin)
            || plan.Days.Any(d =>
                d.Blocks.Any(b =>
                    b.BlockId != meeting.BlockId
                    && b.BlockId != first?.BlockId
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
            return Refusal(advice);
        var chosen = calculate(request.AtDelay(selected.Value));
        if (chosen.IsError || chosen.Value.First.Option is not { } result)
            return chosen;
        if (
            !PreservesProgramme(prior, result, meeting.Date, flex.ReleasedPin)
            || !day.Stops.SequenceEqual(result.Days.Single(d => d.Date == day.Date).Stops)
        )
            return unavailable;
        return chosen.Value with { Meeting = advice };
    }

    private static bool KeepsVisits(OptionDay original, OptionDay next, string? released) =>
        (released is null || next.Stops.Count == 1)
        && original.Stops.All(stop => stop.Id == released || next.Stops.Any(s => s.Id == stop.Id));

    internal static bool PreservesProgramme(
        TripOption original,
        TripOption next,
        DateOnly date,
        string? released
    ) =>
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
                        ? KeepsVisits(day, d, released)
                        : d.Stops.SequenceEqual(day.Stops)
                )
            )
        );
}
