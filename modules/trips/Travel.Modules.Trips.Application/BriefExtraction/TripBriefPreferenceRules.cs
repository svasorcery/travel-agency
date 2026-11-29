using System.Text.Json;
using System.Text.RegularExpressions;
using Travel.IntegrationContracts.AI.TripsBriefExtraction;
using Travel.Modules.Trips.Core;

namespace Travel.Modules.Trips.Application.BriefExtraction;

internal static class TripBriefPreferenceRules
{
    private static readonly string InterestWord =
        "(?:" + string.Join('|', TripBriefLexicon.Interests.Select(i => i.Aliases)) + ")";
    private static readonly Regex NegatedInterestList = TripBriefLexicon.Regex(
        @"(?<![\p{L}\p{M}\p{N}_-])"
            + InterestWord
            + @"(?:\s*(?:,\s*(?:и\s+)?|\s+и\s+)"
            + InterestWord
            + @")*\s+(?:(?:мне|меня|нас|нам)\s+)?не\s+(?:интересует|интересуют|нравится|нравятся|нужны|нужна)(?!\p{L})"
    );
    private static readonly Regex ExcludesChildren = TripBriefLexicon.Regex(
        @"(?<!\p{L})(?:без|не\s+с)\s+(?:(?:маленьких|маленького|маленьким|маленькими)\s+)?$"
    );

    internal static (
        TripsBriefField Adults,
        TripsBriefField Interests,
        TripsBriefField Pace
    ) Analyze(string text, List<TripsBriefIssue> issues, bool forLocalOption = false)
    {
        var adults = BriefFields.Missing();
        var counts = TripBriefLexicon
            .Regex(
                @"(?<![\p{L}\p{N}])(?<n>"
                    + (forLocalOption ? @"ноль|нуль|[-−][0-9]+|" : "")
                    + TripBriefLexicon.NumberPattern
                    + @")\s+(?:взрослых|взрослый|взрослого)(?!\p{L})"
            )
            .Matches(text)
            .Cast<Match>()
            .Where(match => !TripBriefLexicon.IsNegative(text, match.Index))
            .ToArray();
        if (counts.Length > 0)
        {
            var evidence = counts.Select(Span).ToArray();
            var distinct = counts
                .Select(x => TripBriefLexicon.Number(x.Groups["n"].Value))
                .Distinct()
                .ToArray();
            if (distinct.Length > 1)
            {
                adults = BriefFields.State(
                    "ambiguous",
                    evidence,
                    distinct
                        .Where(n => !PartySize.Create(n).IsError)
                        .Select(value => JsonSerializer.SerializeToElement(value))
                );
                issues.Add(BriefFields.Issue("adultConflict", ["adults"], evidence));
            }
            else if (PartySize.Create(distinct[0]).IsError)
            {
                adults = BriefFields.State("invalid", evidence);
                issues.Add(BriefFields.Issue("adultBounds", ["adults"], evidence));
            }
            else
                adults = BriefFields.Extract(distinct[0], evidence);
        }
        else
        {
            var composition = TripBriefLexicon
                .Regex(
                    @"нас\s+(?:"
                        + TripBriefLexicon.NumberPattern
                        + @")|(?:"
                        + TripBriefLexicon.NumberPattern
                        + @")\s+человека|семья"
                )
                .Match(text);
            if (composition.Success)
            {
                adults = BriefFields.State("ambiguous", [Span(composition)]);
                issues.Add(BriefFields.Issue("partyComposition", ["adults"], adults.Evidence));
            }
        }
        var interests = BriefFields.Missing();
        var negated = forLocalOption
            ? NegatedInterestList.Matches(text).Cast<Match>().ToArray()
            : [];
        var interestMatches = TripBriefLexicon
            .FindAliases(text, TripBriefLexicon.Interests)
            .Where(x =>
                !TripBriefLexicon.IsNegative(text, x.Span.Start)
                && !negated.Any(group =>
                    x.Span.Start >= group.Index && x.Span.End <= group.Index + group.Length
                )
            )
            .ToArray();
        var none = TripBriefLexicon.Regex(@"(?<!\p{L})без\s+интересов(?!\p{L})").Match(text);
        if (interestMatches.Length > 0)
            interests = BriefFields.Extract(
                TripBriefLexicon
                    .InterestOrder.Where(id => interestMatches.Any(x => x.Value == id))
                    .ToArray(),
                forLocalOption
                    ? LocalInterestEvidence(interestMatches)
                    : interestMatches.Select(x => x.Span).ToArray()
            );
        else if (none.Success)
            interests = BriefFields.Extract(Array.Empty<string>(), Span(none));
        var paceMatches = TripBriefLexicon
            .FindAliases(text, TripBriefLexicon.Paces)
            .Where(x => !TripBriefLexicon.IsNegative(text, x.Span.Start))
            .ToArray();
        var paces = paceMatches.Select(x => x.Value).Distinct().ToArray();
        var pace =
            paces.Length == 0 ? BriefFields.Missing()
            : paces.Length == 1
                ? BriefFields.Extract(paces[0], paceMatches.Select(x => x.Span).ToArray())
            : BriefFields.State(
                "ambiguous",
                paceMatches.Select(x => x.Span),
                paces.Select(value => JsonSerializer.SerializeToElement(value))
            );
        if (paces.Length > 1)
            issues.Add(BriefFields.Issue("paceConflict", ["pace"], pace.Evidence));
        foreach (
            var (code, pattern) in new[]
            {
                (
                    "unsupportedMoney",
                    @"бюджет|рублей|рубля|рубль|долларов|евро|(?<!\p{L})(?:RUB|EUR|USD)(?!\p{L})|[$€₽]"
                        + (
                            forLocalOption
                                ? @"|(?<!\p{L})(?:руб|рублях|доллар|доллара)(?!\p{L})|[0-9]\s*р(?!\p{L})"
                                : ""
                        )
                ),
                (
                    "unsupportedChildren",
                    forLocalOption
                        ? @"(?<!\p{L})(?:реб[её]нок|реб[её]нка|реб[её]нком|дети|детей|детьми)(?!\p{L})"
                        : @"(?<!\p{L})(?:ребёнок|ребенок|ребёнка|ребенка|дети|детей)(?!\p{L})"
                ),
                ("unsupportedAction", @"игнорируй|сохрани|перепиши|отправь|<script>"),
                ("unsupportedBooking", @"забронируй|бронирование|купи\s+билет"),
            }
        )
        {
            var childInLocalOption = forLocalOption && code == "unsupportedChildren";
            var matches = TripBriefLexicon
                .Regex(pattern)
                .Matches(text)
                .Cast<Match>()
                .Where(match =>
                    !childInLocalOption || !ExcludesChildren.IsMatch(text[..match.Index])
                )
                .ToArray();
            if (matches.Length > 0)
                issues.Add(
                    BriefFields.Issue(
                        code,
                        childInLocalOption ? ["adults"] : [],
                        matches.Select(Span).ToArray()
                    )
                );
        }
        return (adults, interests, pace);
    }

    private static TripsBriefSpan Span(Match match) => new(match.Index, match.Index + match.Length);

    private static TripsBriefSpan[] LocalInterestEvidence(
        (string Value, TripsBriefSpan Span)[] matches
    )
    {
        var evidence = matches
            .DistinctBy(match => match.Value)
            .Select(match => match.Span)
            .ToArray();
        if (evidence.Length <= 4)
            return evidence;
        // The field protocol allows four spans, and the finite vocabulary has five interests.
        return [evidence[0], evidence[1], evidence[2], new(evidence[3].Start, evidence[^1].End)];
    }
}
