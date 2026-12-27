using System.Text.Json.Serialization;
using ErrorOr;
using Travel.Modules.Trips.Core.Itineraries;

namespace Travel.Modules.Trips.Core.Options;

public sealed record RebuildSource(
    Guid TripId,
    string Revision,
    Guid? EventBlockId = null,
    IReadOnlyList<Guid>? HotelBlockIds = null,
    Guid? WalkAfterBlockId = null
)
{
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

    public ErrorOr<WalkRebuild> BindCalendar(TripPlan plan)
    {
        if (Source is null)
            return TripErrors.InvalidInput;
        return Source.Resolve(plan).Then(blocks => this with { HotelBlocks = blocks });
    }

    internal IEnumerable<HotelAppointment> Appointments =>
        HotelBlocks
            .Select(block => block.Appointment)
            .Concat(HotelEvent is null ? [] : [HotelEvent]);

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
            && HotelBlock.Matches(HotelBlocks.Count == 0 ? null : HotelBlocks, option)
            && Pinned.All(stops.Contains)
            && !Excluded.Any(stops.Contains)
            && WalkDates.All(date => option.Days.Any(d => d.Date == date && d.Stops.Count > 0));
    }
}
