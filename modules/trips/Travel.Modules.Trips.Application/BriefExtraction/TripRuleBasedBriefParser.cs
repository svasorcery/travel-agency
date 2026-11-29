using Travel.IntegrationContracts.AI.TripsBriefExtraction;

namespace Travel.Modules.Trips.Application.BriefExtraction;

public sealed record TripRuleBasedBriefFields(
    TripsBriefField OriginId,
    TripsBriefField DestinationId,
    TripsBriefField StartDate,
    TripsBriefField EndDate,
    TripsBriefField Adults,
    TripsBriefField Interests,
    TripsBriefField Pace
);

public sealed record TripRuleBasedBriefCandidate(
    Guid RequestId,
    int RulesVersion,
    TripRuleBasedBriefFields Fields,
    TripsBriefIssue[] Issues
);

public static class TripRuleBasedBriefParser
{
    public const int RulesVersion = 1;

    public static TripRuleBasedBriefCandidate Parse(
        Guid requestId,
        string text,
        CancellationToken cancellationToken = default
    )
    {
        cancellationToken.ThrowIfCancellationRequested();
        var issues = new List<TripsBriefIssue>();
        var (origin, destination) = TripBriefRouteRules.Analyze(text, issues, cancellationToken);
        cancellationToken.ThrowIfCancellationRequested();
        var (adults, interests, pace) = TripBriefPreferenceRules.Analyze(
            text,
            issues,
            forLocalOption: true
        );
        adults = ReviewParty(adults, issues);
        var dates = TripBriefDateNormalizer.ExplicitPair(text, cancellationToken);
        issues.AddRange(dates.Issues);
        cancellationToken.ThrowIfCancellationRequested();
        return new(
            requestId,
            RulesVersion,
            new(origin, destination, dates.StartDate, dates.EndDate, adults, interests, pace),
            issues.ToArray()
        );
    }

    private static TripsBriefField ReviewParty(TripsBriefField adults, List<TripsBriefIssue> issues)
    {
        if (issues.FirstOrDefault(issue => issue.Code == "unsupportedChildren") is { } children)
            return BriefFields.State("unsupported", children.Evidence.Concat(adults.Evidence));
        if (adults.State == "extracted" && adults.Value!.Value.GetInt32() > 2)
        {
            issues.Add(BriefFields.Issue("unsupportedPartySize", ["adults"], adults.Evidence));
            return BriefFields.State("unsupported", adults.Evidence);
        }
        return adults with { Alternatives = adults.Alternatives.Take(4).ToArray() };
    }
}
