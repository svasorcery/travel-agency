using System.Net;
using System.Text;
using System.Text.Json;
using ErrorOr;
using Microsoft.Extensions.DependencyInjection;
using Shouldly;
using Travel.Modules.Trips.Application.Itineraries;
using Travel.Modules.Trips.Application.Options;
using Travel.Modules.Trips.Core;
using Travel.Modules.Trips.Core.Itineraries;
using Travel.Modules.Trips.Infrastructure.Itineraries;
using Xunit;

namespace Travel.Modules.Trips.Tests.Integration;

public sealed class TripOptionHttpTests
{
    private const string Path = "/api/trips/option-preview";
    private const string Comparison = "/api/trips/option-comparison";
    private const string Brief =
        """{"brief":{"destinationId":"saint-petersburg","originId":"moscow","startDate":"2026-10-28","endDate":"2026-10-30","adults":2,"currency":"RUB","totalBudget":null,"interests":["architecture"],"pace":"relaxed"}}""";
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Theory]
    [InlineData(false, true, true, "Testing", "spb-option")]
    [InlineData(true, false, true, "Testing", "spb-option")]
    [InlineData(true, true, false, "Testing", "spb-option")]
    [InlineData(true, true, true, "Testing", "other")]
    [InlineData(true, true, true, "Development", "spb-option")]
    [InlineData(true, true, true, "Production", "spb-option")]
    public async Task Disabled_routes_are_concealed_before_authentication(
        bool trips,
        bool walking,
        bool preview,
        string environment,
        string profile
    )
    {
        await using var fixture = await TripsHttpFixture.Start(
            enabled: trips,
            itinerary: walking,
            environment: environment,
            optionPreview: preview,
            optionProfile: profile,
            optionComparison: true,
            optionCatalogue: "A"
        );
        fixture.Client.DefaultRequestHeaders.Remove("X-Trips-Owner");
        using var discovery = await fixture.Client.GetAsync(Path + "/availability", Ct);
        using var post = await fixture.Client.PostAsync(Path, Body("malformed"), Ct);
        using var compare = await fixture.Client.PostAsync(Comparison, Body("malformed"), Ct);
        compare.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        using var rebuild = await fixture.Client.PostAsync(
            Comparison + "/rebuild",
            Body("malformed"),
            Ct
        );
        rebuild.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        discovery.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        post.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        fixture.Authentication.Calls.ShouldBe(0);
        fixture.App.Services.GetService<TripOptionService>().ShouldBeNull();
    }

    [Fact]
    public async Task Comparison_flag_is_separate_and_private_routes_require_a_single_owner()
    {
        await using var hidden = await TripsHttpFixture.Start(
            itinerary: true,
            environment: "Testing",
            optionPreview: true,
            optionProfile: "spb-option",
            optionCatalogue: "B"
        );
        hidden.Client.DefaultRequestHeaders.Remove("X-Trips-Owner");
        using var off = await hidden.Client.GetAsync(Comparison + "/availability", Ct);
        off.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        off.Headers.CacheControl!.NoStore.ShouldBeTrue();
        hidden.Authentication.Calls.ShouldBe(0);
        await using var active = await Start("B");
        using var metadata = JsonDocument.Parse(
            await active.Client.GetByteArrayAsync(Comparison + "/availability", Ct)
        );
        metadata.RootElement.GetProperty("profileId").GetString().ShouldBe("compare-spb-options");
        metadata.RootElement.GetProperty("catalogueVersion").GetString().ShouldBe("C");
        metadata
            .RootElement.GetProperty("asOfUtc")
            .GetDateTimeOffset()
            .ShouldBe(TripOptionScenario.HistoricalInstant);
        foreach (var conflicting in new[] { true, false })
        {
            if (conflicting)
                active.Client.DefaultRequestHeaders.Add(
                    "X-Trips-OtherSubject",
                    Guid.NewGuid().ToString()
                );
            else
            {
                active.Client.DefaultRequestHeaders.Remove("X-Trips-OtherSubject");
                active.Client.DefaultRequestHeaders.Remove("X-Trips-Owner");
            }
            using var get = await active.Client.GetAsync(Comparison + "/availability", Ct);
            using var post = await active.Client.PostAsync(Comparison, Body(Brief), Ct);
            foreach (var reply in new[] { get, post })
            {
                reply.StatusCode.ShouldBe(
                    conflicting ? HttpStatusCode.Forbidden : HttpStatusCode.Unauthorized
                );
                reply.Headers.CacheControl!.NoStore.ShouldBeTrue();
            }
        }
    }

    [Theory]
    [InlineData("Testing", HttpStatusCode.OK)]
    [InlineData("Development", HttpStatusCode.NotFound)]
    [InlineData("Production", HttpStatusCode.NotFound)]
    public async Task December_comparison_discovery_requires_the_test_profile(
        string environment,
        HttpStatusCode expected
    )
    {
        await using var fixture = await TripsHttpFixture.Start(
            itinerary: true,
            environment: environment,
            optionPreview: true,
            optionProfile: "spb-december-testing",
            optionComparison: true,
            optionCatalogue: "D"
        );
        using var response = await fixture.Client.GetAsync(Comparison + "/availability", Ct);
        response.StatusCode.ShouldBe(expected);
        if (expected != HttpStatusCode.OK)
            return;

        using var metadata = JsonDocument.Parse(await response.Content.ReadAsByteArrayAsync(Ct));
        metadata
            .RootElement.GetProperty("profileId")
            .GetString()
            .ShouldBe("compare-spb-december-2026");
        metadata.RootElement.GetProperty("dataMode").GetString().ShouldBe("captured");
        metadata.RootElement.GetProperty("catalogueVersion").GetString().ShouldBe("D");
        metadata.RootElement.GetProperty("startDate").GetString().ShouldBe("2026-12-15");
        metadata.RootElement.GetProperty("endDate").GetString().ShouldBe("2026-12-17");
    }

    [Fact]
    public async Task December_comparison_reserves_the_walks_from_and_back_to_the_hotel()
    {
        var root = new DirectoryInfo(AppContext.BaseDirectory);
        while (
            root is not null && !File.Exists(System.IO.Path.Combine(root.FullName, "Travel.slnx"))
        )
            root = root.Parent;
        var package = System.IO.Path.Combine(
            root.ShouldNotBeNull().FullName,
            "modules/trips/Travel.Modules.Trips.Infrastructure/Itineraries/Data/saint-petersburg-outdoor/2"
        );
        await using var fixture = await TripsHttpFixture.Start(
            itinerary: true,
            environment: "Testing",
            optionPreview: true,
            optionProfile: "spb-december-testing",
            optionComparison: true,
            optionCatalogue: "D",
            decemberPackageDirectory: package
        );
        var brief = Brief.Replace("2026-10-28", "2026-12-15").Replace("2026-10-30", "2026-12-17");
        using var response = await fixture.Client.PostAsync(Comparison, Body(brief), Ct);
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        using var json = JsonDocument.Parse(await response.Content.ReadAsByteArrayAsync(Ct));
        var items = json.RootElement.GetProperty("items");
        items.GetArrayLength().ShouldBe(2);
        var morning = items[0].GetProperty("preview").GetProperty("option");
        var days = morning.GetProperty("days");
        days[0].GetProperty("windowStart").GetString().ShouldBe("14:53");
        days[0].GetProperty("windowEnd").GetString().ShouldBe("17:05");
        days[0].GetProperty("stops")[0].GetProperty("start").GetString().ShouldBe("14:53");
        days[1].GetProperty("windowStart").GetString().ShouldBe("10:45");
        days[2].GetProperty("windowEnd").GetString().ShouldBe("11:35");
        morning.GetProperty("hotelToWalkMinutes").GetInt32().ShouldBe(53);
        morning.GetProperty("walkToHotelMinutes").GetInt32().ShouldBe(55);
        var evening = items[1].GetProperty("preview").GetProperty("option");
        evening
            .GetProperty("days")[0]
            .GetProperty("emptyReason")
            .GetString()
            .ShouldBe("noWalkingWindow");

        var withCall =
            brief[..^1]
            + """
                ,"walk":{"flightId":"evening-departure","hotelId":"nevsky-forum-deluxe","pinned":[],"excluded":[],"walkDates":[],"hotelEvent":{"date":"2026-12-17","start":"11:00","end":"12:00","kind":"call"}}}
                """;
        using var rebuilt = await fixture.Client.PostAsync(
            Comparison + "/rebuild",
            Body(withCall),
            Ct
        );
        rebuilt.StatusCode.ShouldBe(HttpStatusCode.OK);
        using var data = JsonDocument.Parse(await rebuilt.Content.ReadAsByteArrayAsync(Ct));
        var proposed = data
            .RootElement.GetProperty("items")[0]
            .GetProperty("preview")
            .GetProperty("option");
        var last = proposed.GetProperty("days")[2];
        proposed.GetProperty("walkToHotelMinutes").GetInt32().ShouldBe(44);
        last.GetProperty("windowEnd").GetString().ShouldBe("10:44");
        last.GetProperty("stops")[0].GetProperty("end").GetString().ShouldBe("10:36");
    }

    [Theory]
    [InlineData("A", "RT5")]
    [InlineData("B", "RT6")]
    public async Task Weekend_discovery_preview_and_comparison_agree_on_one_night(
        string version,
        string expectedFlight
    )
    {
        await using var fixture = await Start(version);
        using var discovery = JsonDocument.Parse(
            await fixture.Client.GetByteArrayAsync(Comparison + "/availability", Ct)
        );
        var metadata = discovery.RootElement;
        metadata.GetProperty("startDate").GetString().ShouldBe("2026-10-31");
        metadata.GetProperty("endDate").GetString().ShouldBe("2026-11-01");
        metadata.GetProperty("dataMode").GetString().ShouldBe("fictional");
        var weekend = Brief.Replace("2026-10-28", "2026-10-31").Replace("2026-10-30", "2026-11-01");
        using var preview = await fixture.Client.PostAsync(Path, Body(weekend), Ct);
        using var single = JsonDocument.Parse(await preview.Content.ReadAsByteArrayAsync(Ct));
        var option = single.RootElement.GetProperty("option");
        option.GetProperty("flight").GetProperty("id").GetString().ShouldBe(expectedFlight);
        option.GetProperty("hotel").GetProperty("nights").GetInt32().ShouldBe(1);

        using var response = await fixture.Client.PostAsync(Comparison, Body(weekend), Ct);
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        response.Headers.CacheControl!.NoStore.ShouldBeTrue();
        using var pair = JsonDocument.Parse(await response.Content.ReadAsByteArrayAsync(Ct));
        var items = pair.RootElement.GetProperty("items");
        items.GetArrayLength().ShouldBe(2);
        foreach (var item in items.EnumerateArray())
        {
            var card = item.GetProperty("preview").GetProperty("option");
            var days = card.GetProperty("days");
            days.GetArrayLength().ShouldBe(2);
            days[0].GetProperty("date").GetString().ShouldBe("2026-10-31");
            days[1].GetProperty("date").GetString().ShouldBe("2026-11-01");
            days[1].GetProperty("stops").GetArrayLength().ShouldBeGreaterThan(0);
        }

        using var adjacent = await fixture.Client.PostAsync(
            Comparison,
            Body(weekend.Replace("2026-11-01", "2026-11-02")),
            Ct
        );
        using var absent = JsonDocument.Parse(await adjacent.Content.ReadAsByteArrayAsync(Ct));
        absent.RootElement.GetProperty("outcome").GetString().ShouldBe("noMatch");
        absent.RootElement.GetProperty("items").GetArrayLength().ShouldBe(0);
    }

    [Fact]
    public async Task Rebuild_recalculates_the_exact_weekend_pair_and_rejects_conflicts_without_writes()
    {
        await using var fixture = await Start("B");
        const string url = Comparison + "/rebuild";
        var brief = Brief.Replace("2026-10-28", "2026-10-31").Replace("2026-10-30", "2026-11-01");
        var request =
            brief[..^1]
            + """
                ,"walk":{"flightId":"RT6","hotelId":"H4","pinned":["spb-general-staff","spb-pevchesky-bridge"],"excluded":["spb-green-bridge"],"walkDates":["2026-11-01"]}}
                """;
        using var success = await fixture.Client.PostAsync(url, Body(request), Ct);
        success.StatusCode.ShouldBe(HttpStatusCode.OK);
        success.Headers.CacheControl!.NoStore.ShouldBeTrue();
        using var result = JsonDocument.Parse(await success.Content.ReadAsByteArrayAsync(Ct));
        var item = result.RootElement.GetProperty("items").EnumerateArray().Single();
        var card = item.GetProperty("preview").GetProperty("option");
        card.GetProperty("flight").GetProperty("id").GetString().ShouldBe("RT6");
        card.GetProperty("price").GetProperty("knownSubtotal").GetString().ShouldBe("18000.00");
        var days = card.GetProperty("days");
        days[0].GetProperty("stops").GetArrayLength().ShouldBe(0);
        days[1]
            .GetProperty("stops")
            .EnumerateArray()
            .Select(s => s.GetProperty("id").GetString())
            .Order()
            .ShouldBe(["spb-general-staff", "spb-pevchesky-bridge"]);
        var excludeOnly = request.Replace("""["spb-general-staff","spb-pevchesky-bridge"]""", "[]");
        using var changed = await fixture.Client.PostAsync(url, Body(excludeOnly), Ct);
        changed.StatusCode.ShouldBe(HttpStatusCode.OK);
        using var changedJson = JsonDocument.Parse(await changed.Content.ReadAsByteArrayAsync(Ct));
        changedJson.RootElement.GetProperty("items").GetArrayLength().ShouldBe(1);
        changedJson.RootElement.GetRawText().ShouldNotContain("spb-green-bridge");
        foreach (
            var conflict in new[]
            {
                request.Replace("""["2026-11-01"]""", """["2026-10-31"]"""),
                request.Replace(
                    """["spb-general-staff","spb-pevchesky-bridge"]""",
                    """["spb-general-staff","spb-pevchesky-bridge","spb-stroganov-palace"]"""
                ),
                request.Replace("null", "\"17000\""),
            }
        )
        {
            using var failed = await fixture.Client.PostAsync(url, Body(conflict), Ct);
            failed.StatusCode.ShouldBe(HttpStatusCode.OK);
            using var none = JsonDocument.Parse(await failed.Content.ReadAsByteArrayAsync(Ct));
            none.RootElement.GetProperty("outcome").GetString().ShouldBe("noMatch");
            none.RootElement.GetProperty("items").GetArrayLength().ShouldBe(0);
        }
        foreach (
            var invalid in new[]
            {
                brief,
                request.Replace("spb-green-bridge", "spb-general-staff"),
                request.Replace("spb-green-bridge", "unknown"),
                request.Replace("RT6", "unknown"),
                request.Replace("walkDates", "text"),
                request.Replace("walkDates\":", "walkDates\":[],\"walkDates\":"),
                request.Replace("""["2026-11-01"]""", """["2026-11-02"]"""),
            }
        )
        {
            using var rejected = await fixture.Client.PostAsync(url, Body(invalid), Ct);
            rejected.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        }
        using var wrongRoute = await fixture.Client.PostAsync(Comparison, Body(request), Ct);
        wrongRoute.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        fixture.Store.Rows.ShouldBeEmpty();
        fixture.Client.DefaultRequestHeaders.Remove("X-Trips-Owner");
        using var anonymous = await fixture.Client.PostAsync(url, Body(request), Ct);
        anonymous.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Comparison_reads_one_walking_snapshot_only_for_an_in_scope_brief()
    {
        using var package = new CuratedSaintPetersburgFactsTests.Package();
        var source = new CountingEvidence(package.Source());
        await using var active = await Start(
            "B",
            configure: services =>
                services.AddSingleton(provider => new TripOptionService(
                    provider.GetRequiredService<TripOptionScenario>(),
                    source,
                    provider.GetRequiredService<ItineraryAdmissionGate>(),
                    () => false
                ))
        );
        using var unsupported = await active.Client.PostAsync(
            Comparison,
            Body(Brief.Replace("\"adults\":2", "\"adults\":3")),
            Ct
        );
        using var outside = JsonDocument.Parse(await unsupported.Content.ReadAsByteArrayAsync(Ct));
        outside.RootElement.GetProperty("outcome").GetString().ShouldBe("unsupported");
        outside.RootElement.GetProperty("reasons")[0].GetString().ShouldBe("groupUnsupported");
        outside.RootElement.GetProperty("items").GetArrayLength().ShouldBe(0);
        source.Calls.ShouldBe(0);
        using var response = await active.Client.PostAsync(Comparison, Body(Brief), Ct);
        using var pair = JsonDocument.Parse(await response.Content.ReadAsByteArrayAsync(Ct));
        pair.RootElement.GetProperty("items").GetArrayLength().ShouldBe(2);
        source.Calls.ShouldBe(1);
    }

    private sealed class CountingEvidence(IItineraryFactSource facts) : IItineraryFactSource
    {
        public int Calls { get; private set; }

        public Task<ErrorOr<ValidatedItineraryFacts>> ReadAsync(
            DestinationSelection destination,
            CancellationToken ct
        )
        {
            Calls++;
            return facts.ReadAsync(destination, ct);
        }
    }

    [Theory]
    [InlineData("A", "09:00")]
    [InlineData("B", "20:00")]
    public async Task Current_unsaved_brief_works_without_title_or_workspace_readiness(
        string version,
        string arrival
    )
    {
        await using var fixture = await Start(version);
        using var discovery = await fixture.Client.GetAsync(Path + "/availability", Ct);
        discovery.StatusCode.ShouldBe(HttpStatusCode.OK);
        using var metadata = JsonDocument.Parse(await discovery.Content.ReadAsByteArrayAsync(Ct));
        metadata.RootElement.GetProperty("profileId").GetString().ShouldBe("spb-option");
        metadata
            .RootElement.GetProperty("asOfUtc")
            .GetDateTimeOffset()
            .ShouldBe(TripOptionScenario.HistoricalInstant);
        using var response = await fixture.Client.PostAsync(Path, Body(Brief), Ct);
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        response.Headers.CacheControl!.NoStore.ShouldBeTrue();
        using var json = JsonDocument.Parse(await response.Content.ReadAsByteArrayAsync(Ct));
        json.RootElement.GetProperty("outcome").GetString().ShouldBe("option");
        var offer = json.RootElement.GetProperty("option");
        offer
            .GetProperty("flight")
            .GetProperty("outbound")
            .GetProperty("arrivesAt")
            .GetDateTimeOffset()
            .ToString("HH:mm")
            .ShouldBe(arrival);
        offer.GetProperty("price").GetProperty("knownSubtotal").GetString().ShouldBe("30000.00");
        fixture.Store.Rows.ShouldBeEmpty();

        using var unsupported = await fixture.Client.PostAsync(
            Path,
            Body(Brief.Replace("\"adults\":2", "\"adults\":3")),
            Ct
        );
        using var noMatch = await fixture.Client.PostAsync(
            Path,
            Body(Brief.Replace("10-28", "10-29")),
            Ct
        );
        foreach (
            var (result, outcome) in new[] { (unsupported, "unsupported"), (noMatch, "noMatch") }
        )
        {
            result.StatusCode.ShouldBe(HttpStatusCode.OK);
            using var payload = JsonDocument.Parse(await result.Content.ReadAsByteArrayAsync(Ct));
            payload.RootElement.GetProperty("outcome").GetString().ShouldBe(outcome);
        }
        fixture.Client.DefaultRequestHeaders.Remove("X-Trips-Owner");
        using var unauth = await fixture.Client.PostAsync(Path, Body(Brief), Ct);
        unauth.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        fixture.Store.Rows.ShouldBeEmpty();
    }

    [Theory]
    [InlineData(Path)]
    [InlineData(Comparison)]
    public async Task Strict_input_unknown_length_and_private_diagnostics(string path)
    {
        await using var fixture = await Start("A");
        foreach (
            var invalid in new[]
            {
                Brief.Replace("\"brief\":", "\"privateBodyMarker\":1,\"brief\":"),
                Brief.Replace("\"pace\":", "\"pace\":\"active\",\"pace\":"),
                Brief.Replace("\"relaxed\"", "123"),
                Brief.Replace("\"originId\":\"moscow\"", "\"originId\":null"),
                "{",
                "{}",
            }
        )
        {
            using var response = await fixture.Client.PostAsync(path, Body(invalid), Ct);
            response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        }
        using var forbiddenQuery = await fixture.Client.PostAsync(
            path + "?clock=privateQueryMarker",
            Body(Brief),
            Ct
        );
        forbiddenQuery.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        using var malformedGet = await fixture.Client.GetAsync(
            path + "/availability?variant=B",
            Ct
        );
        malformedGet.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        var boundary = Brief.PadRight(4096);
        using var exact = await fixture.Client.PostAsync(path, Body(boundary), Ct);
        exact.StatusCode.ShouldBe(HttpStatusCode.OK);
        using var tooLarge = await fixture.Client.PostAsync(path, Body(boundary + " "), Ct);
        tooLarge.StatusCode.ShouldBe(HttpStatusCode.RequestEntityTooLarge);
        using var stream = UnknownLengthBody.Json(boundary + " ");
        using var chunked = await fixture.Client.PostAsync(path, stream, Ct);
        chunked.StatusCode.ShouldBe(HttpStatusCode.RequestEntityTooLarge);
        var logs = string.Join(" ", fixture.Logs.Values);
        logs.ShouldNotContain("privateBodyMarker");
        logs.ShouldNotContain("privateQueryMarker");
        fixture.Store.Rows.ShouldBeEmpty();
    }

    [Theory]
    [InlineData("group", "groupUnsupported")]
    [InlineData("direction", "directionUnsupported")]
    [InlineData("length", "dateRangeUnsupported")]
    [InlineData("horizon", "horizonUnsupported")]
    public async Task Unsupported_brief_returns_reasons_without_opening_withdrawn_package(
        string field,
        string reason
    )
    {
        var input = field switch
        {
            "group" => Brief.Replace("\"adults\":2", "\"adults\":3"),
            "direction" => Brief.Replace("\"originId\":\"moscow\"", "\"originId\":\"kaliningrad\""),
            "length" => Brief.Replace("10-30", "10-28"),
            "horizon" => Brief.Replace("10-28", "11-28").Replace("10-30", "11-30"),
            _ => throw new ArgumentOutOfRangeException(nameof(field)),
        };
        var source = new BlockingEvidence { FailImmediately = true };
        await using var fixture = await Start(
            "A",
            withdrawn: true,
            configure: services =>
                services.AddSingleton(provider => new TripOptionService(
                    provider.GetRequiredService<TripOptionScenario>(),
                    source,
                    provider.GetRequiredService<ItineraryAdmissionGate>(),
                    () => true
                ))
        );
        using var post = await fixture.Client.PostAsync(Path, Body(input), Ct);
        post.StatusCode.ShouldBe(HttpStatusCode.OK);
        using var json = JsonDocument.Parse(await post.Content.ReadAsByteArrayAsync(Ct));
        var root = json.RootElement;
        root.GetProperty("outcome").GetString().ShouldBe("unsupported");
        root.GetProperty("reasons").EnumerateArray().Single().GetString().ShouldBe(reason);
        root.GetProperty("option").ValueKind.ShouldBe(JsonValueKind.Null);
        root.GetProperty("datasetHash")
            .GetString()
            .ShouldBe(
                Travel.Modules.Trips.Api.Contracts.TripsItineraryProtocol.SaintPetersburgHash
            );
        source.Calls.ShouldBe(0);
    }

    [Theory]
    [InlineData(Path)]
    [InlineData(Comparison)]
    public async Task Discovery_independent_of_withdrawn_source_and_preview_fails_closed(
        string path
    )
    {
        await using var fixture = await Start("A", withdrawn: true);
        using var get = await fixture.Client.GetAsync(path + "/availability", Ct);
        get.StatusCode.ShouldBe(HttpStatusCode.OK);
        using var post = await fixture.Client.PostAsync(path, Body(Brief), Ct);
        post.StatusCode.ShouldBe(HttpStatusCode.ServiceUnavailable);
        fixture.Store.Rows.ShouldBeEmpty();
    }

    [Theory]
    [InlineData(Path, Comparison)]
    [InlineData(Comparison, Path)]
    public async Task Concurrent_requests_share_two_slots_cancellation_and_real_deadline_release_them(
        string firstPath,
        string secondPath
    )
    {
        var slow = new BlockingEvidence();
        await using var fixture = await Start(
            "A",
            configure: s =>
                s.AddSingleton(p => new TripOptionService(
                    p.GetRequiredService<TripOptionScenario>(),
                    slow,
                    p.GetRequiredService<ItineraryAdmissionGate>(),
                    () => false
                ))
        );
        using var cancel = CancellationTokenSource.CreateLinkedTokenSource(Ct);
        using var content1 = Body(Brief);
        using var content2 = Body(Brief);
        var first = fixture.Client.PostAsync(firstPath, content1, cancel.Token);
        var second = fixture.Client.PostAsync(secondPath, content2, Ct);
        await slow.BothEntered.Task.WaitAsync(TimeSpan.FromSeconds(5), Ct);
        using var outside = await fixture.Client.PostAsync(
            Comparison,
            Body(Brief.Replace("\"adults\":2", "\"adults\":3")),
            Ct
        );
        outside.StatusCode.ShouldBe(HttpStatusCode.OK);
        slow.Calls.ShouldBe(2);
        using var busy = await fixture.Client.PostAsync(Comparison, Body(Brief), Ct);
        busy.StatusCode.ShouldBe(HttpStatusCode.TooManyRequests);
        await cancel.CancelAsync();
        await Should.ThrowAsync<OperationCanceledException>(async () => await first);
        using var timedOut = await second;
        timedOut.StatusCode.ShouldBe(HttpStatusCode.GatewayTimeout);
        slow.FailImmediately = true;
        using var after = await fixture.Client.PostAsync(Path, Body(Brief), Ct);
        after.StatusCode.ShouldBe(HttpStatusCode.ServiceUnavailable);
        slow.Calls.ShouldBe(3);
        fixture.Store.Rows.ShouldBeEmpty();
    }

    [Theory]
    [InlineData("2026-11-24T04:08:52Z", false)]
    [InlineData("2026-10-27T12:00:00Z", true)]
    public async Task Expired_or_altered_package_returns_unavailable_for_an_in_scope_brief(
        string instant,
        bool alterPackage
    )
    {
        using var package = new CuratedSaintPetersburgFactsTests.Package();
        if (alterPackage)
            package.Mutate("saint-petersburg-v1.json", payload => payload["datasetId"] = "changed");
        var scenario = new TripOptionScenario("A", DateTimeOffset.Parse(instant));
        await using var fixture = await Start(
            "A",
            configure: services =>
            {
                var source = new CuratedItineraryFacts(
                    package.Directory,
                    scenario,
                    expectedRelease: CuratedItineraryRelease.ReviewedSaintPetersburgV1
                );
                services.AddSingleton(scenario);
                services.AddSingleton(provider => new TripOptionService(
                    scenario,
                    source,
                    provider.GetRequiredService<ItineraryAdmissionGate>(),
                    () => false
                ));
            }
        );
        var inScope = alterPackage
            ? Brief
            : Brief.Replace("10-28", "11-25").Replace("10-30", "11-27");
        using var response = await fixture.Client.PostAsync(Path, Body(inScope), Ct);
        response.StatusCode.ShouldBe(HttpStatusCode.ServiceUnavailable);
        fixture.Store.Rows.ShouldBeEmpty();
    }

    private sealed class BlockingEvidence : IItineraryFactSource
    {
        private int calls;
        public int Calls => calls;
        public TaskCompletionSource BothEntered { get; } =
            new(TaskCreationOptions.RunContinuationsAsynchronously);
        public bool FailImmediately { get; set; }

        public async Task<ErrorOr<ValidatedItineraryFacts>> ReadAsync(
            DestinationSelection destination,
            CancellationToken cancellationToken = default
        )
        {
            if (Interlocked.Increment(ref calls) == 2)
                BothEntered.TrySetResult();
            if (!FailImmediately)
                await Task.Delay(Timeout.InfiniteTimeSpan, cancellationToken);
            return Error.Failure("Trips.ItineraryUnavailable", "No test data.");
        }
    }

    private sealed class UnknownLengthBody(string text) : HttpContent
    {
        protected override Task SerializeToStreamAsync(Stream stream, TransportContext? context) =>
            stream.WriteAsync(Encoding.UTF8.GetBytes(text)).AsTask();

        protected override bool TryComputeLength(out long length)
        {
            length = 0;
            return false;
        }

        public static UnknownLengthBody Json(string text)
        {
            var content = new UnknownLengthBody(text);
            content.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue(
                "application/json"
            );
            return content;
        }
    }

    private static Task<TripsHttpFixture> Start(
        string version,
        bool withdrawn = false,
        Action<IServiceCollection>? configure = null
    ) =>
        TripsHttpFixture.Start(
            ready: false,
            itinerary: true,
            environment: "Testing",
            optionPreview: true,
            optionComparison: true,
            optionProfile: "spb-option",
            optionCatalogue: version,
            withdrawn: withdrawn,
            configure: configure
        );

    private static StringContent Body(string text) => new(text, Encoding.UTF8, "application/json");
}
