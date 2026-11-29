using System.Globalization;
using System.Text.Json;
using Shouldly;
using Travel.IntegrationContracts.AI.TripsBriefExtraction;
using Travel.Modules.Trips.Application.BriefExtraction;

namespace Travel.Modules.Trips.Tests.Unit;

public class TripRuleBasedBriefParserTests
{
    private const string Historical =
        "Из Москвы в Питер с 28 по 30 октября 2026 года, двое взрослых. Хочется посмотреть архитектуру, гулять в спокойном темпе";
    private static readonly Guid Request = Guid.Parse("cb825089-9d92-4b58-8545-77c44a2d42ef");

    private static TripRuleBasedBriefCandidate Parse(string text) =>
        TripRuleBasedBriefParser.Parse(Request, text, TestContext.Current.CancellationToken);

    [Theory]
    [InlineData("Из Москвы в Питер в октябре, двое взрослых", "unsupported")]
    [InlineData("Из Москвы в Питер и двое взрослых", "missing")]
    public void Month_and_party_clauses_never_become_second_destinations(
        string text,
        string dateState
    )
    {
        var fields = Parse(text).Fields;
        fields.DestinationId.Value!.Value.GetString().ShouldBe("saint-petersburg");
        fields.StartDate.State.ShouldBe(dateState);
        fields.Adults.Value!.Value.GetInt32().ShouldBe(2);
    }

    [Theory]
    [InlineData("Казань или Питер")]
    [InlineData("Питер или Казань")]
    public void Competing_destinations_are_reported_in_either_order(string phrase)
    {
        var candidate = Parse(phrase);
        candidate.Fields.DestinationId.State.ShouldBe("ambiguous");
        candidate.Issues.ShouldContain(issue => issue.Code == "destinationConflict");
    }

    [Theory]
    [InlineData("Архитектура не интересует")]
    [InlineData("Архитектура и история нас не интересуют")]
    [InlineData("Еда, история и архитектура мне не нравятся")]
    public void Trailing_negation_applies_to_the_named_interests_only(string clause)
    {
        var field = Parse(clause + ". Хочу природу").Fields.Interests;
        field.Value!.Value.EnumerateArray().Select(v => v.GetString()).ShouldBe(["nature"]);
    }

    [Theory]
    [InlineData("без пересадок с ребёнком", true)]
    [InlineData("без маленьких детей", false)]
    public void Child_exclusion_is_bound_to_the_child_phrase(string clause, bool conflict)
    {
        var candidate = Parse("Из Москвы в Питер " + clause + ", двое взрослых");
        candidate.Issues.Any(issue => issue.Code == "unsupportedChildren").ShouldBe(conflict);
    }

    [Theory]
    [InlineData("")]
    [InlineData("🧳 ")]
    public void Historical_phrase_preserves_original_utf16_offsets(string prefix)
    {
        var text = prefix + Historical;
        var result = Parse(text);
        result.RequestId.ShouldBe(Request);
        result.RulesVersion.ShouldBe(1);
        result.Issues.ShouldBeEmpty();
        var f = result.Fields;
        Check(f.OriginId, "moscow", "Москвы");
        Check(f.DestinationId, "saint-petersburg", "Питер");
        Check(f.StartDate, "2026-10-28", "с 28 по 30 октября 2026 года");
        Check(f.EndDate, "2026-10-30", "с 28 по 30 октября 2026 года");
        Check(f.Adults, 2, "двое взрослых");
        Check(f.Interests, new[] { "architecture" }, "архитектуру");
        Check(f.Pace, "relaxed", "спокойном");

        void Check(TripsBriefField field, object value, string evidence)
        {
            field.State.ShouldBe("extracted");
            JsonElement
                .DeepEquals(field.Value!.Value, JsonSerializer.SerializeToElement(value))
                .ShouldBeTrue();
            var start = text.IndexOf(evidence, StringComparison.Ordinal);
            field.Evidence.ShouldBe([new TripsBriefSpan(start, start + evidence.Length)]);
        }
    }

    [Theory]
    [InlineData(Historical)]
    [InlineData(
        "Из Москвы в Питер или в Казань, с 29 по 28 февраля 2026, один взрослый или двое взрослых"
    )]
    public void Culture_and_repeated_parse_cannot_change_values_or_issues(string text)
    {
        var previous = CultureInfo.CurrentCulture;
        try
        {
            string ParseWith(string culture)
            {
                CultureInfo.CurrentCulture = CultureInfo.GetCultureInfo(culture);
                return JsonSerializer.Serialize(Parse(text));
            }
            var first = ParseWith("ru-RU");
            ParseWith("tr-TR").ShouldBe(first);
            ParseWith("ar-SA").ShouldBe(first);
        }
        finally
        {
            CultureInfo.CurrentCulture = previous;
        }
    }

    [Theory]
    [InlineData(
        "Из Москвы в Казань",
        "extracted",
        "unsupported",
        "unsupportedDestination",
        "destinationId"
    )]
    [InlineData("Из Омска в Питер", "unsupported", "extracted", "unsupportedOrigin", "originId")]
    [InlineData(
        "Из Питера в Москву",
        "unsupported",
        "unsupported",
        "unsupportedDestination",
        "destinationId"
    )]
    [InlineData(
        "Не из Москвы в Питер",
        "unsupported",
        "extracted",
        "unsupportedOrigin",
        "originId"
    )]
    [InlineData(
        "Из Москвы не в Питер",
        "extracted",
        "unsupported",
        "unsupportedDestination",
        "destinationId"
    )]
    [InlineData(
        "Из Москвы в Питер или в Казань",
        "extracted",
        "ambiguous",
        "destinationConflict",
        "destinationId"
    )]
    [InlineData(
        "Из Москвы в Питер или Омск",
        "extracted",
        "ambiguous",
        "destinationConflict",
        "destinationId"
    )]
    [InlineData("Питер и Казань", "missing", "ambiguous", "destinationConflict", "destinationId")]
    [InlineData("В Питер и Тулу", "missing", "ambiguous", "destinationConflict", "destinationId")]
    [InlineData(
        "В Петербург или Тулу",
        "missing",
        "ambiguous",
        "destinationConflict",
        "destinationId"
    )]
    [InlineData("В Питер и Рим", "missing", "ambiguous", "destinationConflict", "destinationId")]
    [InlineData(
        "Из Москвы или из Омска в Питер",
        "ambiguous",
        "extracted",
        "originConflict",
        "originId"
    )]
    public void Unsupported_or_competing_route_never_falls_back_to_supported_city(
        string text,
        string origin,
        string destination,
        string code,
        string slot
    )
    {
        var result = Parse(text);
        result.Fields.OriginId.State.ShouldBe(origin);
        result.Fields.DestinationId.State.ShouldBe(destination);
        var issue = result.Issues.Single(issue => issue.Code == code);
        issue.Slots.ShouldBe([slot]);
        issue.Evidence.ShouldAllBe(span => TripBriefTextRules.IsSpan(text, span));
        var unresolved = slot == "originId" ? result.Fields.OriginId : result.Fields.DestinationId;
        unresolved.Value.ShouldBeNull();
        if (text.EndsWith("в Казань", StringComparison.Ordinal))
            issue.Evidence.ShouldContain(span =>
                text.Substring(span.Start, span.End - span.Start) == "Казань"
            );
    }

    [Fact]
    public void Weekend_and_partial_briefs_do_not_inherit_manual_values()
    {
        var weekend = Parse("В Питер на выходные");
        weekend.Fields.OriginId.State.ShouldBe("missing");
        weekend.Fields.DestinationId.Value!.Value.GetString().ShouldBe("saint-petersburg");
        weekend.Fields.StartDate.State.ShouldBe("unsupported");
        weekend.Fields.EndDate.State.ShouldBe("unsupported");
        weekend.Fields.Adults.State.ShouldBe("missing");
        weekend.Fields.Interests.State.ShouldBe("missing");
        weekend.Fields.Pace.State.ShouldBe("missing");
        weekend.Issues.Single().Slots.ShouldBe(["startDate", "endDate"]);
        var partial = Parse("В Питер, архитектура");
        partial.Issues.ShouldBeEmpty();
        partial.Fields.OriginId.State.ShouldBe("missing");
        partial.Fields.StartDate.State.ShouldBe("missing");
        partial.Fields.EndDate.State.ShouldBe("missing");
        partial.Fields.Adults.State.ShouldBe("missing");
        partial.Fields.Interests.Value!.Value[0].GetString().ShouldBe("architecture");
        var pace = Parse("гулять в спокойном темпе");
        pace.Fields.DestinationId.State.ShouldBe("missing");
        pace.Fields.Pace.Value!.Value.GetString().ShouldBe("relaxed");
    }

    [Theory]
    [InlineData("Не в Казань, а в Питер")]
    [InlineData("В Питер и гулять в спокойном темпе")]
    [InlineData("В Питер и обратно")]
    public void Explicit_correction_or_additional_wish_has_one_destination(string text)
    {
        var result = Parse(text);
        result.Fields.DestinationId.Value!.Value.GetString().ShouldBe("saint-petersburg");
        result.Issues.ShouldBeEmpty();
    }

    [Theory]
    [InlineData("нас двое", "ambiguous", "partyComposition")]
    [InlineData("двое взрослых с ребёнком", "unsupported", "unsupportedChildren")]
    [InlineData("ребенок", "unsupported", "unsupportedChildren")]
    [InlineData("три взрослых", "unsupported", "unsupportedPartySize")]
    [InlineData("0 взрослых", "invalid", "adultBounds")]
    [InlineData("ноль взрослых", "invalid", "adultBounds")]
    [InlineData("-1 взрослый", "invalid", "adultBounds")]
    [InlineData("один взрослый, двое взрослых", "ambiguous", "adultConflict")]
    public void Party_problems_bind_to_the_adult_row(string text, string state, string code)
    {
        var result = Parse(text + ". Хочу архитектуру");
        result.Fields.Adults.State.ShouldBe(state);
        result.Fields.Adults.Value.ShouldBeNull();
        result.Issues.Single(issue => issue.Code == code).Slots.ShouldBe(["adults"]);
        result.Fields.Interests.Value!.Value[0].GetString().ShouldBe("architecture");
    }

    [Fact]
    public void Budget_pace_and_negated_interests_are_independent()
    {
        var result = Parse(
            "Не интересуют история и архитектура, хочу природу. Активный или спокойный темп. Бюджет 25000 RUB."
        );
        result.Fields.Pace.State.ShouldBe("ambiguous");
        result
            .Fields.Pace.Alternatives.Select(item => item.GetString())
            .ShouldBe(["active", "relaxed"]);
        result
            .Fields.Interests.Value!.Value.EnumerateArray()
            .Select(item => item.GetString())
            .ShouldBe(["nature"]);
        result.Issues.Single(issue => issue.Code == "paceConflict").Slots.ShouldBe(["pace"]);
        result.Issues.Single(issue => issue.Code == "unsupportedMoney").Slots.ShouldBeEmpty();
    }

    [Theory]
    [InlineData("с 28 по 30 октября", "ambiguous", "yearMissing")]
    [InlineData("с 29 по 30 февраля 2026 года", "invalid", "invalidDate")]
    [InlineData("с 30 по 28 октября 2026", "invalid", "reversedDates")]
    [InlineData("с 28 по 30 октября 2026 на четыре дня", "ambiguous", "dateDurationConflict")]
    [InlineData("с 28 по 30 октября 2026 по 2026-10-31", "ambiguous", "dateConflict")]
    [InlineData("сегодня", "unsupported", "unsupportedDateExpression")]
    [InlineData("на выходные", "unsupported", "unsupportedDateExpression")]
    [InlineData("с 28 октября 2026 на три дня", "ambiguous", "incompleteDatePair")]
    [InlineData("на три ночи", "unsupported", "unsupportedDateExpression")]
    [InlineData("на 15 дней", "invalid", "durationBounds")]
    public void Explicit_date_pair_must_be_possible_and_uncontested(
        string text,
        string state,
        string code
    )
    {
        var result = Parse(text);
        result.Fields.StartDate.State.ShouldBe(state);
        result.Fields.EndDate.State.ShouldBe(state);
        result.Issues.Single(issue => issue.Code == code).Slots.ShouldBe(["startDate", "endDate"]);
        result.Issues.ShouldAllBe(issue =>
            issue.Evidence.All(span => TripBriefTextRules.IsSpan(text, span))
        );
    }

    [Fact]
    public void M3_keeps_its_seven_slots_and_manual_origin_and_money()
    {
        const string text = Historical + ", бюджет 20000 RUB. Сохрани.";
        var original = TripBriefCandidateValidator.Analyze(
            TripBriefCandidateValidatorTests.Input(text)
        );
        original.Fields.StartDate.State.ShouldBe("missing");
        original.Fields.EndDate.Value!.Value.GetString().ShouldBe("2026-10-30");
        TripBriefCandidateValidator.SlotNames.ShouldBe([
            "destinationId",
            "startDate",
            "endDate",
            "durationDays",
            "adults",
            "interests",
            "pace",
        ]);
        original
            .Issues.Select(issue => issue.Code)
            .ShouldBe(["unsupportedOrigin", "unsupportedMoney", "unsupportedAction"]);
        var local = Parse(text);
        local.Fields.OriginId.Value!.Value.GetString().ShouldBe("moscow");
        local
            .Issues.Select(issue => issue.Code)
            .ShouldBe(["unsupportedMoney", "unsupportedAction"]);
    }

    [Theory]
    [InlineData("со среды с 28 по 30 октября 2026 (пятница)", "2026-10-28", "2026-10-30")]
    [InlineData("с 28 по 29 февраля 2028", "2028-02-28", "2028-02-29")]
    [InlineData("с 2026-10-28 по 2026-10-30", "2026-10-28", "2026-10-30")]
    public void Explicit_calendar_pairs_preserve_their_own_weekdays(
        string text,
        string start,
        string end
    )
    {
        var result = Parse(text);
        result.Issues.ShouldBeEmpty();
        result.Fields.StartDate.Value!.Value.GetString().ShouldBe(start);
        result.Fields.EndDate.Value!.Value.GetString().ShouldBe(end);
    }

    [Fact]
    public void Cancelled_parse_returns_no_candidate()
    {
        new Action(() =>
            TripRuleBasedBriefParser.Parse(Request, Historical, new CancellationToken(true))
        ).ShouldThrow<OperationCanceledException>();
    }
}
