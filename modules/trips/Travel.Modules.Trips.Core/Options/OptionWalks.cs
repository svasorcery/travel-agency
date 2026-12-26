using Travel.Modules.Trips.Core.Itineraries;

namespace Travel.Modules.Trips.Core.Options;

internal sealed class OptionWalks(
    TripBrief brief,
    ValidatedItineraryFacts facts,
    DateTimeOffset asOf,
    bool december = false
)
{
    private readonly Dictionary<string, ItineraryEvidence> evidence = facts.Evidence.ToDictionary(
        e => e.Id
    );
    private readonly Dictionary<string, ItineraryPoi> pois = facts.Pois.ToDictionary(p => p.Id);
    private readonly ILookup<string, ItineraryWalkEdge> outgoing = facts
        .Edges.OrderBy(e => e.ToPoiId, StringComparer.Ordinal)
        .ToLookup(e => e.FromPoiId);
    private readonly Dictionary<WalkWindows, OptionDay[]> cache = [];

    public OptionDay[] Generate(WalkWindows windows, CancellationToken token)
    {
        if (cache.TryGetValue(windows, out var found))
            return found;
        var count = brief.EndDate.DayNumber - brief.StartDate.DayNumber + 1;
        var days = new OptionDay[count];
        var used = new HashSet<string>(StringComparer.Ordinal);
        var covered = new HashSet<string>(StringComparer.Ordinal);
        int[] order = count == 3 ? [1, 0, 2] : [0, 1];
        foreach (var index in order)
        {
            var date = brief.StartDate.AddDays(index);
            var window = windows.For(index, count);
            var day = SelectDay(date, window, used, covered, token);
            foreach (var stop in day.Stops)
            {
                used.Add(stop.Id);
                covered.UnionWith(pois[stop.Id].Tags);
            }
            days[index] = day;
        }
        cache.Add(windows, days);
        return days;
    }

    // Keep every feasible path for each date. Committing to the best single day
    // can consume a place needed to complete another day's only feasible path.
    public OptionDay[]? Rebuild(WalkWindows windows, WalkRebuild request, CancellationToken token)
    {
        var count = brief.EndDate.DayNumber - brief.StartDate.DayNumber + 1;
        var result = new OptionDay[count];
        var choices = new List<OptionDay>[count];
        var excluded = request.Excluded.ToHashSet(StringComparer.Ordinal);
        var required = request.Pinned.ToHashSet(StringComparer.Ordinal);
        var remainingCapacity = new int[count + 1];
        var used = new HashSet<string>(StringComparer.Ordinal);
        for (var index = count - 1; index >= 0; index--)
        {
            var date = brief.StartDate.AddDays(index);
            var window = windows.For(index, count);
            var routes = new List<OptionDay>();
            // Split time at the hotel, before deducting approach and return journeys.
            if (request.HotelEvent is { } appointment && appointment.Date == date)
            {
                var before = new StopWindow(
                    window.Start,
                    Math.Min(window.End, appointment.StartMinute)
                );
                var after = new StopWindow(
                    Math.Max(window.Start, appointment.EndMinute),
                    window.End
                );
                if (!before.IsEmpty)
                    SelectDay(date, before, excluded, [], token, routes);
                if (!after.IsEmpty)
                    SelectDay(date, after, excluded, [], token, routes);
                // Even an unused day must never advertise a window across the event.
                window = before.End - before.Start >= after.End - after.Start ? before : after;
            }
            else
                SelectDay(date, window, excluded, [], token, routes);
            if (!request.WalkDates.Contains(date))
            {
                var transfer = OptionHotelWalks.MinimumMinutes(december);
                var free = new StopWindow(window.Start + transfer, window.End - transfer);
                routes.Add(
                    new OptionDay(
                        date,
                        free.StartText,
                        free.EndText,
                        [],
                        0,
                        free.IsEmpty ? "noWalkingWindow" : "noEligibleStops"
                    )
                );
            }
            if (routes.Count == 0)
                return null;
            choices[index] = routes;
            remainingCapacity[index] =
                remainingCapacity[index + 1] + routes.Max(day => day.Stops.Count);
        }
        return Fit(0, required.Count, []) ? result : null;

        bool Fit(int index, int missing, HashSet<string> covered)
        {
            token.ThrowIfCancellationRequested();
            if (missing > remainingCapacity[index])
                return false;
            if (index == count)
                return used.Count > 0 && missing == 0;

            // Prefer a complete day, new interests and more stops, then less walking.
            // Source traversal is stable for ties. Never drop a pin to improve a score.
            var candidates = choices[index]
                .Where(day =>
                {
                    token.ThrowIfCancellationRequested();
                    return !day.Stops.Any(s => used.Contains(s.Id))
                        && missing - day.Stops.Count(s => required.Contains(s.Id))
                            <= remainingCapacity[index + 1];
                })
                .OrderByDescending(day => day.Stops.Count > 0)
                .ThenByDescending(day =>
                    brief.Interests.Count(i =>
                        !covered.Contains(i) && day.Stops.Any(s => pois[s.Id].Tags.Contains(i))
                    )
                )
                .ThenByDescending(day => day.Stops.Count)
                .ThenBy(day => day.Stops.Sum(s => s.WalkFromPreviousMinutes));
            foreach (var day in candidates)
            {
                var next = new HashSet<string>(covered, StringComparer.Ordinal);
                var added = 0;
                foreach (var stop in day.Stops)
                {
                    if (required.Contains(stop.Id))
                        added++;
                    used.Add(stop.Id);
                    next.UnionWith(pois[stop.Id].Tags);
                }
                result[index] = day;
                if (Fit(index + 1, missing - added, next))
                    return true;
                foreach (var stop in day.Stops)
                    used.Remove(stop.Id);
            }
            return false;
        }
    }

    private OptionDay SelectDay(
        DateOnly date,
        StopWindow window,
        HashSet<string> used,
        HashSet<string> covered,
        CancellationToken token,
        List<OptionDay>? routes = null
    )
    {
        var minimum = OptionHotelWalks.MinimumMinutes(december);
        var bestWindow = new StopWindow(window.Start + minimum, window.End - minimum);
        if (bestWindow.IsEmpty)
            return new(date, null, null, [], 0, "noWalkingWindow");
        var limits = OptionSchedule.Pace(brief.Pace);
        // Resolve evidence for this trip date once; all path expansions reuse these lookups.
        bool Known(string id) =>
            evidence[id].IsKnownAt(asOf) && evidence[id].IsKnownOn(date, facts.Destination);
        var eligible = pois
            .Values.Where(poi => !used.Contains(poi.Id) && Known(poi.IdentityEvidenceId))
            .ToDictionary(
                poi => poi.Id,
                poi =>
                    poi.Access.EvidenceId is { } id && evidence[id].IsKnownAt(asOf)
                        ? poi.Access.GetIntervalsOn(date, evidence[id], facts.Destination)
                        : null
            );
        var eligibleEdges = facts
            .Edges.Where(edge => Known(edge.EvidenceId))
            .Select(edge => edge.Id)
            .ToHashSet();
        var path = new List<OptionStop>(limits.Stops);
        OptionStop[] best = [];
        int bestCoverage = -1,
            bestWalk = 0,
            bestDuration = 0;
        foreach (var first in eligible.Keys.Order(StringComparer.Ordinal))
            if (OptionHotelWalks.Minutes(first, december) is { } approach)
                Visit(first, null, window.Start + approach, window.Start + approach, 0);
        return new(
            date,
            bestWindow.StartText,
            bestWindow.EndText,
            best,
            bestDuration,
            best.Length == 0 ? "noEligibleStops" : null
        );

        void Visit(
            string id,
            ItineraryWalkEdge? incoming,
            int earliest,
            int programmeStart,
            int walking
        )
        {
            token.ThrowIfCancellationRequested();
            if (!eligible.TryGetValue(id, out var intervals) || path.Any(s => s.Id == id))
                return;
            var poi = pois[id];
            var start = earliest;
            if (intervals is not null)
            {
                var open = intervals.FirstOrDefault(i =>
                    Math.Max(i.StartMinute, earliest) + poi.DwellMinutes <= i.EndMinute
                );
                if (open is null)
                    return;
                start = Math.Max(start, open.StartMinute);
            }
            var end = start + poi.DwellMinutes;
            var duration = end - programmeStart;
            if (end > window.End || duration > limits.Duration || walking > limits.Walk)
                return;
            path.Add(
                new(
                    id,
                    poi.Title,
                    StopWindow.Clock(start),
                    StopWindow.Clock(end),
                    poi.DwellMinutes,
                    incoming?.Id,
                    incoming?.MaximumMinutes ?? 0,
                    intervals is not null
                )
            );
            var coverage = brief.Interests.Count(i =>
                covered.Contains(i) || path.Any(s => pois[s.Id].Tags.Contains(i))
            );
            // DFS visits stable POI-ID sequences in lexical order; retain the first exact tie.
            if (OptionHotelWalks.Minutes(id, december) is { } back && end + back <= window.End)
            {
                var available = new StopWindow(programmeStart, window.End - back);
                routes?.Add(
                    new OptionDay(
                        date,
                        available.StartText,
                        available.EndText,
                        path.ToArray(),
                        duration,
                        null
                    )
                );
                if (
                    coverage > bestCoverage
                    || coverage == bestCoverage
                        && (
                            path.Count > best.Length
                            || path.Count == best.Length && walking < bestWalk
                        )
                )
                {
                    best = path.ToArray();
                    bestCoverage = coverage;
                    bestWalk = walking;
                    bestDuration = duration;
                    bestWindow = available;
                }
            }
            if (path.Count < limits.Stops)
                foreach (var edge in outgoing[id])
                    if (eligibleEdges.Contains(edge.Id))
                        Visit(
                            edge.ToPoiId,
                            edge,
                            end + edge.MaximumMinutes,
                            programmeStart,
                            walking + edge.MaximumMinutes
                        );
            path.RemoveAt(path.Count - 1);
        }
    }
}
