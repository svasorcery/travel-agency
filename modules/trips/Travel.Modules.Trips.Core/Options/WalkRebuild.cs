using Travel.Modules.Trips.Core.Itineraries;

namespace Travel.Modules.Trips.Core.Options;

/// <summary>Trip-wide place decisions. A required date promises a walk, not a particular order.</summary>
public sealed record WalkRebuild(
    string FlightId,
    string HotelId,
    IReadOnlyList<string> Pinned,
    IReadOnlyList<string> Excluded,
    IReadOnlyList<DateOnly> WalkDates,
    HotelAppointment? HotelEvent = null
)
{
    public const int MaximumPlaces = 24;
    public const int MaximumDays = 3;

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
            || (Pinned.Count + Excluded.Count == 0 && HotelEvent is null)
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
            && Pinned.All(stops.Contains)
            && !Excluded.Any(stops.Contains)
            && WalkDates.All(date => option.Days.Any(d => d.Date == date && d.Stops.Count > 0));
    }
}
