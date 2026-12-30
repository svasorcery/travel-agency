using ErrorOr;
using Travel.Modules.Trips.Core.Itineraries;

namespace Travel.Modules.Trips.Core.Options;

public static class OptionPlanner
{
    internal static Error Unavailable =>
        Error.Failure("Trips.OptionUnavailable", "Trip option data is unavailable.");

    // An out-of-scope brief describes the configured demo; it requires no live evidence.
    public static TripOptionPreview? Unsupported(
        TripBrief brief,
        DateTimeOffset asOfUtc,
        string catalogueVersion
    )
    {
        var today = DateOnly.FromDateTime(
            TimeZoneInfo.ConvertTime(asOfUtc, OptionSchedule.Zone).DateTime
        );
        var nights = brief.EndDate.DayNumber - brief.StartDate.DayNumber;
        List<string> unsupported = [];
        if (brief.OriginId != "moscow" || brief.DestinationId != "saint-petersburg")
            unsupported.Add("directionUnsupported");
        if (nights is not (1 or 2))
            unsupported.Add("dateRangeUnsupported");
        if (brief.Adults is not (1 or 2))
            unsupported.Add("groupUnsupported");
        if (brief.StartDate < today || brief.EndDate.DayNumber > today.DayNumber + 30)
            unsupported.Add("horizonUnsupported");
        return unsupported.Count == 0
            ? null
            : TripOptionPreview.ForDeclaredScope(catalogueVersion, asOfUtc, unsupported);
    }

    public static ErrorOr<TripOptionPreview> Preview(
        TripBrief brief,
        ValidatedItineraryFacts facts,
        DateTimeOffset asOfUtc,
        OptionCatalogue catalogue,
        CancellationToken cancellationToken = default
    ) =>
        Rank(brief, facts, asOfUtc, catalogue, false, cancellationToken)
            .Then(result => result.First);

    public static ErrorOr<RankedTripOptions> Rank(
        TripBrief brief,
        ValidatedItineraryFacts facts,
        DateTimeOffset asOfUtc,
        OptionCatalogue catalogue,
        bool comparing,
        CancellationToken cancellationToken,
        WalkRebuild? rebuild = null
    )
    {
        cancellationToken.ThrowIfCancellationRequested();
        if (brief.OriginId is null)
            return TripErrors.InvalidInput;
        if (Unsupported(brief, asOfUtc, catalogue.Version) is { } outside)
            return new RankedTripOptions(outside);
        var december = catalogue.Version == DecemberTestingCatalogue.Version;
        if (
            !Available(facts, asOfUtc)
            || december
                && (
                    !OptionHotelWalks.MatchesDecemberPackage(facts)
                    || catalogue.Hotels.Any(h => h.Id != DecemberTestingCatalogue.HotelId)
                )
            || catalogue.Flights.Count > 4
            || catalogue.Hotels.Count > 4
            || catalogue.Flights.DistinctBy(f => f.Id).Count() != catalogue.Flights.Count
            || catalogue.Hotels.DistinctBy(h => h.Id).Count() != catalogue.Hotels.Count
        )
            return Unavailable;
        if (rebuild is not null && (!comparing || !rebuild.ValidFor(brief, facts, catalogue)))
            return TripErrors.InvalidInput;
        if (rebuild?.Search is { } search)
            return search.Find(
                rebuild,
                walk =>
                    Calculate(brief, facts, asOfUtc, catalogue, comparing, cancellationToken, walk),
                Response(facts, asOfUtc, catalogue, "noMatch", ["calendarConflict"]),
                cancellationToken
            );
        return Calculate(brief, facts, asOfUtc, catalogue, comparing, cancellationToken, rebuild);
    }

    private static ErrorOr<RankedTripOptions> Calculate(
        TripBrief brief,
        ValidatedItineraryFacts facts,
        DateTimeOffset asOfUtc,
        OptionCatalogue catalogue,
        bool comparing,
        CancellationToken cancellationToken,
        WalkRebuild? rebuild
    )
    {
        var december = catalogue.Version == DecemberTestingCatalogue.Version;
        if (rebuild?.HotelWalk?.Conflict is { } problem)
            return new RankedTripOptions(Response(facts, asOfUtc, catalogue, "noMatch", [problem]));
        if (rebuild is not null && HotelBlock.Overlap(rebuild.Appointments))
            return new RankedTripOptions(
                Response(facts, asOfUtc, catalogue, "noMatch", ["calendarConflict"])
            );
        var flights = catalogue
            .Flights.Where(f =>
                (rebuild is null || f.Id == rebuild.FlightId) && OptionSchedule.Matches(f, brief)
            )
            .ToArray();
        var hotels = catalogue
            .Hotels.Where(h =>
                (rebuild is null || h.Id == rebuild.HotelId) && OptionSchedule.Matches(h, brief)
            )
            .ToArray();
        var reasons = new List<string>();
        if (flights.Length == 0)
            reasons.Add("flightUnavailable");
        if (hotels.Length == 0)
            reasons.Add("hotelUnavailable");
        if (reasons.Count > 0)
            return new RankedTripOptions(Response(facts, asOfUtc, catalogue, "noMatch", reasons));

        var walks = new OptionWalks(brief, facts, asOfUtc, december);
        var poiById = facts.Pois.ToDictionary(poi => poi.Id);
        var candidates = new List<Candidate>();
        bool fitsTime = false,
            exceedsBudget = false,
            missingWalks = false;
        foreach (var flight in flights)
        foreach (var hotel in hotels)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var stay = OptionSchedule.Stay(flight, hotel, brief);
            if (stay is null || rebuild?.Appointments.Any(a => !a.Fits(stay)) == true)
                continue;
            fitsTime = true;
            var price = OptionPricing.Calculate(brief, flight, hotel);
            if (brief.TotalBudget is { } budget && price.Subtotal > budget.MinorUnits)
            {
                exceedsBudget = true;
                continue;
            }
            var windows = OptionSchedule.Windows(stay);
            if (rebuild?.HotelWalk is { } hotelWalk)
                windows =
                    hotelWalk.DayIndex == 0
                        ? windows with
                        {
                            First = hotelWalk.Window,
                        }
                        : windows with
                        {
                            Last = hotelWalk.Window,
                        };
            var days = rebuild is null
                ? walks.Generate(windows, cancellationToken)
                : walks.Rebuild(windows, rebuild, cancellationToken);
            if (days is null)
            {
                missingWalks = true;
                continue;
            }
            var stops = days.SelectMany(d => d.Stops).ToArray();
            if (stops.Length == 0)
            {
                missingWalks = true;
                continue;
            }
            var covered = brief
                .Interests.Intersect(stops.SelectMany(s => poiById[s.Id].Tags))
                .Order(StringComparer.Ordinal)
                .ToArray();
            var hotelWalks = OptionHotelWalks.Maximums(days, december);
            var option = new TripOption(
                new(flight.Id, flight.Adults, flight.Outbound, flight.Inbound!),
                stay,
                days,
                price.Price,
                covered,
                brief.Interests.Except(covered).Order(StringComparer.Ordinal).ToArray(),
                "",
                OptionSchedule.ArrivalTransfer,
                OptionSchedule.DepartureTransfer,
                hotelWalks.ToFirst,
                hotelWalks.FromLast,
                rebuild?.HotelEvent
            );
            if (rebuild?.HotelWalk is { } schedule)
                option = schedule.Schedule(option);
            candidates.Add(
                new(
                    flight,
                    hotel,
                    option,
                    stops.Length,
                    price.Price.FlightAndStayComplete ? price.Subtotal : 0
                )
            );
        }
        if (candidates.Count == 0)
        {
            if (!fitsTime)
                reasons.Add("timeIncompatible");
            if (exceedsBudget)
                reasons.Add("budgetExceeded");
            if (missingWalks)
                reasons.Add("noWalks");
            return new RankedTripOptions(Response(facts, asOfUtc, catalogue, "noMatch", reasons));
        }
        var ranked = candidates
            .OrderByDescending(c => c.Option.CoveredInterests.Count)
            .ThenByDescending(c => c.StopCount)
            .ThenByDescending(c => c.Option.Price.FlightAndStayComplete)
            .ThenBy(c => c.ComparableTotal)
            .ThenBy(c => c.Flight.Id, StringComparer.Ordinal)
            .ThenBy(c => c.Hotel.Id, StringComparer.Ordinal)
            .ToArray();
        var winner = ranked[0];
        var next = comparing
            ? ranked.Skip(1).FirstOrDefault(c => !VisiblyEqual(winner.Option, c.Option))
            : ranked.ElementAtOrDefault(1);
        var why = comparing && next is null ? "singleDisplayedMatch" : Explain(winner, next);
        var chosen = Checked(winner, why);
        if (chosen is null)
            return Unavailable;
        if (rebuild is not null)
        {
            SavedPlace Place(string id) => new(id, poiById[id].Title);
            return new RankedTripOptions(chosen)
            {
                Decisions = new WalkDecisions(
                    rebuild.Pinned.Select(Place).ToArray(),
                    rebuild.Excluded.Select(Place).ToArray(),
                    rebuild.WalkDates.ToArray(),
                    rebuild.HotelBlocks.Count > 0 ? rebuild.HotelBlocks : null
                ),
            };
        }
        if (!comparing || next is null)
            return new RankedTripOptions(chosen);
        var alternative = Checked(next, "alternativeMatch");
        return alternative is null ? Unavailable : new RankedTripOptions(chosen, alternative);

        TripOptionPreview? Checked(Candidate candidate, string reason)
        {
            var option = candidate.Option with { SelectionReason = reason };
            return OptionValidator.IsValid(
                brief,
                facts,
                asOfUtc,
                candidate.Flight,
                candidate.Hotel,
                option,
                cancellationToken,
                rebuild
            )
                ? Response(facts, asOfUtc, catalogue, "option", [], option)
                : null;
        }
    }

    private static TripOptionPreview Response(
        ValidatedItineraryFacts facts,
        DateTimeOffset asOfUtc,
        OptionCatalogue catalogue,
        string outcome,
        IReadOnlyList<string> details,
        TripOption? option = null
    ) =>
        new(
            outcome,
            details,
            catalogue.Version,
            TripOptionPreview.Policy,
            asOfUtc,
            facts.DatasetId,
            facts.Version,
            facts.DatasetHash,
            TripOptionPreview.Credits,
            catalogue.Version == DecemberTestingCatalogue.Version
                ? DecemberTestingCatalogue.DataUrl
                : SaintPetersburgOutdoorV1.DataUrl,
            option
        );

    internal static bool Available(ValidatedItineraryFacts facts, DateTimeOffset asOf) =>
        asOf.Offset == TimeSpan.Zero
        && asOf >= facts.BuildAsOfUtc
        && asOf < facts.ReleaseValidUntil
        && asOf < facts.ModelSource.ValidUntil
        && facts.Destination.DestinationId == "saint-petersburg"
        && facts.Destination.TimeZone == "Europe/Moscow";

    private static bool VisiblyEqual(TripOption a, TripOption b)
    {
        // The brief, facts and walking algorithm are shared. Identical stay times give identical
        // walking windows and the same cached day programme for this comparison.
        return a.Flight.Outbound == b.Flight.Outbound
            && a.Flight.Inbound == b.Flight.Inbound
            && a.Hotel.Name == b.Hotel.Name
            && a.Hotel.CheckInAt == b.Hotel.CheckInAt
            && a.Hotel.CheckOutAt == b.Hotel.CheckOutAt
            && Prices(a.Price).SequenceEqual(Prices(b.Price));

        static IEnumerable<OptionPriceLine> Prices(OptionPrice price) =>
            price
                .Components.OrderBy(l => l.Component, StringComparer.Ordinal)
                .ThenBy(l => l.Kind, StringComparer.Ordinal)
                .ThenBy(l => l.Currency, StringComparer.Ordinal)
                .ThenBy(l => l.Amount, StringComparer.Ordinal);
    }

    private static string Explain(Candidate best, Candidate? other) =>
        other is null ? "onlyCompatibleOption"
        : best.Option.CoveredInterests.Count != other.Option.CoveredInterests.Count
            ? "moreInterests"
        : best.StopCount != other.StopCount ? "moreStops"
        : best.Option.Price.FlightAndStayComplete != other.Option.Price.FlightAndStayComplete
            ? "completeFlightAndStay"
        : best.ComparableTotal != other.ComparableTotal ? "lowerComparablePrice"
        : "equalByStableIds";

    private sealed record Candidate(
        FlightOffer Flight,
        StayOffer Hotel,
        TripOption Option,
        int StopCount,
        long ComparableTotal
    );
}
