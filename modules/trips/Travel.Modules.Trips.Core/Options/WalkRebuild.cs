using System.Text.Json.Serialization;
using ErrorOr;
using Travel.Modules.Trips.Core.Itineraries;

namespace Travel.Modules.Trips.Core.Options;

public sealed record RebuildSource(
    Guid TripId,
    string Revision,
    Guid? EventBlockId = null,
    IReadOnlyList<Guid>? HotelBlockIds = null,
    Guid? WalkAfterBlockId = null,
    MeetingFlexibility? Flexibility = null,
    HotelWalkRequest? BeforeCheckIn = null,
    HotelWalkRequest? AfterCheckout = null,
    HotelWalkRequest? Evening = null
)
{
    internal HotelWalkRequest? HotelWalk => BeforeCheckIn ?? AfterCheckout ?? Evening;
    internal Guid? PlannedWalkAfter =>
        HotelWalk is null ? WalkAfterBlockId : Evening?.SecondBlockId;

    public bool IsValid() =>
        TripId != Guid.Empty
        && EventBlockId != Guid.Empty
        && (
            HotelBlockIds is null
            || (
                HotelBlockIds.Count is > 0 and <= MaximumBlocks
                && HotelBlockIds.All(id => id != Guid.Empty && id != EventBlockId)
                && HotelBlockIds.Distinct().Count() == HotelBlockIds.Count
            )
        )
        && (WalkAfterBlockId is null || HotelBlockIds?.Contains(WalkAfterBlockId.Value) == true)
        && (
            Flexibility is null
            || (
                Flexibility.IsValid()
                && HotelBlockIds?.Contains(Flexibility.BlockId) == true
                && Flexibility.BlockId != WalkAfterBlockId
            )
        )
        && (
            HotelWalk is null
            || (
                Flexibility is null
                && (BeforeCheckIn is null || AfterCheckout is null)
                && (Evening is null || BeforeCheckIn is null && AfterCheckout is null)
                && HotelWalk.IsValid(Evening is not null)
                && WalkAfterBlockId is not null
                && WalkAfterBlockId != HotelWalk.SecondBlockId
                && HotelBlockIds?.Contains(HotelWalk.SecondBlockId) == true
            )
        )
        && long.TryParse(
            Revision,
            System.Globalization.NumberStyles.None,
            System.Globalization.CultureInfo.InvariantCulture,
            out var number
        )
        && number > 0
        && Revision == number.ToString(System.Globalization.CultureInfo.InvariantCulture);

    public const int MaximumBlocks = 8 * WalkRebuild.MaximumDays;

    public ErrorOr<HotelBlock[]> Resolve(TripPlan plan)
    {
        if (
            !IsValid()
            || TripId != plan.TripId
            || Revision != plan.Revision.ToString(System.Globalization.CultureInfo.InvariantCulture)
        )
            return TripErrors.InvalidInput;
        if (HotelBlockIds is null)
            return Array.Empty<HotelBlock>();
        var entries = plan
            .Days.SelectMany(day =>
                day.Blocks.Where(block =>
                        HotelBlockIds.Contains(block.BlockId)
                        && block.StartTime != null
                        && block.EndTime != null
                    )
                    .Select(block => new HotelBlock(
                        block.BlockId,
                        day.Date,
                        block.StartTime!,
                        block.EndTime!,
                        block.BlockId == WalkAfterBlockId
                    ))
            )
            .OrderBy(b => b.Date)
            .ThenBy(b => b.Start, StringComparer.Ordinal)
            .ToArray();
        return entries.Length == HotelBlockIds.Count ? entries : TripErrors.InvalidInput;
    }

    public ErrorOr<HotelBlock[]> PlannedBlocks(TripPlan plan)
    {
        var entries = Resolve(plan);
        if (entries.IsError)
            return entries.Errors;
        if (HotelWalk is not null)
            return entries
                .Value.Select(b => b with { WalkAfter = b.BlockId == PlannedWalkAfter })
                .ToArray();
        if (Flexibility is null)
            return entries;
        if (Flexibility.DelayMinutes is not { } delay)
            return TripErrors.InvalidInput;
        var adjusted = Flexibility.AdjustFirst(entries.Value);
        return adjusted.IsError ? adjusted.Errors : Flexibility.Shift(adjusted.Value, delay);
    }

    public override string ToString() => nameof(RebuildSource);
}

public sealed record SavedPlace(string Id, string Title);

public sealed record WalkDecisions(
    IReadOnlyList<SavedPlace> Pinned,
    IReadOnlyList<SavedPlace> Excluded,
    IReadOnlyList<DateOnly> WalkDates,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
        IReadOnlyList<HotelBlock>? HotelBlocks = null
)
{
    public bool Matches(TripOption option)
    {
        if (
            !HotelBlock.Matches(HotelBlocks, option)
            || Pinned is null
            || Excluded is null
            || WalkDates is null
            || Pinned.Count + Excluded.Count > WalkRebuild.MaximumPlaces
            || WalkDates.Count > WalkRebuild.MaximumDays
            || WalkDates.Distinct().Count() != WalkDates.Count
        )
            return false;
        if (option.Evening is { } evening)
        {
            var date = option.Days[0].Date;
            var second = HotelBlocks?.SingleOrDefault(b => b.WalkAfter);
            if (
                second is null
                || second.Date != date
                || !WalkDates.Contains(date)
                || second.Appointment.EndMinute + EveningWalk.RestMinutes != evening.LeaveMinute
                || !HotelBlocks!.Any(b =>
                    b.Date == date
                    && b.Appointment.EndMinute + evening.BufferMinutes
                        <= second.Appointment.StartMinute
                )
            )
                return false;
        }
        var ids = new HashSet<string>(StringComparer.Ordinal);
        var visits = option.Days.SelectMany(d => d.Stops).ToArray();
        return Pinned
                .Concat(Excluded)
                .All(p =>
                    p is not null
                    && p.Id is { Length: > 0 and <= 64 }
                    && TripText.IsValid(p.Title, 200)
                    && ids.Add(p.Id)
                )
            && Pinned.All(p => visits.Any(v => v.Id == p.Id && v.Title == p.Title))
            && Excluded.All(p => !visits.Any(v => v.Id == p.Id))
            && WalkDates.All(date => option.Days.Any(d => d.Date == date && d.Stops.Count > 0));
    }

    public override string ToString() => nameof(WalkDecisions);
}

/// <summary>Trip-wide place decisions. A required date promises a walk, not a particular order.</summary>
public sealed record WalkRebuild(
    string FlightId,
    string HotelId,
    IReadOnlyList<string> Pinned,
    IReadOnlyList<string> Excluded,
    IReadOnlyList<DateOnly> WalkDates,
    HotelAppointment? HotelEvent = null,
    RebuildSource? Source = null
)
{
    public const int MaximumPlaces = 24;
    public const int MaximumDays = 3;

    internal IReadOnlyList<HotelBlock> HotelBlocks { get; private init; } = [];

    internal MeetingSearch? Search { get; private init; }
    internal HotelWalkPlan? HotelWalk { get; private init; }

    public ErrorOr<WalkRebuild> BindCalendar(
        TripPlan plan,
        TripOption? prior = null,
        WalkDecisions? decisions = null
    )
    {
        if (Source is null)
            return TripErrors.InvalidInput;
        var entries = Source.Resolve(plan);
        if (entries.IsError)
            return entries.Errors;
        var bound = this with { HotelBlocks = entries.Value };
        if (Source.HotelWalk is { } hotelWalk)
        {
            var firstMark = entries.Value.Single(b => b.WalkAfter);
            var secondMark = entries.Value.Single(b => b.BlockId == hotelWalk.SecondBlockId);
            if (
                prior is null
                || plan.Brief.StartDate != FictionalOptionCatalogue.WeekendStart
                || plan.Brief.EndDate != FictionalOptionCatalogue.WeekendEnd
                || firstMark.Date != plan.Brief.StartDate
                || secondMark.Date != firstMark.Date
                || firstMark.Appointment.EndMinute > secondMark.Appointment.StartMinute
                || prior.Days[0].Stops.Count == 0
                || Source.Evening is not null && !EveningWalk.ReviewedRoute(prior)
                || !MeetingSearch.Preserves(plan, prior, decisions, bound)
            )
                return TripErrors.CalendarConflict;
            var move = Source.AfterCheckout is not null;
            if (move && WalkDates.Contains(firstMark.Date))
                return TripErrors.CalendarConflict;
            var target = move ? plan.Brief.EndDate : firstMark.Date;
            return bound with
            {
                HotelWalk = new HotelWalkPlan(plan, prior, hotelWalk, firstMark, secondMark, move),
                HotelBlocks = entries
                    .Value.Select(b => b with { WalkAfter = b.BlockId == Source.PlannedWalkAfter })
                    .ToArray(),
                WalkDates = WalkDates.Contains(target)
                    ? WalkDates
                    : WalkDates.Append(target).ToArray(),
            };
        }
        if (Source.Flexibility is not { } flex)
            return bound;
        if (prior is null || !MeetingSearch.Preserves(plan, prior, decisions, bound))
            return TripErrors.CalendarConflict;
        var adjusted = flex.AdjustFirst(entries.Value);
        if (adjusted.IsError)
            return adjusted.Errors;
        var first = flex.FirstStartMinute is null ? null : adjusted.Value.Single(b => b.WalkAfter);
        if (
            first is not null
            && (
                !first.Appointment.Fits(prior.Hotel)
                || plan.Days.Single(d => d.Date == first.Date)
                    .Blocks.Any(b =>
                        b.BlockId != first.BlockId
                        && b.StartTime is not null
                        && b.EndTime is not null
                        && HotelAppointment.Minute(b.StartTime) < first.Appointment.EndMinute
                        && HotelAppointment.Minute(b.EndTime) > first.Appointment.StartMinute
                    )
            )
        )
            return TripErrors.CalendarConflict;
        return bound with
        {
            HotelBlocks = adjusted.Value,
            Search = new MeetingSearch(
                plan,
                prior,
                entries.Value.Single(b => b.BlockId == flex.BlockId),
                Source,
                decisions!,
                first
            ),
        };
    }

    internal WalkRebuild AtDelay(int delay) =>
        this with
        {
            HotelBlocks = Source!.Flexibility!.Shift(HotelBlocks, delay).Value,
        };

    internal IEnumerable<HotelAppointment> Appointments =>
        HotelBlocks
            .Select(block => block.Appointment)
            .Concat(HotelEvent is null ? [] : [HotelEvent]);

    internal IEnumerable<HotelAppointment> WalkBoundaries =>
        HotelWalk is not null
            ? HotelWalk.Busy.Concat(Appointments.Where(a => a.Date != HotelWalk.Date))
        : Search is null ? Appointments
        : Appointments.Concat(Search.Unmarked);

    public override string ToString() => nameof(WalkRebuild);

    internal bool ValidFor(
        TripBrief brief,
        ValidatedItineraryFacts facts,
        OptionCatalogue catalogue
    )
    {
        if (
            Pinned is null
            || Excluded is null
            || WalkDates is null
            || Pinned.Count + Excluded.Count > MaximumPlaces
            || (Pinned.Count + Excluded.Count == 0 && HotelEvent is null && Source is null)
            || (Source?.Flexibility is not null && Search is null)
            || (Source?.HotelWalk is not null && HotelWalk is null)
            || (
                Source?.Evening is not null
                && facts.DatasetHash != SaintPetersburgOutdoorV1.PayloadHash
            )
            || !HotelBlock.MatchesSource(HotelBlocks, Source)
            || (Source is not null && (!Source.IsValid() || catalogue.Version != "C"))
            || (
                HotelEvent is { } appointment
                && (
                    !appointment.IsValid()
                    || appointment.Date < brief.StartDate
                    || appointment.Date > brief.EndDate
                )
            )
            || WalkDates.Count > MaximumDays
            || WalkDates.Distinct().Count() != WalkDates.Count
            || WalkDates.Any(d => d < brief.StartDate || d > brief.EndDate)
            || !catalogue.Flights.Any(f => f.Id == FlightId)
            || !catalogue.Hotels.Any(h => h.Id == HotelId)
        )
            return false;
        var known = facts.Pois.Select(p => p.Id).ToHashSet(StringComparer.Ordinal);
        // Removing the ID also rejects repeats and contradictions across the lists.
        return Pinned.Concat(Excluded).All(known.Remove);
    }

    internal bool Matches(TripOption option)
    {
        var stops = option
            .Days.SelectMany(d => d.Stops)
            .Select(s => s.Id)
            .ToHashSet(StringComparer.Ordinal);
        return option.Flight.Id == FlightId
            && option.Hotel.Id == HotelId
            && option.HotelEvent == HotelEvent
            && (
                HotelWalk?.Matches(option)
                ?? (
                    option.Morning is null && option.AfterCheckout is null && option.Evening is null
                )
            )
            && HotelBlock.Matches(HotelBlocks.Count == 0 ? null : HotelBlocks, option)
            && Pinned.All(stops.Contains)
            && !Excluded.Any(stops.Contains)
            && WalkDates.All(date => option.Days.Any(d => d.Date == date && d.Stops.Count > 0));
    }
}
