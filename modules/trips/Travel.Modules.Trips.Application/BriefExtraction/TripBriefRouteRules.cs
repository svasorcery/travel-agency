using System.Text.RegularExpressions;
using Travel.IntegrationContracts.AI.TripsBriefExtraction;

namespace Travel.Modules.Trips.Application.BriefExtraction;

internal static class TripBriefRouteRules
{
    private sealed record Place(string Id, TripsBriefSpan Span, bool Negative)
    {
        public override string ToString() => nameof(Place);
    }

    private static readonly Regex Role = TripBriefLexicon.Regex(
        @"(?<![\p{L}\p{M}\p{N}_-])(?<role>из|во|в)\s+(?<place>[\p{L}\p{M}-]+)"
    );
    private static readonly Regex NonPlace = TripBriefLexicon.Regex(
        @"^(?:(?:спокойном|умеренном|активном|неторопливом|сбалансированном)\s+(?:темпе|ритме)|понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье|выходные|день|году|рублях|центре|"
            + TripBriefLexicon.MonthAfterPreposition
            + @")(?![\p{L}\p{M}-])"
    );
    private static readonly Regex Alternative = TripBriefLexicon.Regex(
        @"^\s+(?:и|или|либо)\s+(?!(?:не|из|во|в|на|с|со|по|к|без|для)\s)(?<place>[\p{L}\p{M}-]+)"
    );
    private static readonly Regex PrecedingAlternative = TripBriefLexicon.Regex(
        @"(?<![\p{L}\p{M}\p{N}_-])(?<place>[\p{L}\p{M}-]+)\s+(?:или|либо|и)\s+$"
    );
    private static readonly Regex OtherWish = TripBriefLexicon.Regex(
        @"^(?:обратно|назад|туда|нас|хочу|хотим|хочется|будем|планируем|можно|пойдём|пойдем|пойти|(?:по)?гуляем|[\p{L}]+ть(?:ся)?|"
            + TripBriefLexicon.NumberPattern
            + @")$"
    );
    private static readonly Regex ExplicitCorrection = TripBriefLexicon.Regex(
        @"^\s*,?\s*а\s+(?:(?:из|во|в)\s+)?$"
    );
    private static readonly Regex NegativeRole = TripBriefLexicon.Regex(
        @"(?<![\p{L}\p{M}])не(?:\s+(?:хочу|хотим|еду|едем|поеду|поедем))?\s*$"
    );

    internal static (TripsBriefField Origin, TripsBriefField Destination) Analyze(
        string text,
        List<TripsBriefIssue> issues,
        CancellationToken cancellationToken
    )
    {
        var aliases = TripBriefLexicon
            .FindAliases(text, TripBriefLexicon.Cities)
            .ToDictionary(match => match.Span.Start, match => match);
        var origins = new List<Place>();
        var destinations = new List<Place>();
        var classified = new HashSet<int>();
        foreach (Match clause in Role.Matches(text))
        {
            cancellationToken.ThrowIfCancellationRequested();
            var token = clause.Groups["place"];
            var origin = clause
                .Groups["role"]
                .Value.Equals("из", StringComparison.OrdinalIgnoreCase);
            if (!origin && NonPlace.IsMatch(text[token.Index..]))
                continue;
            var places = origin ? origins : destinations;
            AddPlaceList(
                places,
                new(token.Index, token.Index + token.Length),
                NegativeRole.IsMatch(text[..clause.Index])
            );
        }
        // A named destination can stand alone ("Питер, архитектура"). Looking at
        // all occurrences also catches a second named city after a conjunction.
        foreach (var (_, span) in aliases.Values)
            if (!classified.Contains(span.Start))
            {
                var previous = PrecedingAlternative.Match(text[..span.Start]).Groups["place"];
                if (
                    previous.Success
                    && !classified.Contains(previous.Index)
                    && !IsOtherWish(previous.Value)
                )
                    AddPlaceList(
                        destinations,
                        new(previous.Index, previous.Index + previous.Length),
                        TripBriefLexicon.IsNegative(text, previous.Index)
                    );
                AddPlaceList(destinations, span, TripBriefLexicon.IsNegative(text, span.Start));
            }

        return (
            Resolve(
                text,
                origins,
                "originId",
                "moscow",
                "unsupportedOrigin",
                "originConflict",
                issues
            ),
            Resolve(
                text,
                destinations,
                "destinationId",
                "saint-petersburg",
                "unsupportedDestination",
                "destinationConflict",
                issues
            )
        );

        void AddPlaceList(List<Place> places, TripsBriefSpan span, bool negative)
        {
            while (classified.Add(span.Start))
            {
                cancellationToken.ThrowIfCancellationRequested();
                string id = aliases.TryGetValue(span.Start, out var alias)
                    ? alias.Value
                    : TripBriefLexicon.NormalizeAlias(text[span.Start..span.End]);
                places.Add(new(id, span, negative));
                var alternative = Alternative.Match(text[span.End..]);
                if (!alternative.Success)
                    break;
                var next = alternative.Groups["place"];
                var at = span.End + next.Index;
                if (!aliases.ContainsKey(at) && IsOtherWish(next.Value))
                    break;
                span = new(at, at + next.Length);
            }
        }
    }

    private static bool IsOtherWish(string word) =>
        OtherWish.IsMatch(word)
        || TripBriefLexicon.FindAliases(word, TripBriefLexicon.Interests).Any()
        || TripBriefLexicon.FindAliases(word, TripBriefLexicon.Paces).Any();

    private static TripsBriefField Resolve(
        string text,
        List<Place> places,
        string slot,
        string supportedCity,
        string outsideCode,
        string conflictCode,
        List<TripsBriefIssue> issues
    )
    {
        if (places.Count == 0)
            return BriefFields.Missing();
        places.Sort((left, right) => left.Span.Start.CompareTo(right.Span.Start));
        for (var i = places.Count - 2; i >= 0; --i)
        {
            var rejected = places[i];
            var replacement = places[i + 1];
            if (
                rejected.Negative
                && !replacement.Negative
                && ExplicitCorrection.IsMatch(text[rejected.Span.End..replacement.Span.Start])
            )
                places.RemoveAt(i);
        }
        var evidence = places.Select(place => place.Span).ToArray();
        if (places.All(place => place.Id == supportedCity && !place.Negative))
            return BriefFields.Extract(supportedCity, evidence);
        var conflict = places.Select(place => (place.Id, place.Negative)).Distinct().Count() > 1;
        issues.Add(BriefFields.Issue(conflict ? conflictCode : outsideCode, [slot], evidence));
        return BriefFields.State(conflict ? "ambiguous" : "unsupported", evidence);
    }
}
