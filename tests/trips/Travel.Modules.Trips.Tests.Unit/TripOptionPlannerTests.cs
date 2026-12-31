using System.Text.Json;
using Shouldly;
using Travel.Modules.Trips.Core;
using Travel.Modules.Trips.Core.Itineraries;
using Travel.Modules.Trips.Core.Options;
using Xunit;

namespace Travel.Modules.Trips.Tests.Unit;

public sealed class TripOptionPlannerTests
{
    private static readonly DateTimeOffset AsOf = new(2026, 10, 27, 12, 0, 0, TimeSpan.Zero);
    private static readonly DateOnly Start = new(2026, 10, 28);
    private static readonly ValidatedItineraryFacts Facts = ItineraryTestFacts
        .Input("saint-petersburg", "spb-outdoor-profile-v1")
        .Build()
        .Value;
    private static OptionCatalogue Catalogue => FictionalOptionCatalogue.For("A", 2);
    private static TripBriefInput Input =>
        new(
            "saint-petersburg",
            "moscow",
            Start,
            Start.AddDays(2),
            2,
            "RUB",
            null,
            ["architecture"],
            "relaxed"
        );

    private static TripOptionPreview Preview(
        OptionCatalogue catalogue,
        TripBriefInput? input = null
    ) =>
        OptionPlanner
            .Preview(
                TripBrief.Create(input ?? Input).Value,
                Facts,
                AsOf,
                catalogue,
                TestContext.Current.CancellationToken
            )
            .Value;

    private static OptionCharge Charge(
        string component,
        string amount,
        string currency = "RUB",
        OptionChargeKind kind = OptionChargeKind.TravelerMandatory
    ) => new(component, kind, PlanningMoney.Create(amount, currency).Value);

    [Theory]
    [InlineData(2, "30000.00", "24000.00")]
    [InlineData(1, "21000.00", "18000.00")]
    public void Comparison_uses_one_catalogue_for_both_full_stays(
        int adults,
        string earlyPrice,
        string latePrice
    )
    {
        var catalogue = FictionalOptionCatalogue.For("C", adults);
        var input = Input with { Adults = adults };
        var result = Compare(catalogue, input);
        var early = result.First.Option.ShouldNotBeNull();
        var late = result.Alternative!.Option.ShouldNotBeNull();
        early.Flight.Outbound.ArrivesAt.ShouldBe(Local(28, 9, 0));
        late.Flight.Outbound.ArrivesAt.ShouldBe(Local(28, 20, 0));
        early.Hotel.CheckInAt.ShouldBe(Local(28, 14, 0));
        late.Hotel.CheckInAt.ShouldBe(Local(28, 21, 30));
        early.Price.KnownSubtotal.ShouldBe(earlyPrice);
        late.Price.KnownSubtotal.ShouldBe(latePrice);
        early.Days[0].Stops.ShouldNotBeEmpty();
        late.Days[0].Stops.ShouldBeEmpty();
        late.Days[1].Stops.ShouldNotBeEmpty();
        early.Hotel.Nights.ShouldBe(2);
        late.Hotel.Nights.ShouldBe(2);
        late.SelectionReason.ShouldBe("alternativeMatch");
        var overnight = Compare(catalogue, input with { EndDate = Start.AddDays(1) });
        overnight.First.Option!.Hotel.Nights.ShouldBe(1);
        overnight.Alternative.ShouldBeNull();
    }

    [Theory]
    [InlineData(2, "24000.00", "18000.00")]
    [InlineData(1, "15000.00", "12000.00")]
    public void Weekend_round_trips_keep_the_whole_stay_and_a_Sunday_walk(
        int adults,
        string morningTotal,
        string eveningTotal
    )
    {
        var saturday = new DateOnly(2026, 10, 31);
        var sunday = saturday.AddDays(1);
        var input = Input with { StartDate = saturday, EndDate = sunday, Adults = adults };
        var catalogue = FictionalOptionCatalogue.For("C", TripBrief.Create(input).Value);
        var result = Compare(catalogue, input);
        var early = result.First.Option.ShouldNotBeNull();
        var late = result.Alternative.ShouldNotBeNull().Option.ShouldNotBeNull();
        early.Flight.Id.ShouldBe("RT5");
        late.Flight.Id.ShouldBe("RT6");
        early.Days[0].Stops.ShouldNotBeEmpty();
        late.Days[0].EmptyReason.ShouldBe("noWalkingWindow");
        early.Price.KnownSubtotal.ShouldBe(morningTotal);
        late.Price.KnownSubtotal.ShouldBe(eveningTotal);
        foreach (var card in new[] { early, late })
        {
            card.Days.Select(day => day.Date).ShouldBe([saturday, sunday]);
            card.Days[1].Stops.ShouldNotBeEmpty();
            card.Flight.Adults.ShouldBe(adults);
            card.Flight.Inbound.DepartsAt.ShouldBe(
                new DateTimeOffset(2026, 11, 1, 18, 0, 0, TimeSpan.FromHours(3))
            );
            card.Hotel.Id.ShouldBe("H4");
            card.Hotel.Adults.ShouldBe(adults);
            card.Hotel.Nights.ShouldBe(1);
            card.Hotel.CheckOutAt.Hour.ShouldBe(12);
            card.Price.FlightAndStayComplete.ShouldBeTrue();
        }

        var capped = Compare(catalogue, input with { TotalBudget = eveningTotal });
        capped.First.Option!.Flight.Id.ShouldBe("RT6");
        capped.Alternative.ShouldBeNull();
        Compare(catalogue, input with { TotalBudget = "1" })
            .First.Reasons.ShouldBe(["budgetExceeded"]);
        Compare(catalogue, Input).First.Outcome.ShouldBe("noMatch");
        var reversed = catalogue with { Flights = catalogue.Flights.Reverse().ToArray() };
        JsonSerializer
            .Serialize(Compare(reversed, input))
            .ShouldBe(JsonSerializer.Serialize(result));
    }

    [Fact]
    public void Comparison_skips_ID_and_line_order_duplicates_before_explaining_and_ranking()
    {
        var catalogue = FictionalOptionCatalogue.For("C", 2);
        var a = catalogue.Flights[0];
        var b = catalogue.Flights[1];
        var room = catalogue.Hotels[0] with
        {
            Charges =
            [
                Charge("hotelBase", "12000"),
                Charge("localFee", "30"),
                Charge("localFee", "10"),
            ],
        };
        var duplicate = room with { Id = "H2", Charges = room.Charges.Reverse().ToArray() };
        var one = Compare(new("C", [a], [duplicate, room]), Input);
        one.First.Option!.SelectionReason.ShouldBe("singleDisplayedMatch");
        one.Alternative.ShouldBeNull();
        var several = new OptionCatalogue("C", [a, b], [room, duplicate]);
        var result = Compare(several, Input);
        result.First.Option!.SelectionReason.ShouldBe("moreStops");
        result.Alternative!.Option!.Flight.Id.ShouldBe(b.Id);
        var reversed = Compare(new("C", [b, a], [duplicate, room]), Input);
        JsonSerializer.Serialize(reversed).ShouldBe(JsonSerializer.Serialize(result));
        var extra = room with
        {
            Id = "H3",
            Name = "Другой отель",
            Charges = [Charge("hotelBase", "15000")],
        };
        var more = Compare(several with { Hotels = [extra, duplicate, room] }, Input);
        more.First.Option!.Hotel.Id.ShouldBe("H1");
        more.Alternative!.Option!.Hotel.Id.ShouldBe("H3");
    }

    [Fact]
    public void Hotel_event_reserves_both_journeys_and_allows_touching_boundaries()
    {
        var brief = TripBrief.Create(Input).Value;
        var catalogue = FictionalOptionCatalogue.For("C", brief);
        var ct = TestContext.Current.CancellationToken;
        var day = Start.AddDays(1);
        var call = new HotelAppointment(day, "11:10", "17:00", "call");
        var request = new WalkRebuild("RT2", "H1", ["p0"], [], [day], call);
        RankedTripOptions Run(WalkRebuild r) =>
            OptionPlanner.Rank(brief, Facts, AsOf, catalogue, true, ct, r).Value;
        var choice = Run(request).First.Option.ShouldNotBeNull();
        choice.Days[1].Stops.Single().Start.ShouldBe("10:20");
        choice.Days[1].Stops.Single().End.ShouldBe("10:50");
        Run(request with { HotelEvent = call with { Start = "11:09" } })
            .First.Reasons.ShouldBe(["noWalks"]);
        var after = Run(request with { HotelEvent = call with { Start = "10:00", End = "16:50" } })
            .First.Option.ShouldNotBeNull();
        after.Days[1].Stops.Single().Start.ShouldBe("17:10");
        after.Days[1].Stops.Single().End.ShouldBe("17:40");
        var clash = call with { Start = "11:09" };
        OptionValidator
            .IsValid(
                brief,
                Facts,
                AsOf,
                catalogue.Flights.Single(f => f.Id == "RT2"),
                catalogue.Hotels.Single(h => h.Id == "H1"),
                choice with
                {
                    HotelEvent = clash,
                },
                ct,
                request with
                {
                    HotelEvent = clash,
                }
            )
            .ShouldBeFalse();
        Run(request with { HotelEvent = call with { Date = Start } })
            .First.Reasons.ShouldBe(["timeIncompatible"]);
        Run(request with { HotelEvent = call with { Date = brief.EndDate } })
            .First.Reasons.ShouldBe(["timeIncompatible"]);
        Run(request with { Pinned = [], HotelEvent = call with { Start = "10:00", End = "10:30" } })
            .First.Option.ShouldNotBeNull();
        foreach (
            var bad in new[]
            {
                call with
                {
                    Kind = "unknown",
                },
                call with
                {
                    End = "11:10",
                },
                call with
                {
                    Date = Start.AddDays(-1),
                },
            }
        )
            OptionPlanner
                .Rank(brief, Facts, AsOf, catalogue, true, ct, request with { HotelEvent = bad })
                .IsError.ShouldBeTrue();
    }

    [Fact]
    public void Rebuild_keeps_places_once_and_never_uses_an_excluded_stop()
    {
        var brief = TripBrief.Create(Input).Value;
        var catalogue = FictionalOptionCatalogue.For("C", brief);
        var ct = TestContext.Current.CancellationToken;
        var request = new WalkRebuild(
            "RT2",
            "H1",
            ["p0", "p1"],
            ["p4"],
            [brief.StartDate.AddDays(1)]
        );
        var result = OptionPlanner.Rank(brief, Facts, AsOf, catalogue, true, ct, request).Value;
        var option = result.First.Option.ShouldNotBeNull();
        result.Alternative.ShouldBeNull();
        option.Days[0].Stops.ShouldBeEmpty();
        option.Days[1].Stops.Select(p => p.Id).Order().ShouldBe(["p0", "p1"]);
        option.Price.KnownSubtotal.ShouldBe("24000.00");
        var flight = catalogue.Flights.Single(f => f.Id == request.FlightId);
        var room = catalogue.Hotels.Single(h => h.Id == request.HotelId);
        OptionValidator
            .IsValid(brief, Facts, AsOf, flight, room, option, ct, request)
            .ShouldBeTrue();
        OptionValidator
            .IsValid(
                brief,
                Facts,
                AsOf,
                flight,
                room,
                option,
                ct,
                request with
                {
                    Excluded = ["p0"],
                }
            )
            .ShouldBeFalse();
        OptionValidator
            .IsValid(brief, Facts, AsOf, flight, room, option, ct, request with { Pinned = ["p2"] })
            .ShouldBeFalse();
        foreach (
            var conflict in new[]
            {
                request with
                {
                    WalkDates = [brief.StartDate],
                },
                request with
                {
                    Pinned = ["p0", "p1", "p2"],
                },
            }
        )
        {
            var none = OptionPlanner.Rank(brief, Facts, AsOf, catalogue, true, ct, conflict).Value;
            none.First.Reasons.ShouldBe(["noWalks"]);
            none.First.Option.ShouldBeNull();
        }
        foreach (
            var bad in new[]
            {
                request with
                {
                    Excluded = ["p0"],
                },
                request with
                {
                    Pinned = ["p0", "p0"],
                },
                request with
                {
                    Pinned = ["unknown"],
                },
                request with
                {
                    FlightId = "missing",
                },
                request with
                {
                    WalkDates = [brief.EndDate.AddDays(1)],
                },
            }
        )
            OptionPlanner.Rank(brief, Facts, AsOf, catalogue, true, ct, bad).IsError.ShouldBeTrue();
    }

    [Fact]
    public void Rebuild_searches_across_days_and_is_independent_of_pin_order()
    {
        var brief = TripBrief.Create(Input).Value;
        var catalogue = FictionalOptionCatalogue.For("C", brief);
        var ct = TestContext.Current.CancellationToken;
        var request = new WalkRebuild(
            "RT1",
            "H1",
            ["p1", "p17", "p0", "p4"],
            ["p3"],
            [brief.StartDate, brief.StartDate.AddDays(1)]
        );
        TripOption Calculate(WalkRebuild changes) =>
            OptionPlanner
                .Rank(brief, Facts, AsOf, catalogue, true, ct, changes)
                .Value.First.Option.ShouldNotBeNull();
        var option = Calculate(request);
        option
            .Days.SelectMany(d => d.Stops)
            .Select(s => s.Id)
            .Order()
            .ShouldBe(["p0", "p1", "p17", "p4"]);
        JsonSerializer
            .Serialize(Calculate(request with { Pinned = request.Pinned.Reverse().ToArray() }))
            .ShouldBe(JsonSerializer.Serialize(option));
    }

    [Fact]
    public void Rebuild_refuses_two_visits_and_a_crossing_that_exceed_the_Sunday_window()
    {
        // The structural fixture needs 30 + 22 + 30 minutes. Sunday has only 80.
        var brief = TripBrief
            .Create(Input with { StartDate = new(2026, 10, 31), EndDate = new(2026, 11, 1) })
            .Value;
        var catalogue = FictionalOptionCatalogue.For("C", brief);
        var request = new WalkRebuild("RT6", "H4", ["p0", "p1"], [], [brief.EndDate]);
        var ranked = OptionPlanner
            .Rank(
                brief,
                Facts,
                AsOf,
                catalogue,
                true,
                TestContext.Current.CancellationToken,
                request
            )
            .Value;
        ranked.First.Reasons.ShouldBe(["noWalks"]);
        ranked.First.Option.ShouldBeNull();
    }

    [Fact]
    public void Comparison_filters_budget_and_declared_scope()
    {
        var catalogue = FictionalOptionCatalogue.For("C", 2);
        var one = Compare(catalogue, Input with { TotalBudget = "25000" });
        one.First.Option!.Price.KnownSubtotal.ShouldBe("24000.00");
        one.First.Option.SelectionReason.ShouldBe("singleDisplayedMatch");
        one.Alternative.ShouldBeNull();
        var none = Compare(catalogue, Input with { TotalBudget = "23000" });
        none.First.Outcome.ShouldBe("noMatch");
        none.First.Reasons.ShouldBe(["budgetExceeded"]);
        none.Alternative.ShouldBeNull();
        Compare(catalogue, Input with { Adults = 3 }).First.Outcome.ShouldBe("unsupported");
    }

    private static RankedTripOptions Compare(OptionCatalogue catalogue, TripBriefInput input) =>
        OptionPlanner
            .Rank(
                TripBrief.Create(input).Value,
                Facts,
                AsOf,
                catalogue,
                true,
                TestContext.Current.CancellationToken
            )
            .Value;

    [Fact]
    public void Comparison_is_unavailable_when_independent_validation_of_the_second_card_fails()
    {
        var source = FictionalOptionCatalogue.For("C", 2);
        var evening = source.Flights[1] with
        {
            Charges = new ChangedCharge(
                Charge("flightBase", "12000"),
                Charge("flightBase", "18000")
            ),
        };
        var result = OptionPlanner.Rank(
            TripBrief.Create(Input).Value,
            Facts,
            AsOf,
            new("C", [source.Flights[0], evening], [source.Hotels[0]]),
            true,
            TestContext.Current.CancellationToken
        );
        result.FirstError.Code.ShouldBe("Trips.OptionUnavailable");
    }

    // The source changes between generation and independent replay of the evening offer.
    private sealed class ChangedCharge(OptionCharge original, OptionCharge changed)
        : IReadOnlyList<OptionCharge>
    {
        private int enumerations;
        public int Count => 1;
        public OptionCharge this[int index] =>
            index == 0 ? original : throw new ArgumentOutOfRangeException(nameof(index));

        public IEnumerator<OptionCharge> GetEnumerator()
        {
            yield return ++enumerations == 1 ? original : changed;
        }

        System.Collections.IEnumerator System.Collections.IEnumerable.GetEnumerator() =>
            GetEnumerator();
    }

    [Theory]
    [InlineData(1)]
    [InlineData(2)]
    public void Authored_catalogue_changes_only_the_outbound_times_of_RT1(int adults)
    {
        var a = FictionalOptionCatalogue.For("A", adults);
        var b = FictionalOptionCatalogue.For("B", adults);
        a.Flights.Select(f => f.Id).ShouldBe(["RT1", "RT2", "RT3", "RT4"]);
        a.Hotels.Select(h => h.Id).ShouldBe(["H1", "H2", "H3"]);
        var first = a.Flights[0];
        first.Outbound.ShouldBe(new("SVO", "LED", Local(28, 7, 30), Local(28, 9, 0)));
        first.Inbound.ShouldBe(new("LED", "SVO", Local(30, 11, 0), Local(30, 12, 30)));
        first.Adults.ShouldBe(adults);
        first.Charges.Single().Money!.Amount.ShouldBe(adults == 2 ? "18000.00" : "9000.00");
        a.Flights[1].Adults.ShouldBe(1);
        a.Hotels[0].Nights.ShouldBe([Start, Start.AddDays(1)]);
        a.Hotels[0].Adults.ShouldBe(adults);
        a.Hotels[0].Charges[0].Money!.Amount.ShouldBe("12000.00");
        a.Hotels[1].Charges[0].Money!.Amount.ShouldBe("14000.00");
        a.Flights[2].Inbound!.DepartsAt.ShouldBe(Local(29, 11, 0));
        a.Hotels[2].Nights.ShouldBe([Start]);
        // Deep equality of the entire inventory, including prices, after exactly two edits.
        var expected = a with
        {
            Version = "B",
            Flights =
            [
                first with
                {
                    Outbound = first.Outbound with
                    {
                        DepartsAt = Local(28, 18, 30),
                        ArrivesAt = Local(28, 20, 0),
                    },
                },
                .. a.Flights.Skip(1),
            ],
        };
        JsonSerializer.Serialize(b).ShouldBe(JsonSerializer.Serialize(expected));
    }

    [Theory]
    [InlineData("return", "flightUnavailable")]
    [InlineData("airport", "flightUnavailable")]
    [InlineData("wrongOffset", "flightUnavailable")]
    [InlineData("flightDate", "flightUnavailable")]
    [InlineData("flightDuration", "flightUnavailable")]
    [InlineData("seats", "flightUnavailable")]
    [InlineData("night", "hotelUnavailable")]
    [InlineData("capacity", "hotelUnavailable")]
    [InlineData("guests", "hotelUnavailable")]
    [InlineData("checkIn", "timeIncompatible")]
    [InlineData("checkOut", "timeIncompatible")]
    [InlineData("budget", "budgetExceeded")]
    public void Rejects_an_incompatible_component_with_a_specific_reason(
        string change,
        string reason
    )
    {
        var f = Catalogue.Flights[0];
        var h = Catalogue.Hotels[0];
        f = change switch
        {
            "return" => f with { Inbound = null },
            "airport" => f with { Outbound = f.Outbound with { FromAirport = "LED" } },
            "wrongOffset" => f with
            {
                Outbound = f.Outbound with { ArrivesAt = f.Outbound.ArrivesAt.ToUniversalTime() },
            },
            "flightDate" => f with
            {
                Inbound = f.Inbound! with { ArrivesAt = f.Inbound.ArrivesAt.AddDays(1) },
            },
            "flightDuration" => f with
            {
                Outbound = f.Outbound with { ArrivesAt = f.Outbound.DepartsAt },
            },
            "seats" => f with { Adults = 1 },
            _ => f,
        };
        h = change switch
        {
            "night" => h with { Nights = [Start, Start] },
            "capacity" => h with { Capacity = 1 },
            "guests" => h with { Adults = 1 },
            "checkIn" => h with { EarliestCheckIn = new(6, 0), LatestCheckIn = new(10, 29) },
            "checkOut" => h with { EarliestCheckOut = new(8, 1) },
            _ => h,
        };
        var result = Preview(
            new("A", [f], [h]),
            Input with
            {
                TotalBudget = change == "budget" ? "29999.99" : null,
            }
        );
        result.Outcome.ShouldBe("noMatch");
        result.Reasons.ShouldBe([reason]);
        result.Option.ShouldBeNull();
    }

    [Theory]
    [InlineData("day", "dateRangeUnsupported")]
    [InlineData("fourDays", "dateRangeUnsupported")]
    [InlineData("group", "groupUnsupported")]
    [InlineData("origin", "directionUnsupported")]
    [InlineData("future", "horizonUnsupported")]
    [InlineData("past", "horizonUnsupported")]
    public void Valid_manual_briefs_can_be_outside_the_pilot(string change, string reason)
    {
        var input = change switch
        {
            "day" => Input with { EndDate = Start },
            "fourDays" => Input with { EndDate = Start.AddDays(3) },
            "group" => Input with { Adults = 3 },
            "origin" => Input with { OriginId = "kaliningrad" },
            "future" => Input with { StartDate = Start.AddDays(30), EndDate = Start.AddDays(31) },
            _ => Input with { StartDate = Start.AddDays(-2), EndDate = Start.AddDays(-1) },
        };
        var result = Preview(FictionalOptionCatalogue.For("A", input.Adults), input);
        result.Outcome.ShouldBe("unsupported");
        result.Reasons.ShouldBe([reason]);
    }

    [Fact]
    public void Empty_origin_expired_evidence_unbounded_catalogue_and_cancellation_fail_closed()
    {
        var brief = TripBrief.Create(Input).Value;
        OptionPlanner
            .Preview(
                TripBrief.Create(Input with { OriginId = null }).Value,
                Facts,
                AsOf,
                Catalogue,
                TestContext.Current.CancellationToken
            )
            .FirstError.Code.ShouldBe(TripErrors.InvalidInput.Code);
        OptionPlanner
            .Preview(
                TripBrief
                    .Create(
                        Input with
                        {
                            StartDate = DateOnly
                                .FromDateTime(Facts.ReleaseValidUntil.UtcDateTime)
                                .AddDays(1),
                            EndDate = DateOnly
                                .FromDateTime(Facts.ReleaseValidUntil.UtcDateTime)
                                .AddDays(3),
                        }
                    )
                    .Value,
                Facts,
                Facts.ReleaseValidUntil,
                Catalogue,
                TestContext.Current.CancellationToken
            )
            .FirstError.Code.ShouldBe("Trips.OptionUnavailable");
        OptionPlanner
            .Preview(
                brief,
                Facts,
                AsOf,
                Catalogue with
                {
                    Flights = [.. Catalogue.Flights, Catalogue.Flights[0]],
                },
                TestContext.Current.CancellationToken
            )
            .FirstError.Code.ShouldBe("Trips.OptionUnavailable");
        Should.Throw<OperationCanceledException>(() =>
            OptionPlanner.Preview(brief, Facts, AsOf, Catalogue, new(true))
        );
    }

    [Theory]
    [InlineData(null, "A", "moreInterests", "30000.00")]
    [InlineData("30000", "A", "moreInterests", "30000.00")]
    [InlineData("25000", "B", "onlyCompatibleOption", "24000.00")]
    public void Preferences_rank_before_price_and_budget_filters_known_components(
        string? budget,
        string winner,
        string why,
        string total
    )
    {
        var brief = Input with
        {
            EndDate = Start.AddDays(1),
            TotalBudget = budget,
            Interests = ["architecture", "culture"],
        };
        var f = Catalogue.Flights[2];
        var a = f with
        {
            Id = "A",
            Charges =
            [
                Charge("flightBase", "18000"),
                new("localFee", OptionChargeKind.UnknownMandatory, null),
            ],
        };
        var b = f with
        {
            Id = "B",
            Outbound = new("SVO", "LED", Local(28, 13, 45), Local(28, 15, 15)),
            Charges = [Charge("flightBase", "12000")],
        };
        var hotel = Catalogue.Hotels[2] with { Charges = [Charge("hotelBase", "12000")] };
        var result = Preview(new("A", [a, b], [hotel]), brief).Option.ShouldNotBeNull();
        result.Flight.Id.ShouldBe(winner);
        result.CoveredInterests.Count.ShouldBe(winner == "A" ? 2 : 1);
        result.SelectionReason.ShouldBe(why);
        result.Price.KnownSubtotal.ShouldBe(total);
        result.Price.FlightAndStayComplete.ShouldBe(winner == "B");
        result.Price.BudgetStatus.ShouldBe(budget is null ? "notSpecified" : "indeterminate");
        if (winner == "A")
            result.Price.Components.ShouldContain(l =>
                l.Kind == "unknownMandatory" && l.Amount == null
            );
        JsonSerializer
            .Serialize(Preview(new("A", [b, a], [hotel]), brief).Option)
            .ShouldBe(JsonSerializer.Serialize(result));
    }

    [Theory]
    [InlineData("included", "30000.00", true)]
    [InlineData("extra", "31234.56", true)]
    [InlineData("feeUnknown", "30000.00", false)]
    [InlineData("foreign", "18000.00", false)]
    [InlineData("net", "18000.00", false)]
    public void Price_is_for_whole_stay_and_keeps_each_component_meaning(
        string kind,
        string subtotal,
        bool complete
    )
    {
        var h = Catalogue.Hotels[0];
        OptionCharge[] charges = kind switch
        {
            "included" =>
            [
                Charge("hotelBase", "12000"),
                Charge("includedTax", "1200", kind: OptionChargeKind.Included),
            ],
            "extra" => [Charge("hotelBase", "12000"), Charge("localFee", "1234.56")],
            "feeUnknown" =>
            [
                Charge("hotelBase", "12000"),
                new("localFee", OptionChargeKind.UnknownMandatory, null),
            ],
            "foreign" => [Charge("hotelBase", "120", "EUR")],
            _ => [Charge("hotelBase", "10000", kind: OptionChargeKind.SupplierNet)],
        };
        var catalogue = new OptionCatalogue(
            "A",
            [Catalogue.Flights[0]],
            [h with { Charges = charges }]
        );
        var result = Preview(catalogue, Input with { TotalBudget = subtotal })
            .Option.ShouldNotBeNull();
        result.Price.KnownSubtotal.ShouldBe(subtotal);
        result.Price.FlightAndStayComplete.ShouldBe(complete);
        result.Price.BudgetStatus.ShouldBe("indeterminate");
        if (kind == "foreign")
            result.Price.Components.ShouldContain(c => c.Currency == "EUR" && c.Amount == "120.00");
        if (kind == "net")
            result.Price.Components.ShouldContain(c => c.Kind == "supplierNet");
        if (kind == "feeUnknown")
            Preview(catalogue, Input with { TotalBudget = "25000" })
                .Reasons.ShouldBe(["budgetExceeded"]);
    }

    [Theory]
    [InlineData("lower", "Z", "lowerComparablePrice")]
    [InlineData("complete", "Z", "completeFlightAndStay")]
    [InlineData("incomplete", "A", "equalByStableIds")]
    [InlineData("tie", "A", "equalByStableIds")]
    public void Equal_programmes_use_completeness_then_only_complete_prices_then_stable_ids(
        string variant,
        string id,
        string why
    )
    {
        var h = Catalogue.Hotels[0];
        var unknown = new OptionCharge("localFee", OptionChargeKind.UnknownMandatory, null);
        var a = h with
        {
            Id = "A",
            Charges = variant is "complete" or "incomplete"
                ? [Charge("hotelBase", "14000"), unknown]
                : [Charge("hotelBase", "14000")],
        };
        var z = h with
        {
            Id = "Z",
            Charges =
                variant == "incomplete"
                    ? [Charge("hotelBase", "12000"), unknown]
                    : [Charge("hotelBase", variant == "tie" ? "14000" : "12000")],
        };
        var result = Preview(new("A", [Catalogue.Flights[0]], [z, a])).Option.ShouldNotBeNull();
        result.Hotel.Id.ShouldBe(id);
        result.SelectionReason.ShouldBe(why);
    }

    [Fact]
    public void Equal_interest_coverage_prefers_more_stops_and_fully_equal_flights_use_ordinal_id()
    {
        var shortBrief = Input with { EndDate = Start.AddDays(1), Interests = [] };
        var flight = Catalogue.Flights[2];
        var late = flight with
        {
            Id = "A",
            Outbound = new("SVO", "LED", Local(28, 13, 45), Local(28, 15, 15)),
        };
        var early = flight with { Id = "Z" };
        var hotel = Catalogue.Hotels[2];
        var result = Preview(new("A", [late, early], [hotel]), shortBrief).Option.ShouldNotBeNull();
        result.Flight.Id.ShouldBe("Z");
        result.SelectionReason.ShouldBe("moreStops");
        var tied = Preview(new("A", [early, early with { Id = "A" }], [hotel]), shortBrief)
            .Option.ShouldNotBeNull();
        tied.Flight.Id.ShouldBe("A");
        tied.SelectionReason.ShouldBe("equalByStableIds");
    }

    [Fact]
    public void Window_cache_is_per_request_and_accepts_equivalent_hotels_and_empty_windows()
    {
        var h = Catalogue.Hotels[0];
        var brief = TripBrief.Create(Input).Value;
        var walks = new OptionWalks(brief, Facts, AsOf);
        var windows = OptionSchedule.Windows(OptionSchedule.Stay(Catalogue.Flights[0], h, brief)!);
        var same = OptionSchedule.Windows(
            OptionSchedule.Stay(Catalogue.Flights[0], h with { Id = "another" }, brief)!
        );
        var first = walks.Generate(windows, TestContext.Current.CancellationToken);
        walks.Generate(same, TestContext.Current.CancellationToken).ShouldBeSameAs(first);
        var fresh = new OptionWalks(brief, Facts, AsOf);
        fresh.Generate(same, TestContext.Current.CancellationToken).ShouldNotBeSameAs(first);
    }

    [Fact]
    public void A_single_night_can_have_no_walks_and_the_separate_flight_has_no_room()
    {
        var shortBrief = Input with { EndDate = Start.AddDays(1) };
        var shortOption = Preview(Catalogue, shortBrief).Option.ShouldNotBeNull();
        shortOption.Hotel.Id.ShouldBe("H3");
        shortOption.Hotel.Nights.ShouldBe(1);
        shortOption.Price.FlightAndStayComplete.ShouldBeFalse();
        var late = Catalogue.Hotels[2] with { EarliestCheckIn = new(17, 35) };
        Preview(new("A", [Catalogue.Flights[2]], [late]), shortBrief).Reasons.ShouldBe(["noWalks"]);
        Preview(Catalogue, Input with { StartDate = Start.AddDays(1) })
            .Reasons.ShouldBe(["hotelUnavailable"]);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void A_shorter_meeting_can_resolve_an_existing_overlap(bool marked)
    {
        var input = Input with { StartDate = new(2026, 10, 31), EndDate = new(2026, 11, 1) };
        var brief = TripBrief.Create(input).Value;
        var catalogue = FictionalOptionCatalogue.For("C", brief);
        var ct = TestContext.Current.CancellationToken;
        var walk = new WalkRebuild(
            "RT5",
            "H4",
            ["p0"],
            Facts.Pois.Select(p => p.Id).Where(p => p != "p0").ToArray(),
            [input.StartDate]
        );
        RankedTripOptions Run(WalkRebuild request) =>
            OptionPlanner.Rank(brief, Facts, AsOf, catalogue, true, ct, request).Value;
        var original = Run(walk);
        var first = Guid.NewGuid();
        var last = Guid.NewGuid();
        var third = Guid.NewGuid();
        var day = new TripDayInput(
            input.StartDate,
            [
                new(first, "Before", null, "14:30", "15:30"),
                new(last, "Flexible", null, "16:00", "18:00"),
                new(third, "Fixed", null, "14:30", "14:40"),
            ]
        );
        var plan = TripPlan
            .Create(
                Guid.NewGuid(),
                OwnerIdentity.Create("https://example.test", Guid.NewGuid()).Value,
                "Weekend",
                input,
                AsOf,
                initialDay: day
            )
            .Value;
        var source = new RebuildSource(
            plan.TripId,
            "1",
            HotelBlockIds: marked ? [first, last, third] : [first, last],
            WalkAfterBlockId: first
        );
        WalkRebuild Bind(MeetingFlexibility flex) =>
            (walk with { Source = source with { Flexibility = flex } })
                .BindCalendar(plan, original.First.Option, original.Decisions)
                .Value;
        var refusal = Run(Bind(new(last, 15, 15, ExploreMinutes: 30)));
        refusal.First.Option.ShouldBeNull();
        var alternative = refusal.Alternatives.ShouldNotBeNull().Single();
        alternative.Shorter!.StartMinute.ShouldBe(840);
        alternative.Shorter.LatestStart.ShouldBe(840);
        alternative.LeaveMinute.ShouldBe(880);
        alternative.ReturnMinute.ShouldBe(950);
        var accepted = Run(
            Bind(
                new(
                    last,
                    15,
                    15,
                    alternative.DelayMinutes,
                    FirstStartMinute: 840,
                    FirstDurationMinutes: 30
                )
            )
        );
        accepted.First.Option.ShouldNotBeNull();
        accepted.Decisions!.HotelBlocks!.Count.ShouldBe(marked ? 3 : 2);
    }

    [Theory]
    [InlineData("14:35", "14:45", "estimate", "calendarConflict", null)]
    [InlineData("16:05", "16:15", "hotel", "calendarConflict", null)]
    [InlineData("15:59", "16:05", "carry", "calendarConflict", null)]
    [InlineData("18:00", "18:15", "carry", null, 630)]
    [InlineData("10:45", "12:40", "hotel", null, 760)]
    [InlineData("10:45", "12:41", "hotel", "noWalks", null)]
    [InlineData("13:59", "14:00", "hotel", "pickupBusy", null)]
    [InlineData("13:59", "14:00", "carry", null, 630)]
    [InlineData("10:30", "10:45", "hotel", "dropOffBusy", null)]
    [InlineData("14:14", "14:16", "carry", "checkInBusy", null)]
    [InlineData("15:40", "15:55", "carry", "meetingBuffer", null)]
    [InlineData("15:40", "15:45", "hotel", null, 645)]
    [InlineData("12:15", "13:25", "hotel", null, 805, true)]
    [InlineData("12:15", "13:26", "hotel", "noWalks", null, true)]
    [InlineData("12:00", "13:35", "carry", null, 815, true)]
    [InlineData("12:00", "13:36", "carry", "noWalks", null, true)]
    [InlineData("14:35", "14:45", "hotel", "pickupBusy", null, true)]
    [InlineData("14:35", "14:45", "carry", null, 720, true)]
    [InlineData("12:00", "12:01", "hotel", "dropOffBusy", null, true)]
    [InlineData("15:00", "15:01", "hotel", "airportTravelBusy", null, true)]
    [InlineData("15:05", "15:25", "estimate", "airportTravelBusy", null, true)]
    [InlineData("18:45", "19:30", "carry", "airportTravelBusy", null, true)]
    [InlineData("19:30", "19:45", "carry", null, 720, true)]
    [InlineData("14:59", "15:00", "carry", "airportBuffer", null, true)]
    [InlineData("14:45", "14:46", "hotel", "airportBuffer", null, true)]
    public void Hotel_walk_uses_current_calendar_including_unmarked_intervals(
        string from,
        string until,
        string baggage,
        string? failure,
        int? leave,
        bool departure = false
    )
    {
        var input = Input with { StartDate = new(2026, 10, 31), EndDate = new(2026, 11, 1) };
        var brief = TripBrief.Create(input).Value;
        var catalogue = FictionalOptionCatalogue.For("C", brief);
        var walk = new WalkRebuild(
            "RT5",
            "H4",
            ["p0"],
            Facts.Pois.Select(p => p.Id).Where(p => p != "p0").ToArray(),
            departure ? [] : [input.StartDate]
        );
        RankedTripOptions Run(WalkRebuild request) =>
            OptionPlanner
                .Rank(
                    brief,
                    Facts,
                    AsOf,
                    catalogue,
                    true,
                    TestContext.Current.CancellationToken,
                    request
                )
                .Value;
        var original = Run(walk);
        var first = Guid.NewGuid();
        var last = Guid.NewGuid();
        var day = new TripDayInput(
            input.StartDate,
            [
                new(first, "Before", null, "14:30", "15:30"),
                new(last, "After", null, "16:00", "18:00"),
                new(Guid.NewGuid(), "Other", null, from, until),
            ]
        );
        var plan = TripPlan
            .Create(
                Guid.NewGuid(),
                OwnerIdentity.Create("https://example.test", Guid.NewGuid()).Value,
                "Weekend",
                input,
                AsOf,
                initialDay: day
            )
            .Value;
        if (departure)
        {
            var sat = day with { Blocks = day.Blocks.Take(2).ToArray() };
            plan = plan.Replace(
                plan.Title,
                input,
                [sat, new TripDayInput(input.EndDate, [day.Blocks[2]])],
                AsOf
            ).Value;
        }
        var choice = new HotelWalkRequest(last, 15, baggage, true);
        var source = new RebuildSource(
            plan.TripId,
            departure ? "2" : "1",
            HotelBlockIds: [first, last],
            WalkAfterBlockId: first,
            BeforeCheckIn: departure ? null : choice,
            AfterCheckout: departure ? choice : null
        );
        if (departure)
        {
            (source with { BeforeCheckIn = choice }).IsValid().ShouldBeFalse();
            (walk with { Source = source, WalkDates = [input.StartDate] })
                .BindCalendar(plan, original.First.Option, original.Decisions)
                .IsError.ShouldBeTrue();
        }
        var request = (walk with { Source = source })
            .BindCalendar(plan, original.First.Option, original.Decisions)
            .Value;
        var result = Run(request);
        if (failure is not null)
        {
            result.First.Option.ShouldBeNull();
            result.First.Reasons.ShouldBe([failure]);
            return;
        }
        var option = result.First.Option.ShouldNotBeNull();
        (option.AfterCheckout is not null).ShouldBe(departure);
        (option.Morning is not null).ShouldBe(!departure);
        (option.AfterCheckout?.LeaveMinute ?? option.Morning!.LeaveMinute).ShouldBe(leave!.Value);
        // This fixture has a 30-minute visit plus 20 minutes in each direction.
        (option.AfterCheckout?.ReturnMinute ?? option.Morning!.ReturnMinute).ShouldBe(
            leave.Value + 70
        );
        if (departure)
        {
            option.Days[0].Stops.ShouldBeEmpty();
            option.Days[1].Stops.Single().Id.ShouldBe("p0");
            result.Decisions!.WalkDates.ShouldBe([input.EndDate]);
        }
        option.Hotel.CheckInAt.Hour.ShouldBe(14);
        result.Decisions!.HotelBlocks!.All(b => !b.WalkAfter).ShouldBeTrue();
        var changed = option with
        {
            Morning = option.Morning is { } morning
                ? morning with
                {
                    ReturnMinute = morning.ReturnMinute + 1,
                }
                : null,
            AfterCheckout = option.AfterCheckout is { } after
                ? after with
                {
                    AirportMinute = after.AirportMinute + 1,
                }
                : null,
        };
        PlanRevision
            .Build(
                plan,
                plan.TripId,
                plan.Title,
                AsOf,
                null,
                null,
                null,
                changed,
                source,
                result.Decisions,
                original.First.Option,
                original.Decisions
            )
            .IsError.ShouldBeTrue();
    }

    [Fact]
    public void Fixed_price_meeting_review_requires_the_saved_party()
    {
        var input = Input with { StartDate = new(2026, 10, 31), EndDate = new(2026, 11, 1) };
        var prior = Preview(FictionalOptionCatalogue.For("C", TripBrief.Create(input).Value), input)
            .Option.ShouldNotBeNull();
        var first = Guid.NewGuid();
        var second = Guid.NewGuid();
        var plan = TripPlan
            .Create(
                Guid.NewGuid(),
                OwnerIdentity.Create("https://example.test", Guid.NewGuid()).Value,
                "Weekend",
                input with
                {
                    Adults = 1,
                },
                AsOf,
                initialDay: new TripDayInput(
                    input.StartDate,
                    [
                        new(first, "First", null, "14:30", "15:30"),
                        new(second, "Second", null, "16:00", "18:00"),
                    ]
                )
            )
            .Value;
        var source = new RebuildSource(
            plan.TripId,
            "1",
            HotelBlockIds: [first, second],
            WalkAfterBlockId: first
        );
        var walk = new WalkRebuild("RT5", "H4", [], [], [], Source: source);
        walk.BindCalendar(plan, prior, new([], [], [])).IsError.ShouldBeFalse();
        var locked = walk with { Source = source with { Flexibility = new(second, 30, 15) } };
        locked
            .BindCalendar(plan, prior, new([], [], []))
            .FirstError.Code.ShouldBe("Trips.CalendarConflict");
    }

    [Fact]
    public void Flexible_start_respects_an_unmarked_later_entry_and_never_rounds_through_it()
    {
        var input = Input with { StartDate = new(2026, 10, 31), EndDate = new(2026, 11, 1) };
        var first = Guid.NewGuid();
        var last = Guid.NewGuid();
        var id = Guid.NewGuid();
        var owner = OwnerIdentity.Create("https://example.test", Guid.NewGuid()).Value;
        var brief = TripBrief.Create(input).Value;
        var catalogue = FictionalOptionCatalogue.For("C", brief);
        var ct = TestContext.Current.CancellationToken;
        var walk = new WalkRebuild(
            "RT5",
            "H4",
            ["p0"],
            Facts.Pois.Select(p => p.Id).Where(p => p != "p0").ToArray(),
            [input.StartDate]
        );
        RankedTripOptions Run(WalkRebuild request) =>
            OptionPlanner.Rank(brief, Facts, AsOf, catalogue, true, ct, request).Value;
        var original = Run(walk);
        var source = new RebuildSource(
            id,
            "1",
            HotelBlockIds: [first, last],
            WalkAfterBlockId: first,
            Flexibility: new(last, 120, 3)
        );
        WalkRebuild Bind(
            string busy,
            int? delay = null,
            string until = "23:59",
            int buffer = 3,
            WalkDecisions? saved = null,
            MeetingFlexibility? explore = null
        )
        {
            var day = new TripDayInput(
                input.StartDate,
                [
                    new(first, "Before", null, "14:30", "15:30"),
                    new(last, "Flexible", null, "16:00", "18:00"),
                    new(Guid.NewGuid(), "Other", null, busy, until),
                ]
            );
            var plan = TripPlan.Create(id, owner, "Weekend", input, AsOf, initialDay: day).Value;
            var request = walk with
            {
                Source = source with { Flexibility = explore ?? new(last, 120, buffer, delay) },
            };
            return request
                .BindCalendar(plan, original.First.Option, saved ?? original.Decisions)
                .Value;
        }
        // One 30-minute visit and two 20-minute journeys, unlike the real package.
        var exact = Run(Bind("18:44"));
        var advice = exact.Meeting.ShouldNotBeNull();
        advice.ShouldBe(new MeetingAdvice(930, 1000, 40, null, 43, null, 43, advice.Stops));
        advice.Stops.ShouldBe(exact.First.Option!.Days[0].Stops);
        exact.Decisions!.HotelBlocks![1].End.ShouldBe("18:43");
        Run(Bind("18:45")).Meeting!.SelectedDelay.ShouldBe(45);
        Run(Bind("18:44", 45)).First.Option.ShouldBeNull();
        Run(Bind("18:42")).Meeting!.BufferedDelay.ShouldBeNull();
        Run(Bind("18:39")).Meeting.ShouldBeNull();
        Run(Bind("18:39")).First.Option.ShouldBeNull();

        // The meeting can start at 17:00, but 16:40–17:00 is already occupied.
        var interrupted = Run(Bind("16:40", until: "17:00", buffer: 15));
        interrupted.Meeting!.MinimumDelay.ShouldBe(60);
        interrupted.Meeting.BufferedDelay.ShouldBe(75);
        interrupted.Meeting.SelectedDelay.ShouldBe(75);
        Run(Bind("16:40", 74, "17:00", 15)).First.Option.ShouldBeNull();
        Run(Bind("16:40", 75, "17:00", 15)).First.Option.ShouldNotBeNull();

        // An unmarked busy interval invalidates only the occupied part of the gap.
        var later = Run(Bind("15:45", until: "16:00"));
        later.Meeting!.LeaveMinute.ShouldBe(960);
        later.Meeting.ReturnMinute.ShouldBe(1030);
        later.Meeting.MinimumDelay.ShouldBe(70);
        later.Decisions!.HotelBlocks!.Count.ShouldBe(2);

        // A shorter meeting alone can be enough. An unmarked appointment
        // removes the rounded choice without removing the exact boundary.
        var shorter = new MeetingFlexibility(last, 15, 15, ExploreMinutes: 30);
        var precise = Run(Bind("14:00", until: "14:16", explore: shorter));
        precise.First.Option.ShouldBeNull();
        var alternative = precise.Alternatives!.Single();
        alternative.Shorter.ShouldBe(new ShorterMeeting(856, 860, 860, 30, 5));
        alternative.BufferMinutes.ShouldBe(15);
        alternative.Stops.Single().Id.ShouldBe("p0");
        var sameStart = shorter with { MaxDelayMinutes = 30 };
        var same = Run(Bind("14:00", until: "14:16", explore: sameStart)).Alternatives!.Single();
        same.Shorter!.StartMinute.ShouldBe(870);
        same.DelayMinutes.ShouldBe(25);
        same.BufferMinutes.ShouldBe(15);
        Run(Bind("16:12", until: "16:16", explore: sameStart)).Alternatives!.ShouldBeEmpty();
        Run(Bind("16:12", until: "16:15", explore: sameStart))
            .Alternatives!.Single()
            .BufferMinutes.ShouldBe(15);

        // The owner re-marked the same IDs after changing the workspace times.
        var marked = original.Decisions! with
        {
            HotelBlocks =
            [
                new(first, input.StartDate, "14:30", "15:25", true),
                new(last, input.StartDate, "17:00", "19:00", false),
            ],
        };
        Run(Bind("18:44", saved: marked)).Meeting!.MinimumDelay.ShouldBe(40);
        var stronger = original.Decisions! with
        {
            HotelBlocks = [new(first, input.StartDate, "14:30", "15:30", false)],
        };
        Run(Bind("18:44", saved: stronger)).Meeting!.LeaveMinute.ShouldBe(930);
        (walk with { Source = source })
            .BindCalendar(
                TripPlan.Create(id, owner, "Weekend", input, AsOf).Value,
                original.First.Option,
                original.Decisions
            )
            .IsError.ShouldBeTrue();
    }

    [Fact]
    public void Saved_walk_uses_a_middle_gap_with_both_transfers_and_respects_after_choice()
    {
        var input = Input with { StartDate = new(2026, 10, 31), EndDate = new(2026, 11, 1) };
        var first = Guid.NewGuid();
        var last = Guid.NewGuid();
        var id = Guid.NewGuid();
        var owner = OwnerIdentity.Create("https://example.test", Guid.NewGuid()).Value;
        var source = new RebuildSource(id, "1", HotelBlockIds: [last, first]);
        var request = new WalkRebuild(
            "RT5",
            "H4",
            ["p0"],
            ["p4"],
            [input.StartDate],
            new(input.EndDate, "10:30", "11:30", "call"),
            source
        );
        var ct = TestContext.Current.CancellationToken;
        var brief = TripBrief.Create(input).Value;
        var catalogue = FictionalOptionCatalogue.For("C", brief);

        WalkRebuild Bind(string until, string next)
        {
            var day = new TripDayInput(
                input.StartDate,
                [
                    new(last, "Last", null, next, "18:00"),
                    new(first, "First", "Private", "14:30", until),
                ]
            );
            var plan = TripPlan.Create(id, owner, "Weekend", input, AsOf, initialDay: day).Value;
            return request.BindCalendar(plan).Value;
        }
        TripOptionPreview Run(WalkRebuild walk) =>
            OptionPlanner.Rank(brief, Facts, AsOf, catalogue, true, ct, walk).Value.First;

        var exact = Bind("15:30", "16:40");
        var option = Run(exact).Option.ShouldNotBeNull();
        var day = option.Days[0];
        day.Stops.Single().Start.ShouldBe("15:50");
        day.Stops.Single().End.ShouldBe("16:20");
        day.WindowEnd.ShouldBe("16:20");
        Run(Bind("15:31", "16:40")).Reasons.ShouldBe(["noWalks"]);
        Run(Bind("15:30", "16:39")).Reasons.ShouldBe(["noWalks"]);
        Run(Bind("15:31", "15:30")).Reasons.ShouldBe(["calendarConflict"]);
        Run(exact with { FlightId = "RT6" }).Reasons.ShouldBe(["timeIncompatible"]);
        request = request with { Source = source with { WalkAfterBlockId = last }, WalkDates = [] };
        Run(Bind("15:30", "16:40")).Reasons.ShouldBe(["noWalks"]);
        OptionValidator
            .IsValid(
                brief,
                Facts,
                AsOf,
                catalogue.Flights[0],
                catalogue.Hotels[0],
                option,
                ct,
                Bind("15:31", "16:40")
            )
            .ShouldBeFalse();
    }

    private static DateTimeOffset Local(int day, int hour, int minute) =>
        new(2026, 10, day, hour, minute, 0, TimeSpan.FromHours(3));
}
