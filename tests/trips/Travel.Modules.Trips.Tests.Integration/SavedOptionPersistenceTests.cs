using System.Data.Common;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using ErrorOr;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Shouldly;
using Travel.Modules.Trips.Application;
using Travel.Modules.Trips.Application.HotelLinks;
using Travel.Modules.Trips.Application.SavedOptions;
using Travel.Modules.Trips.Core;
using Travel.Modules.Trips.Core.Options;
using Travel.Modules.Trips.Infrastructure.Persistence;
using Travel.Modules.Trips.Infrastructure.Privacy;
using Travel.Modules.Trips.Infrastructure.Readiness;
using Travel.Shared.TestInfrastructure;
using Xunit;

namespace Travel.Modules.Trips.Tests.Integration;

public sealed class SavedOptionPostgres : IntegrationTestBase
{
    private readonly TripsTestRing ring = new();
    internal TripHotelLinkProtector HotelLinks => new(ring.Provider);
    private TripsHttpFixture? http;
    private IInterceptor activeInterceptor = null!;

    internal async Task<TripsHttpFixture> Http(IInterceptor interceptor)
    {
        activeInterceptor = interceptor;
        return http ??= await TripsHttpFixture.Start(
            environment: "Testing",
            itinerary: true,
            optionPreview: true,
            optionComparison: true,
            optionProfile: "spb-option",
            optionCatalogue: "B",
            saveOptions: true,
            configure: services =>
            {
                services.AddScoped(_ => Db(activeInterceptor));
                services.AddScoped<ITripPlanStore, TripPlanStore>();
                services.AddScoped<ISavedOptionStore, TripPlanStore>();
                services.AddSingleton(ring.Provider);
                services.AddSingleton<ITripPlanProtector>(ring.Protector);
                services.AddSingleton<ISavedOptionProtection>(
                    new SavedOptionProtection(ring.Provider)
                );
                services.AddSingleton(TimeProvider.System);
                services.AddScoped<SavedOptionService>();
            }
        );
    }

    protected override async ValueTask OnDisposingAsync()
    {
        try
        {
            if (http is not null)
                await http.DisposeAsync();
        }
        finally
        {
            ring.Dispose();
        }
    }

    internal TripsDbContext Db(params IInterceptor[] interceptors)
    {
        var options = new DbContextOptionsBuilder<TripsDbContext>().UseNpgsql(ConnectionString);
        TripsDbContextConfiguration.Configure(options);
        options.AddInterceptors(interceptors);
        return new(options.Options);
    }

    protected override async ValueTask OnInitializedAsync()
    {
        await using var db = Db();
        await db.Database.MigrateAsync(TestContext.Current.CancellationToken);
    }
}

[Collection("TripsPostgreSql")]
[Trait("Category", "Integration")]
public sealed class SavedOptionPersistenceTests(SavedOptionPostgres postgres)
    : IClassFixture<SavedOptionPostgres>,
        IAsyncLifetime
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;
    private static OwnerIdentity Owner =>
        OwnerIdentity.Create(TripsHttpFixture.Issuer, TripsHttpFixture.Owner).Value;
    private static readonly OwnerIdentity Other = OwnerIdentity
        .Create(Owner.Issuer, Guid.NewGuid())
        .Value;
    private readonly Guid selected = Guid.NewGuid();
    private readonly Guid ordinary = Guid.NewGuid();
    private readonly HashSet<Guid> seeded = [];

    public async ValueTask InitializeAsync()
    {
        await using var db = Db();
        // This serial collection owns the entire disposable database for this class.
        await db.SavedOptionReceipts.ExecuteDeleteAsync(Ct);
        await db.Plans.ExecuteDeleteAsync(Ct);
        for (int i = 0; i < 99; i++)
        {
            var id = Guid.NewGuid();
            seeded.Add(id);
            db.Plans.Add(
                new TripPlanEntity
                {
                    TripId = id,
                    OwnerIssuer = Owner.Issuer,
                    OwnerSubject = Owner.Subject,
                    Revision = 1,
                    CreatedAt = DateTimeOffset.UnixEpoch,
                    UpdatedAt = DateTimeOffset.UnixEpoch,
                    ProtectedPayload = "fictional-plan",
                }
            );
        }
        await db.SaveChangesAsync(Ct);
    }

    public ValueTask DisposeAsync() => ValueTask.CompletedTask;

    private TripsDbContext Db(params IInterceptor[] interceptors) => postgres.Db(interceptors);

    private static TripPlanRecord Plan(Guid id, OwnerIdentity owner) =>
        new(id, owner, 1, DateTimeOffset.UnixEpoch, DateTimeOffset.UnixEpoch, "fictional-plan");

    private Task<ErrorOr<SavedOptionWrite>> Save(
        TripPlanStore store,
        DateTimeOffset expiresAt,
        bool allowFirst = true
    ) =>
        store.TrySaveAsync(
            Owner,
            selected,
            expiresAt,
            _ =>
                allowFirst
                    ? Task.FromResult<ErrorOr<NewSavedOption>>(
                        new NewSavedOption(Plan(selected, Owner), "fictional-option")
                    )
                    : throw new Xunit.Sdk.XunitException("Replay reached first-write preparation."),
            Ct
        );

    [Theory]
    [InlineData(true, true, false)]
    [InlineData(false, true, false)]
    [InlineData(true, false, false)]
    [InlineData(true, false, true)]
    [InlineData(true, true, true)]
    public async Task Last_slot_is_atomic_with_a_blocked_waiter(
        bool firstSelection,
        bool waitingSelection,
        bool rollback
    )
    {
        var gate = new CommitGate(rollback);
        var fixture = await postgres.Http(gate);
        var brief = new
        {
            destinationId = "saint-petersburg",
            originId = "moscow",
            startDate = "2026-10-28",
            endDate = "2026-10-30",
            adults = 2,
            currency = "RUB",
            totalBudget = (string?)null,
            interests = new[] { "architecture" },
            pace = "relaxed",
        };
        using var previewRequest = new HttpRequestMessage(
            HttpMethod.Post,
            "/api/trips/option-preview"
        )
        {
            Content = JsonContent.Create(new { brief }),
        };
        previewRequest.Headers.Add("X-Trips-Option-Save", "1");
        using var preview = await fixture.Client.SendAsync(previewRequest, Ct);
        preview.StatusCode.ShouldBe(HttpStatusCode.OK);
        using var offered = JsonDocument.Parse(await preview.Content.ReadAsByteArrayAsync(Ct));
        var selection = offered.RootElement.GetProperty("selection");
        var selectionId = selection.GetProperty("tripId").GetGuid();
        var token = selection.GetProperty("selectionToken").GetString();
        Task<HttpResponseMessage> Send(bool option) =>
            option
                ? fixture.Client.PostAsJsonAsync(
                    "/api/trips/saved-options",
                    new { selectionToken = token },
                    Ct
                )
                : fixture.Client.PostAsJsonAsync(
                    "/api/trips",
                    new { title = "Fictional manual plan", brief },
                    Ct
                );
        await using var observer = Db();
        var first = Send(firstSelection);
        if (
            await Task.WhenAny(first, gate.Arrived.Task.WaitAsync(TimeSpan.FromSeconds(30), Ct))
            == first
        )
            throw new Xunit.Sdk.XunitException(
                $"Holder returned HTTP {(int)(await first).StatusCode} before commit."
            );
        await gate.Arrived.Task.WaitAsync(TimeSpan.FromSeconds(1), Ct);
        var second = Send(waitingSelection);
        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(Ct);
            timeout.CancelAfter(TimeSpan.FromSeconds(20));
            while (
                !await observer
                    .Database.SqlQuery<bool>(
                        $"SELECT EXISTS (SELECT FROM pg_locks WHERE database=(SELECT oid FROM pg_database WHERE datname=current_database()) AND locktype='advisory' AND NOT granted AND cardinality(pg_blocking_pids(pid))>0) AS \"Value\""
                    )
                    .SingleAsync(timeout.Token)
            )
                await Task.Delay(20, timeout.Token);
            (await observer.Plans.CountAsync(Ct)).ShouldBe(99);
            (await observer.SavedOptionReceipts.CountAsync(Ct)).ShouldBe(0);
            using var otherRequest = new HttpRequestMessage(HttpMethod.Post, "/api/trips")
            {
                Content = JsonContent.Create(new { title = "Fictional independent plan", brief }),
            };
            otherRequest.Headers.Add("X-Trips-Owner", Other.Subject.ToString());
            using var other = await fixture.Client.SendAsync(otherRequest, Ct);
            other.StatusCode.ShouldBe(HttpStatusCode.Created);
        }
        finally
        {
            gate.Release.TrySetResult();
        }
        using var firstResult = await first;
        using var waitingResult = await second;
        firstResult.StatusCode.ShouldBe(
            rollback ? HttpStatusCode.ServiceUnavailable : HttpStatusCode.Created
        );
        var same = firstSelection && waitingSelection;
        waitingResult.StatusCode.ShouldBe(
            rollback ? HttpStatusCode.Created
            : same ? HttpStatusCode.OK
            : HttpStatusCode.Conflict
        );
        using var winning = JsonDocument.Parse(
            await (rollback ? waitingResult : firstResult).Content.ReadAsByteArrayAsync(Ct)
        );
        var winnerId = winning.RootElement.GetProperty("tripId").GetGuid();
        var winnerIsSelection = rollback ? waitingSelection : firstSelection;
        if (winnerIsSelection)
            winnerId.ShouldBe(selectionId);
        else
            winnerId.ShouldNotBe(selectionId);
        using var competing = JsonDocument.Parse(
            await waitingResult.Content.ReadAsByteArrayAsync(Ct)
        );
        if (!rollback && same)
            competing.RootElement.GetProperty("tripId").GetGuid().ShouldBe(selectionId);
        if (!rollback && !same)
            competing
                .RootElement.GetProperty("code")
                .GetString()
                .ShouldBe("Trips.CapacityExceeded");
        using var retry = await Send(true);
        retry.StatusCode.ShouldBe(winnerIsSelection ? HttpStatusCode.OK : HttpStatusCode.Conflict);
        using var retried = JsonDocument.Parse(await retry.Content.ReadAsByteArrayAsync(Ct));
        if (winnerIsSelection)
            retried.RootElement.GetProperty("tripId").GetGuid().ShouldBe(selectionId);
        else
            retried.RootElement.GetProperty("code").GetString().ShouldBe("Trips.CapacityExceeded");
        var rows = await observer
            .Plans.AsNoTracking()
            .Where(x => x.OwnerSubject == Owner.Subject)
            .ToArrayAsync(Ct);
        rows.Length.ShouldBe(100);
        rows.Select(x => x.TripId).ToHashSet().SetEquals(seeded.Append(winnerId)).ShouldBeTrue();
        rows.All(x => x.Revision == 1).ShouldBeTrue();
        rows.Where(x => x.ProtectedOption != null)
            .Select(x => x.TripId)
            .ShouldBe(winnerIsSelection ? [selectionId] : Array.Empty<Guid>());
        (await observer.SavedOptionReceipts.Select(x => x.TripId).ToArrayAsync(Ct)).ShouldBe(
            winnerIsSelection ? [selectionId] : Array.Empty<Guid>()
        );
        (await observer.Plans.CountAsync(x => x.OwnerSubject == Other.Subject, Ct)).ShouldBe(1);
        if (same && !rollback)
            await EditAndReplay(fixture.Client, selectionId, token!, brief);
    }

    [Theory]
    [InlineData(false, false, false)]
    [InlineData(true, false, false)]
    [InlineData(true, true, false)]
    [InlineData(true, true, true)]
    [InlineData(true, true, true, "late")]
    [InlineData(true, true, true, "bridge")]
    [InlineData(true, true, true, "shorter")]
    [InlineData(true, true, true, "room")]
    [InlineData(true, true, false, "room", false, "18:21")]
    [InlineData(true, true, false, "room", false, "18:22")]
    [InlineData(true, true, false, "room", false, "18:30")]
    [InlineData(true, true, true, "hotel")]
    [InlineData(true, true, false, "carry")]
    [InlineData(true, true, true, "hotel", true)]
    [InlineData(true, true, false, "carry", true)]
    public async Task Saved_rebuild_copies_or_replaces_once_and_refuses_a_stale_source(
        bool calendar,
        bool flexible,
        bool callEdited,
        string? compromise = null,
        bool departure = false,
        string meetingEnd = "18:00"
    )
    {
        var evening = compromise == "room";
        var hotelWalk = compromise is "hotel" or "carry";
        var scheduleName = departure ? "afterCheckout" : "morning";
        var callStart = callEdited ? "11:00" : "10:30";
        var callEnd = callEdited ? "11:45" : "11:30";
        await using var db = Db();
        await db.Plans.ExecuteDeleteAsync(Ct);
        var gate = new CommitGate(false);
        gate.Release.SetResult();
        var fixture = await postgres.Http(gate);
        var client = fixture.Client;
        const string rebuild = "/api/trips/option-comparison/rebuild";
        const string save = "/api/trips/saved-options";
        var brief = new TripBriefInput(
            "saint-petersburg",
            "moscow",
            new(2026, 10, 31),
            new(2026, 11, 1),
            2,
            "RUB",
            null,
            ["architecture"],
            "relaxed"
        );
        const string arch = "spb-general-staff";
        const string bridge = "spb-pevchesky-bridge";
        string[] pins = [arch, bridge];
        async Task<JsonElement> Proposal(
            string flight,
            string start,
            string end,
            object? origin = null,
            HttpStatusCode expected = HttpStatusCode.OK,
            bool saturday = false
        )
        {
            var walk = new Dictionary<string, object>
            {
                ["flightId"] = flight,
                ["hotelId"] = "H4",
                ["pinned"] = pins,
                ["excluded"] = new[] { "spb-green-bridge" },
                ["walkDates"] = saturday ? new[] { "2026-10-31" } : Array.Empty<string>(),
                ["hotelEvent"] = new
                {
                    date = "2026-11-01",
                    start,
                    end,
                    kind = "call",
                },
            };
            if (origin is not null)
                walk.Add("source", origin);
            using var response = await client.PostAsJsonAsync(rebuild, new { brief, walk }, Ct);
            response.StatusCode.ShouldBe(expected);
            using var parsed = JsonDocument.Parse(await response.Content.ReadAsByteArrayAsync(Ct));
            return parsed.RootElement.Clone();
        }
        async Task<JsonElement> History(Guid id)
        {
            using var response = JsonDocument.Parse(
                await client.GetByteArrayAsync($"/api/trips/{id}/saved-option", Ct)
            );
            return response.RootElement.GetProperty("savedOption").Clone();
        }
        var original = (
            flexible
                ? await Proposal("RT5", "10:30", "11:30")
                : await Proposal("RT6", "10:00", "10:30")
        )
            .GetProperty("items")[0]
            .GetProperty("selection");
        var id = original.GetProperty("tripId").GetGuid();
        using var created = await client.PostAsJsonAsync(
            save,
            new
            {
                selectionToken = original.GetProperty("selectionToken").GetString(),
                title = "Выходные",
                expenseEstimates = new { meals = "650.00" },
            },
            Ct
        );
        created.StatusCode.ShouldBe(HttpStatusCode.Created);
        var initial = await History(id);
        initial.GetProperty("decisions").GetProperty("pinned").GetArrayLength().ShouldBe(2);
        initial
            .GetProperty("decisions")
            .GetProperty("excluded")[0]
            .GetProperty("id")
            .GetString()
            .ShouldBe("spb-green-bridge");
        var eventBlockId = initial.GetProperty("eventBlockId").GetGuid();
        object source = new
        {
            tripId = id,
            revision = "1",
            eventBlockId,
        };
        var meeting = Guid.NewGuid();
        var next = Guid.NewGuid();
        if (calendar)
        {
            var untimed = Guid.NewGuid();
            var days = new[]
            {
                new TripDayInput(
                    brief.StartDate,
                    [
                        new(
                            meeting,
                            "Запись",
                            "Ручная заметка",
                            compromise == "late" ? "15:45" : "14:30",
                            compromise == "late" ? "16:45" : "15:30",
                            new("350.00", "RUB")
                        ),
                        new(
                            next,
                            "Вторая встреча",
                            "Папка",
                            compromise == "late" ? "17:15"
                                : flexible ? "16:00"
                                : "17:00",
                            compromise == "late" ? "19:15" : meetingEnd,
                            new("90.00", "RUB")
                        ),
                        new(untimed, "В гостинице", "Без времени"),
                    ]
                ),
                new TripDayInput(
                    brief.EndDate,
                    [
                        new(
                            eventBlockId,
                            "Созвон в гостинице",
                            "Наушники",
                            flexible ? callStart : "10:00",
                            flexible ? callEnd : "10:30"
                        ),
                    ]
                ),
            };
            using var update = new HttpRequestMessage(HttpMethod.Put, $"/api/trips/{id}")
            {
                Content = JsonContent.Create(
                    new
                    {
                        title = "Выходные",
                        brief,
                        days,
                    }
                ),
            };
            update.Headers.Add("If-Match", "\"1\"");
            using var modified = await client.SendAsync(update, Ct);
            modified.StatusCode.ShouldBe(HttpStatusCode.OK);
            await Proposal("RT5", "10:30", "11:30", source, HttpStatusCode.PreconditionFailed);
            object Mark(params Guid[] ids) =>
                new
                {
                    tripId = id,
                    revision = "2",
                    eventBlockId,
                    hotelBlockIds = ids,
                };
            foreach (
                var bad in new[]
                {
                    Mark(),
                    Mark(meeting, meeting),
                    Mark(eventBlockId),
                    Mark(untimed),
                    Mark(Guid.NewGuid()),
                }
            )
                await Proposal("RT5", "10:30", "11:30", bad, HttpStatusCode.BadRequest);
            var unmarked = await Proposal(
                "RT5",
                "10:30",
                "11:30",
                new
                {
                    tripId = id,
                    revision = "2",
                    eventBlockId,
                }
            );
            if (compromise == "late")
                unmarked.GetProperty("outcome").GetString().ShouldBe("options");
            else
                unmarked.GetProperty("reasons")[0].GetString().ShouldBe("calendarConflict");
            var impossible = await Proposal(
                "RT5",
                "10:30",
                "11:30",
                new
                {
                    tripId = id,
                    revision = "2",
                    eventBlockId,
                    hotelBlockIds = new[] { next, meeting },
                    walkAfterBlockId = next,
                }
            );
            impossible.GetProperty("reasons")[0].GetString().ShouldBe("noWalks");
            impossible.GetProperty("items").GetArrayLength().ShouldBe(0);
            source = new
            {
                tripId = id,
                revision = "2",
                eventBlockId,
                hotelBlockIds = new[] { next, meeting },
                walkAfterBlockId = meeting,
            };
        }
        (await Proposal("RT6", "10:30", "11:30", source))
            .GetProperty("outcome")
            .GetString()
            .ShouldBe("noMatch");
        if (evening)
        {
            var choice = new HotelWalkRequest(next, 15, "room", true);
            var proposed = new
            {
                tripId = id,
                revision = "2",
                eventBlockId,
                hotelBlockIds = new[] { next, meeting },
                walkAfterBlockId = meeting,
                evening = choice,
            };
            await Proposal(
                "RT5",
                callStart,
                callEnd,
                proposed with
                {
                    evening = choice with { Baggage = "carry" },
                },
                HttpStatusCode.BadRequest
            );
            await Proposal(
                "RT5",
                callStart,
                callEnd,
                proposed with
                {
                    evening = choice with { ReplaceWalkAfter = false },
                },
                HttpStatusCode.BadRequest
            );
            var result = await Proposal("RT5", callStart, callEnd, proposed);
            if (string.CompareOrdinal(meetingEnd, "18:21") > 0)
            {
                result.GetProperty("items").GetArrayLength().ShouldBe(0);
                result.GetProperty("reasons")[0].GetString().ShouldBe("noWalks");
                return;
            }
            var preview = result
                .GetProperty("items")[0]
                .GetProperty("preview")
                .Deserialize<TripOptionPreview>(JsonSerializerOptions.Web)!;
            var missing = preview with { Option = preview.Option! with { Evening = null } };
            fixture
                .App.Services.GetRequiredService<ISavedOptionProtection>()
                .Issue(Owner, brief, missing, DateTimeOffset.UtcNow)
                .IsError.ShouldBeTrue();
            source = proposed;
        }
        else if (hotelWalk)
        {
            Dictionary<string, object> Visit(
                string baggage,
                bool replace = true,
                int buffer = 15
            ) =>
                new()
                {
                    ["tripId"] = id,
                    ["revision"] = "2",
                    ["eventBlockId"] = eventBlockId,
                    ["hotelBlockIds"] = new[] { next, meeting },
                    ["walkAfterBlockId"] = meeting,
                    [departure ? "afterCheckout" : "beforeCheckIn"] = new HotelWalkRequest(
                        next,
                        buffer,
                        baggage,
                        replace
                    ),
                };
            if (departure)
            {
                var both = Visit("hotel");
                both.Add("beforeCheckIn", both["afterCheckout"]);
                await Proposal("RT5", callStart, callEnd, both, HttpStatusCode.BadRequest);
            }
            await Proposal("RT5", callStart, callEnd, Visit("paid"), HttpStatusCode.BadRequest);
            await Proposal(
                "RT5",
                callStart,
                callEnd,
                Visit("carry", false),
                HttpStatusCode.BadRequest
            );
            await Proposal("RT6", callStart, callEnd, Visit("hotel"), HttpStatusCode.Conflict);
            await Proposal("RT5", "10:00", "10:30", Visit("carry"), HttpStatusCode.Conflict);
            var estimate = (
                await Proposal("RT5", callStart, callEnd, Visit("estimate"))
            ).GetProperty("items")[0];
            estimate.GetProperty("selection").ValueKind.ShouldBe(JsonValueKind.Null);
            estimate
                .GetProperty("preview")
                .GetProperty("option")
                .GetProperty(scheduleName)
                .GetProperty("returnMinute")
                .GetInt32()
                .ShouldBe(departure ? 819 : 729);
            var preview = estimate
                .GetProperty("preview")
                .Deserialize<TripOptionPreview>(JsonSerializerOptions.Web)!;
            var missingDecision = preview with
            {
                Option = preview.Option! with { Morning = null, AfterCheckout = null },
            };
            fixture
                .App.Services.GetRequiredService<ISavedOptionProtection>()
                .Issue(Owner, brief, missingDecision, DateTimeOffset.UtcNow)
                .IsError.ShouldBeTrue();
            var tooTight = await Proposal("RT5", callStart, callEnd, Visit("carry", buffer: 31));
            tooTight.GetProperty("reasons")[0].GetString().ShouldBe("meetingBuffer");
            tooTight.GetProperty("items").GetArrayLength().ShouldBe(0);
            source = Visit(compromise!);
        }
        else if (flexible)
        {
            object Flexible(object flexibility) =>
                new
                {
                    tripId = id,
                    revision = "2",
                    eventBlockId,
                    hotelBlockIds = new[] { next, meeting },
                    walkAfterBlockId = meeting,
                    flexibility,
                };
            object Shift(int max, int buffer, int? delay = null) =>
                Flexible(new MeetingFlexibility(next, max, buffer, delay));
            async Task<JsonElement> Check(int max, int buffer, int? delay = null) =>
                await Proposal("RT5", callStart, callEnd, Shift(max, buffer, delay));
            foreach (
                var invalid in new object[]
                {
                    new MeetingFlexibility(meeting, 90, 15),
                    new MeetingFlexibility(Guid.NewGuid(), 90, 15),
                    new MeetingFlexibility(next, -1, 0),
                    new MeetingFlexibility(next, 30, 0, 31),
                    new
                    {
                        blockId = next,
                        maxDelayMinutes = 90,
                        bufferMinutes = 15,
                        extra = 1,
                    },
                }
            )
                await Proposal(
                    "RT5",
                    "10:30",
                    "11:30",
                    Flexible(invalid),
                    HttpStatusCode.BadRequest
                );
            await Proposal("RT6", "10:30", "11:30", Shift(90, 15), HttpStatusCode.Conflict);
            await Proposal("RT5", "10:00", "10:30", Shift(90, 15), HttpStatusCode.Conflict);
            if (compromise == "late")
            {
                var response = await Proposal(
                    "RT5",
                    callStart,
                    callEnd,
                    Flexible(new MeetingFlexibility(next, 30, 15, ExploreMinutes: 30))
                );
                response.TryGetProperty("meeting", out _).ShouldBeFalse();
                response.GetProperty("items").GetArrayLength().ShouldBe(0);
                var choices = response.GetProperty("alternatives").EnumerateArray().ToArray();
                choices.Length.ShouldBe(3);
                choices.Count(a => a.GetProperty("stops").GetArrayLength() == 1).ShouldBe(2);
                choices.All(a => a.GetProperty("returnMinute").GetInt32() <= 1065).ShouldBeTrue();
                var half = choices.Single(a => a.GetProperty("stops").GetArrayLength() == 2);
                half.GetProperty("shorter").GetProperty("latestStart").GetInt32().ShouldBe(936);
                (await db.Plans.CountAsync(Ct)).ShouldBe(1);
                return;
            }
            var limited = await Check(30, 15);
            limited.GetProperty("items").GetArrayLength().ShouldBe(0);
            var advice = limited.GetProperty("meeting");
            advice.GetProperty("leaveMinute").GetInt32().ShouldBe(930);
            advice.GetProperty("returnMinute").GetInt32().ShouldBe(1014);
            advice.GetProperty("minimumDelay").GetInt32().ShouldBe(54);
            advice.GetProperty("quarterDelay").GetInt32().ShouldBe(60);
            advice.GetProperty("bufferedDelay").GetInt32().ShouldBe(69);
            advice.GetProperty("suggestedDelay").GetInt32().ShouldBe(75);
            var proposedStops = advice.GetProperty("stops");
            proposedStops.GetArrayLength().ShouldBe(2);
            proposedStops[0].GetProperty("start").GetString().ShouldBe("15:50");
            proposedStops[1].GetProperty("end").GetString().ShouldBe("16:34");
            foreach (
                var item in new[]
                {
                    await Check(53, 0),
                    await Check(68, 15),
                    await Check(90, 15, 68),
                }
            )
                item.GetProperty("items").GetArrayLength().ShouldBe(0);
            foreach (
                var (max, buffer, selected) in new[]
                {
                    (54, 0, 54),
                    (69, 15, 69),
                    (74, 15, 69),
                    (75, 15, 75),
                    (90, 15, 75),
                }
            )
            {
                var response = await Check(max, buffer);
                response
                    .GetProperty("meeting")
                    .GetProperty("selectedDelay")
                    .GetInt32()
                    .ShouldBe(selected);
                response.GetProperty("items").GetArrayLength().ShouldBe(1);
                JsonElement
                    .DeepEquals(
                        proposedStops,
                        response
                            .GetProperty("items")[0]
                            .GetProperty("preview")
                            .GetProperty("option")
                            .GetProperty("days")[0]
                            .GetProperty("stops")
                    )
                    .ShouldBeTrue();
            }
            source = Shift(90, 15, 75);
            if (compromise is not null)
            {
                async Task<JsonElement> Try(
                    MeetingFlexibility choice,
                    HttpStatusCode expected = HttpStatusCode.OK
                ) => await Proposal("RT5", callStart, callEnd, Flexible(choice), expected);
                var explore = new MeetingFlexibility(next, 30, 15, ExploreMinutes: 30);
                // A higher cap is not a request to move the meeting by the full amount.
                // With a 50-minute allowance the original programme still needs 69.
                var moreRoom = await Try(explore with { MaxDelayMinutes = 50 });
                var adjustable = moreRoom.GetProperty("alternatives").EnumerateArray().ToArray();
                adjustable.Length.ShouldBe(3);
                foreach (var candidate in adjustable)
                {
                    var dropped = candidate.GetProperty("releasedPin").GetString();
                    var expectedDelay =
                        dropped == arch ? 40
                        : dropped == bridge ? 45
                        : 39;
                    candidate.GetProperty("delayMinutes").GetInt32().ShouldBe(expectedDelay);
                    candidate.GetProperty("bufferMinutes").GetInt32().ShouldBe(15);
                }
                var conflict = await Try(explore);
                conflict.GetProperty("items").GetArrayLength().ShouldBe(0);
                var choices = conflict.GetProperty("alternatives").EnumerateArray().ToArray();
                choices.Length.ShouldBe(3);
                foreach (
                    var (drop, keep, back, free) in new[]
                    {
                        (arch, bridge, 985, 5),
                        (bridge, arch, 990, 0),
                    }
                )
                {
                    var item = choices.Single(a =>
                        a.GetProperty("releasedPin").GetString() == drop
                    );
                    item.GetProperty("stops").GetArrayLength().ShouldBe(1);
                    item.GetProperty("stops")[0].GetProperty("id").GetString().ShouldBe(keep);
                    item.GetProperty("leaveMinute").GetInt32().ShouldBe(930);
                    item.GetProperty("returnMinute").GetInt32().ShouldBe(back);
                    item.GetProperty("bufferMinutes").GetInt32().ShouldBe(free);
                    var single = new MeetingFlexibility(next, 30, free, 30, ReleasedPin: drop);
                    await Try(single, HttpStatusCode.Conflict);
                    pins = [keep];
                    await Try(single with { ReleasedPin = null }, HttpStatusCode.Conflict);
                    (await Try(single with { BufferMinutes = free + 1 }))
                        .GetProperty("items")
                        .GetArrayLength()
                        .ShouldBe(0);
                    (await Try(single)).GetProperty("items").GetArrayLength().ShouldBe(1);
                    pins = [arch, bridge];
                }
                var both = choices.Single(a =>
                    a.GetProperty("releasedPin").ValueKind == JsonValueKind.Null
                );
                var shorter = both.GetProperty("shorter");
                shorter.GetProperty("earliestStart").GetInt32().ShouldBe(840);
                shorter.GetProperty("latestStart").GetInt32().ShouldBe(861);
                shorter.GetProperty("startMinute").GetInt32().ShouldBe(855);
                shorter.GetProperty("originalStartBuffer").GetInt32().ShouldBe(6);
                both.GetProperty("leaveMinute").GetInt32().ShouldBe(885);
                both.GetProperty("returnMinute").GetInt32().ShouldBe(969);
                both.GetProperty("bufferMinutes").GetInt32().ShouldBe(21);
                var chosen = new MeetingFlexibility(
                    next,
                    30,
                    15,
                    30,
                    FirstStartMinute: 855,
                    FirstDurationMinutes: 30
                );
                await Try(chosen with { FirstStartMinute = null }, HttpStatusCode.BadRequest);
                await Try(chosen with { FirstDurationMinutes = null }, HttpStatusCode.BadRequest);
                await Try(chosen with { ReleasedPin = arch }, HttpStatusCode.BadRequest);
                await Try(chosen with { ExploreMinutes = 30 }, HttpStatusCode.BadRequest);
                await Try(chosen with { FirstStartMinute = 839 }, HttpStatusCode.Conflict);
                await Try(chosen with { FirstDurationMinutes = 60 }, HttpStatusCode.Conflict);
                foreach (var at in new[] { 840, 861, 862, 870 })
                    (await Try(chosen with { FirstStartMinute = at }))
                        .GetProperty("items")
                        .GetArrayLength()
                        .ShouldBe(at <= 861 ? 1 : 0);
                source = Flexible(chosen);
                if (compromise == "bridge")
                {
                    pins = [bridge];
                    source = Flexible(new MeetingFlexibility(next, 30, 5, 30, ReleasedPin: arch));
                }
            }
        }
        async Task<JsonElement> SelectMorning() =>
            (await Proposal("RT5", callStart, callEnd, source))
                .GetProperty("items")[0]
                .GetProperty("selection");
        var copy = await SelectMorning();
        var apply = await SelectMorning();
        var stale = await SelectMorning();
        (await db.Plans.CountAsync(Ct)).ShouldBe(1);
        async Task<HttpStatusCode> Commit(
            JsonElement item,
            string revisionAction,
            bool foreign = false
        )
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, save)
            {
                Content = JsonContent.Create(
                    new
                    {
                        selectionToken = item.GetProperty("selectionToken").GetString(),
                        revisionAction,
                    }
                ),
            };
            if (foreign)
                request.Headers.Add("X-Trips-Owner", Guid.NewGuid().ToString());
            using var response = await client.SendAsync(request, Ct);
            if (response.IsSuccessStatusCode)
            {
                using var result = JsonDocument.Parse(
                    await response.Content.ReadAsByteArrayAsync(Ct)
                );
                result
                    .RootElement.GetProperty("tripId")
                    .GetGuid()
                    .ShouldBe(
                        revisionAction == "apply" ? id : item.GetProperty("tripId").GetGuid()
                    );
            }
            return response.StatusCode;
        }
        // A reservation can be linked after the proposal was issued. The pending
        // copy must still be rejected, then remain usable after the last detach.
        async Task SetHotelLink(long revision, Guid? reservation)
        {
            var next = new TripHotelLinkBinding(Owner, id, revision + 1);
            var payload = postgres.HotelLinks.Protect(reservation, next).Value;
            var links = new TripHotelLinkStore(db);
            var result = await links.CommitAsync(new(Owner, id, revision), new(next, payload), Ct);
            result.IsError.ShouldBeFalse();
        }
        await SetHotelLink(0, Guid.NewGuid());
        var blocked = await Proposal("RT5", "10:30", "11:30", source, HttpStatusCode.Conflict);
        blocked.GetProperty("code").GetString().ShouldBe("Trips.LinkedPlan");
        (await Commit(copy, "copy")).ShouldBe(HttpStatusCode.Conflict);
        (await db.Plans.CountAsync(Ct)).ShouldBe(1);
        (await db.SavedOptionReceipts.CountAsync(Ct)).ShouldBe(1);
        await SetHotelLink(1, null);
        (await Proposal("RT5", callStart, callEnd, source))
            .GetProperty("outcome")
            .GetString()
            .ShouldBe("options");
        (await Commit(copy, "copy", true)).ShouldBe(HttpStatusCode.Conflict);
        (await Commit(copy, "copy")).ShouldBe(HttpStatusCode.Created);
        (await Commit(copy, "copy")).ShouldBe(HttpStatusCode.OK);
        (await Commit(copy, "apply")).ShouldBe(HttpStatusCode.Conflict);
        JsonElement.DeepEquals(initial, await History(id)).ShouldBeTrue();
        (await Commit(apply, "apply")).ShouldBe(HttpStatusCode.Created);
        (await Commit(apply, "apply")).ShouldBe(HttpStatusCode.OK);
        (await Commit(stale, "apply")).ShouldBe(HttpStatusCode.PreconditionFailed);
        (await db.Plans.CountAsync(Ct)).ShouldBe(3);
        (await db.SavedOptionReceipts.CountAsync(Ct)).ShouldBe(3);
        if (evening && meetingEnd == "18:00")
        {
            // The saved walk-after mark now names the second meeting. Recheck
            // this pair, then explicitly reconsider walking after the first.
            async Task<JsonElement> Again(string field, object choice) =>
                await Proposal(
                    "RT5",
                    callStart,
                    callEnd,
                    new Dictionary<string, object>
                    {
                        ["tripId"] = id,
                        ["revision"] = "3",
                        ["eventBlockId"] = eventBlockId,
                        ["hotelBlockIds"] = new[] { meeting, next },
                        ["walkAfterBlockId"] = meeting,
                        [field] = choice,
                    },
                    saturday: true
                );
            var visit = new HotelWalkRequest(next, 15, "room", true);
            var recheck = await Again("evening", visit);
            recheck
                .GetProperty("items")[0]
                .GetProperty("preview")
                .GetProperty("option")
                .GetProperty("evening")
                .GetProperty("returnMinute")
                .GetInt32()
                .ShouldBe(1179);
            var retry = await Again(
                "flexibility",
                new MeetingFlexibility(next, 30, 15, ExploreMinutes: 30)
            );
            retry.GetProperty("alternatives").GetArrayLength().ShouldBe(3);
            var morning = await Again("beforeCheckIn", visit with { Baggage = "carry" });
            morning
                .GetProperty("items")[0]
                .GetProperty("preview")
                .GetProperty("option")
                .GetProperty("morning")
                .GetProperty("returnMinute")
                .GetInt32()
                .ShouldBe(714);
            (await db.Plans.CountAsync(Ct)).ShouldBe(3);
        }
        var previous = await History(apply.GetProperty("tripId").GetGuid());
        JsonElement
            .DeepEquals(previous.GetProperty("preview"), initial.GetProperty("preview"))
            .ShouldBeTrue();
        foreach (var trip in new[] { id, copy.GetProperty("tripId").GetGuid() })
        {
            var result = await History(trip);
            result
                .GetProperty("preview")
                .GetProperty("option")
                .GetProperty("flight")
                .GetProperty("id")
                .GetString()
                .ShouldBe("RT5");
            result.GetProperty("eventBlockId").GetGuid().ShouldBe(eventBlockId);
            using var detail = await client.GetAsync($"/api/trips/{trip}", Ct);
            detail.Headers.ETag!.Tag.ShouldBe(
                trip == id ? (calendar ? "\"3\"" : "\"2\"") : "\"1\""
            );
            using var record = JsonDocument.Parse(await detail.Content.ReadAsByteArrayAsync(Ct));
            if (calendar)
            {
                var marks = result.GetProperty("decisions").GetProperty("hotelBlocks");
                marks.GetArrayLength().ShouldBe(2);
                marks[0].GetProperty("walkAfter").GetBoolean().ShouldBe(!hotelWalk && !evening);
                marks[1].GetProperty("walkAfter").GetBoolean().ShouldBe(evening);
                if (evening)
                {
                    var timing = result
                        .GetProperty("preview")
                        .GetProperty("option")
                        .GetProperty("evening");
                    timing
                        .GetProperty("leaveMinute")
                        .GetInt32()
                        .ShouldBe(meetingEnd == "18:21" ? 1116 : 1095);
                    timing
                        .GetProperty("returnMinute")
                        .GetInt32()
                        .ShouldBe(meetingEnd == "18:21" ? 1200 : 1179);
                }
                var programmeDays = result
                    .GetProperty("preview")
                    .GetProperty("option")
                    .GetProperty("days");
                if (departure)
                {
                    programmeDays[0].GetProperty("stops").GetArrayLength().ShouldBe(0);
                    result
                        .GetProperty("decisions")
                        .GetProperty("walkDates")[0]
                        .GetString()
                        .ShouldBe("2026-11-01");
                }
                var stops = programmeDays[departure ? 1 : 0].GetProperty("stops");
                var shortFirst = compromise == "shorter";
                var one = compromise == "bridge";
                if (hotelWalk)
                {
                    var schedule = result
                        .GetProperty("preview")
                        .GetProperty("option")
                        .GetProperty(scheduleName);
                    var hotel = compromise == "hotel";
                    schedule.GetProperty("baggage").GetString().ShouldBe(compromise);
                    if (departure)
                    {
                        schedule.GetProperty("airportMinute").GetInt32().ShouldBe(900);
                        schedule.GetProperty("leaveMinute").GetInt32().ShouldBe(hotel ? 735 : 720);
                        schedule.GetProperty("returnMinute").GetInt32().ShouldBe(hotel ? 819 : 804);
                        if (hotel)
                            schedule.GetProperty("pickupMinute").GetInt32().ShouldBe(875);
                    }
                    else
                    {
                        schedule.GetProperty("arrivalMinute").GetInt32().ShouldBe(630);
                        schedule.GetProperty("leaveMinute").GetInt32().ShouldBe(hotel ? 645 : 630);
                        schedule.GetProperty("returnMinute").GetInt32().ShouldBe(hotel ? 729 : 714);
                    }
                    schedule.GetProperty("bufferMinutes").GetInt32().ShouldBe(30);
                    schedule
                        .GetProperty("pickupMinute")
                        .ValueKind.ShouldBe(hotel ? JsonValueKind.Number : JsonValueKind.Null);
                    stops[0].GetProperty("id").GetString().ShouldBe(arch);
                    stops[1].GetProperty("id").GetString().ShouldBe(bridge);
                }
                var (start, end) = compromise switch
                {
                    "room" when meetingEnd == "18:21" => ("18:56", "19:40"),
                    "room" => ("18:35", "19:19"),
                    "hotel" when departure => ("12:35", "13:19"),
                    "carry" when departure => ("12:20", "13:04"),
                    "hotel" => ("11:05", "11:49"),
                    "carry" => ("10:50", "11:34"),
                    "shorter" => ("15:05", "15:49"),
                    "bridge" => ("15:50", "16:05"),
                    _ => ("15:50", "16:34"),
                };
                stops.GetArrayLength().ShouldBe(one ? 1 : 2);
                stops[0].GetProperty("start").GetString().ShouldBe(start);
                stops[one ? 0 : 1].GetProperty("end").GetString().ShouldBe(end);
                result
                    .GetProperty("decisions")
                    .GetProperty("pinned")
                    .GetArrayLength()
                    .ShouldBe(one ? 1 : 2);
                result
                    .GetProperty("decisions")
                    .GetProperty("excluded")
                    .GetArrayLength()
                    .ShouldBe(1);
                var blocks = record.RootElement.GetProperty("days")[0].GetProperty("blocks");
                blocks.GetArrayLength().ShouldBe(3);
                if (flexible)
                {
                    var (secondStart, secondEnd) = compromise switch
                    {
                        "room" => ("16:00", meetingEnd),
                        "hotel" or "carry" => ("16:00", "18:00"),
                        null => ("17:15", "19:15"),
                        _ => ("16:30", "18:30"),
                    };
                    marks[0]
                        .GetProperty("start")
                        .GetString()
                        .ShouldBe(shortFirst ? "14:15" : "14:30");
                    marks[0]
                        .GetProperty("end")
                        .GetString()
                        .ShouldBe(shortFirst ? "14:45" : "15:30");
                    blocks[0]
                        .GetProperty("startTime")
                        .GetString()
                        .ShouldBe(shortFirst ? "14:15" : "14:30");
                    blocks[0]
                        .GetProperty("endTime")
                        .GetString()
                        .ShouldBe(shortFirst ? "14:45" : "15:30");
                    marks[1].GetProperty("start").GetString().ShouldBe(secondStart);
                    marks[1].GetProperty("end").GetString().ShouldBe(secondEnd);
                    blocks[1].GetProperty("blockId").GetGuid().ShouldBe(next);
                    blocks[1].GetProperty("title").GetString().ShouldBe("Вторая встреча");
                    blocks[1].GetProperty("startTime").GetString().ShouldBe(secondStart);
                    blocks[1].GetProperty("endTime").GetString().ShouldBe(secondEnd);
                    blocks[1].GetProperty("note").GetString().ShouldBe("Папка");
                    blocks[1]
                        .GetProperty("estimate")
                        .GetProperty("amount")
                        .GetString()
                        .ShouldBe("90.00");
                    if (callEdited || departure)
                    {
                        var programme = result.GetProperty("preview").GetProperty("option");
                        programme
                            .GetProperty("hotelEvent")
                            .GetProperty("start")
                            .GetString()
                            .ShouldBe(callStart);
                        programme
                            .GetProperty("hotelEvent")
                            .GetProperty("end")
                            .GetString()
                            .ShouldBe(callEnd);
                        programme
                            .GetProperty("days")[1]
                            .GetProperty("stops")
                            .GetArrayLength()
                            .ShouldBe(departure ? 2 : 0);
                    }
                    else
                        JsonElement
                            .DeepEquals(
                                initial
                                    .GetProperty("preview")
                                    .GetProperty("option")
                                    .GetProperty("days")[1],
                                result
                                    .GetProperty("preview")
                                    .GetProperty("option")
                                    .GetProperty("days")[1]
                            )
                            .ShouldBeTrue();
                }
                blocks[0].GetProperty("blockId").GetGuid().ShouldBe(meeting);
                blocks[0].GetProperty("note").GetString().ShouldBe("Ручная заметка");
                blocks[0]
                    .GetProperty("estimate")
                    .GetProperty("amount")
                    .GetString()
                    .ShouldBe("350.00");
            }
            record
                .RootElement.GetProperty("days")[1]
                .GetProperty("blocks")
                .EnumerateArray()
                .Single()
                .GetProperty("startTime")
                .GetString()
                .ShouldBe(callStart);
        }
    }

    [Fact]
    public async Task Only_the_evening_selection_commits_and_it_replays_at_full_capacity()
    {
        var gate = new CommitGate(false);
        gate.Release.SetResult();
        var fixture = await postgres.Http(gate);
        var client = fixture.Client;
        var brief = new TripBriefInput(
            "saint-petersburg",
            "moscow",
            new(2026, 10, 28),
            new(2026, 10, 30),
            2,
            "RUB",
            null,
            ["architecture"],
            "relaxed"
        );
        using var compare = await client.PostAsJsonAsync(
            "/api/trips/option-comparison",
            new { brief },
            Ct
        );
        compare.EnsureSuccessStatusCode();
        using var result = JsonDocument.Parse(await compare.Content.ReadAsByteArrayAsync(Ct));
        var items = result.RootElement.GetProperty("items").EnumerateArray().ToArray();
        items.Length.ShouldBe(2);
        var sibling = items[0].GetProperty("selection").GetProperty("tripId").GetGuid();
        var selection = items[1].GetProperty("selection");
        var id = selection.GetProperty("tripId").GetGuid();
        id.ShouldNotBe(sibling);
        var token = selection.GetProperty("selectionToken").GetString()!;
        var preview = items[1].GetProperty("preview");
        var evening = preview.Deserialize<TripOptionPreview>(JsonSerializerOptions.Web)!;
        evening.Option!.Flight.Outbound.ArrivesAt.Hour.ShouldBe(20);
        var expired = fixture
            .App.Services.GetRequiredService<ISavedOptionProtection>()
            .Issue(Owner, brief, evening, DateTimeOffset.UtcNow.AddHours(-1))
            .Value;
        async Task<HttpStatusCode> SaveToken(string value)
        {
            using var save = await client.PostAsJsonAsync(
                "/api/trips/saved-options",
                new { selectionToken = value },
                Ct
            );
            return save.StatusCode;
        }
        await using var db = Db();
        (await SaveToken(expired.SelectionToken)).ShouldBe(HttpStatusCode.Conflict);
        (await db.Plans.CountAsync(Ct)).ShouldBe(99);
        (await db.SavedOptionReceipts.CountAsync(Ct)).ShouldBe(0);
        (await SaveToken(token)).ShouldBe(HttpStatusCode.Created);
        (await SaveToken(token)).ShouldBe(HttpStatusCode.OK);
        (await db.Plans.CountAsync(Ct)).ShouldBe(100);
        var row = await db.Plans.SingleAsync(p => p.ProtectedOption != null, Ct);
        row.TripId.ShouldBe(id);
        row.Revision.ShouldBe(1);
        (await db.SavedOptionReceipts.Select(r => r.TripId).ToArrayAsync(Ct)).ShouldBe([id]);
        using var history = JsonDocument.Parse(
            await client.GetByteArrayAsync($"/api/trips/{id}/saved-option", Ct)
        );
        JsonElement
            .DeepEquals(
                history.RootElement.GetProperty("savedOption").GetProperty("preview"),
                preview
            )
            .ShouldBeTrue();
        using var missing = await client.GetAsync($"/api/trips/{sibling}", Ct);
        missing.StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    private static async Task EditAndReplay(HttpClient client, Guid id, string token, object brief)
    {
        var path = $"/api/trips/{id}";
        var history = await client.GetByteArrayAsync(path + "/saved-option", Ct);
        var days = new[]
        {
            new
            {
                date = "2026-10-28",
                blocks = new object[]
                {
                    new
                    {
                        blockId = Guid.NewGuid(),
                        title = "Fictional evening",
                        note = "Manual note",
                        startTime = "21:30",
                        endTime = "22:00",
                        estimate = new { amount = "450.00", currency = "RUB" },
                    },
                },
            },
            new { date = "2026-10-29", blocks = Array.Empty<object>() },
            new { date = "2026-10-30", blocks = Array.Empty<object>() },
        };
        using var update = new HttpRequestMessage(HttpMethod.Put, path)
        {
            Content = JsonContent.Create(
                new
                {
                    title = "Fictional edited trip",
                    brief,
                    days,
                }
            ),
        };
        update.Headers.Add("If-Match", "\"1\"");
        using var edited = await client.SendAsync(update, Ct);
        edited.StatusCode.ShouldBe(HttpStatusCode.OK);
        edited.Headers.ETag!.Tag.ShouldBe("\"2\"");
        using var detail = JsonDocument.Parse(await edited.Content.ReadAsByteArrayAsync(Ct));
        detail.RootElement.GetProperty("knownUserEstimateSubtotal").GetString().ShouldBe("450.00");
        using var replay = await client.PostAsJsonAsync(
            "/api/trips/saved-options",
            new { selectionToken = token, title = "Fictional retry" },
            Ct
        );
        replay.StatusCode.ShouldBe(HttpStatusCode.OK);
        using var location = JsonDocument.Parse(await replay.Content.ReadAsByteArrayAsync(Ct));
        location.RootElement.GetProperty("tripId").GetGuid().ShouldBe(id);
        using var reopened = await client.GetAsync(path, Ct);
        reopened.StatusCode.ShouldBe(HttpStatusCode.OK);
        reopened.Headers.ETag!.Tag.ShouldBe("\"2\"");
        using var actual = JsonDocument.Parse(await reopened.Content.ReadAsByteArrayAsync(Ct));
        JsonElement.DeepEquals(actual.RootElement, detail.RootElement).ShouldBeTrue();
        (await client.GetByteArrayAsync(path + "/saved-option", Ct))
            .AsSpan()
            .SequenceEqual(history)
            .ShouldBeTrue();
    }

    [Fact]
    public async Task Replay_of_an_edited_plan_survives_expiry_and_cleanup_but_never_resurrects_a_delete()
    {
        await using var db = Db();
        var store = new TripPlanStore(db);
        var expires = await WallTime(db) + TimeSpan.FromSeconds(2);
        (await Save(store, expires)).Value.Created.ShouldBeTrue();
        var changed = Plan(selected, Owner) with
        {
            Revision = 2,
            ProtectedPayload = "fictional-edited",
        };
        (await store.TryReplaceAsync(1, changed, Ct)).IsError.ShouldBeFalse();
        await WaitUntil(db, expires);
        (await Save(store, expires, allowFirst: false)).Value.ShouldBe(
            new SavedOptionWrite(selected, false)
        );
        (await store.PruneExpiredReceiptsAsync(Ct)).ShouldBe(1);
        (await Save(store, expires, allowFirst: false)).Value.ShouldBe(
            new SavedOptionWrite(selected, false)
        );
        (await store.LoadAsync(Owner, selected, Ct)).Value.ShouldBe(changed);
        (
            await ((ISavedOptionStore)store).LoadAsync(Owner, selected, Ct)
        ).Value.ProtectedOption.ShouldBe("fictional-option");
        (await store.TryDeleteAsync(Owner, selected, 2, Ct)).IsError.ShouldBeFalse();
        (await Save(store, expires, allowFirst: false)).FirstError.ShouldBe(
            TripErrors.SelectionUnavailable
        );
    }

    [Fact]
    public async Task A_receipt_blocks_recreation_before_pruning_and_postgres_wall_time_blocks_it_afterwards()
    {
        await using var db = Db();
        var store = new TripPlanStore(db);
        var expires = await WallTime(db) + TimeSpan.FromSeconds(2);
        (await Save(store, expires)).Value.Created.ShouldBeTrue();
        (await store.TryDeleteAsync(Owner, selected, 1, Ct)).IsError.ShouldBeFalse();
        (await Save(store, expires, allowFirst: false)).FirstError.ShouldBe(
            TripErrors.SelectionUnavailable
        );
        (await store.PruneExpiredReceiptsAsync(Ct)).ShouldBe(0);
        await WaitUntil(db, expires);
        (await store.PruneExpiredReceiptsAsync(Ct)).ShouldBe(1);
        (await Save(store, expires, allowFirst: false)).FirstError.ShouldBe(
            TripErrors.SelectionUnavailable
        );
        (await db.Plans.CountAsync(Ct)).ShouldBe(99);
        (await db.SavedOptionReceipts.CountAsync(Ct)).ShouldBe(0);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Admission_after_wait_uses_database_wall_time_and_resolves_committed_replay_first(
        bool previouslyCommitted
    )
    {
        await using var observer = Db();
        await using var waiter = Db();
        var pid = await Pid(waiter);
        var expires = await WallTime(observer) + TimeSpan.FromSeconds(3);
        if (previouslyCommitted)
            (await Save(new TripPlanStore(observer), expires)).Value.Created.ShouldBeTrue();
        var gate = new CommitGate(false);
        await using var holder = Db(gate);
        // At full capacity the ordinary writer cannot reach COMMIT, so free one
        // ordinary slot while retaining the saved plan for the replay variant.
        if (previouslyCommitted)
            (
                await new TripPlanStore(observer).TryDeleteAsync(Owner, seeded.First(), 1, Ct)
            ).IsError.ShouldBeFalse();
        var first = new TripPlanStore(holder).TryCreateAsync(Plan(ordinary, Owner), 100, Ct);
        await gate.Arrived.Task.WaitAsync(TimeSpan.FromSeconds(15), Ct);
        var waiting = Save(new TripPlanStore(waiter), expires, allowFirst: false);
        try
        {
            await ObserveBlocked(observer, pid);
            (await WallTime(observer) < expires).ShouldBeTrue();
            await WaitUntil(observer, expires);
        }
        finally
        {
            gate.Release.TrySetResult();
        }
        (await first).IsError.ShouldBeFalse();
        var outcome = await waiting;
        if (previouslyCommitted)
            outcome.Value.ShouldBe(new SavedOptionWrite(selected, false));
        else
            outcome.FirstError.ShouldBe(TripErrors.SelectionUnavailable);
        (await observer.Plans.CountAsync(Ct)).ShouldBe(100);
        (await observer.SavedOptionReceipts.CountAsync(Ct)).ShouldBe(previouslyCommitted ? 1 : 0);
    }

    [Fact]
    public async Task Null_absence_and_foreign_rows_are_distinct_from_unreadable_envelopes()
    {
        await using var db = Db();
        ISavedOptionStore store = new TripPlanStore(db);
        var id = seeded.First();
        (await store.LoadAsync(Owner, id, Ct)).Value.ProtectedOption.ShouldBeNull();
        (await store.LoadAsync(Other, id, Ct)).FirstError.ShouldBe(TripErrors.NotFound);
        (await store.LoadAsync(Owner, Guid.NewGuid(), Ct)).FirstError.ShouldBe(TripErrors.NotFound);
        var exact = new string('я', NewSavedOption.MaximumEnvelopeBytes / 2);
        await db
            .Plans.Where(x => x.TripId == id)
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.ProtectedOption, exact), Ct);
        var atLimit = await store.LoadAsync(Owner, id, Ct);
        atLimit.IsError.ShouldBeFalse();
        (atLimit.Value.ProtectedOption == exact).ShouldBeTrue();
        foreach (
            var corrupt in new[]
            {
                "",
                new string('я', NewSavedOption.MaximumEnvelopeBytes / 2 + 1),
            }
        )
        {
            await db
                .Plans.Where(x => x.TripId == id)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.ProtectedOption, corrupt), Ct);
            (await store.LoadAsync(Owner, id, Ct)).FirstError.ShouldBe(TripErrors.Unavailable);
            (await store.LoadAsync(Other, id, Ct)).FirstError.ShouldBe(TripErrors.NotFound);
            (await new TripPlanStore(db).LoadAsync(Owner, id, Ct)).Value!.ProtectedPayload.ShouldBe(
                "fictional-plan"
            );
        }
    }

    [Fact]
    public async Task Readiness_requires_the_actual_nullable_column_receipt_key_and_expiry_index()
    {
        using var ring = new TripsTestRing();
        using var container = new ServiceCollection().AddScoped(_ => Db()).BuildServiceProvider();
        var readiness = new TripsReadiness(
            container.GetRequiredService<IServiceScopeFactory>(),
            ring.Provider
        );
        await using var db = Db();
        (await readiness.IsReadyAsync(Ct)).ShouldBeTrue();
        foreach (
            var (damage, repair) in new[]
            {
                (
                    "ALTER TABLE trips.trip_plans RENAME COLUMN protected_option TO hidden_option",
                    "ALTER TABLE trips.trip_plans RENAME COLUMN hidden_option TO protected_option"
                ),
                (
                    "ALTER TABLE trips.saved_option_receipts DROP CONSTRAINT pk_saved_option_receipts",
                    "ALTER TABLE trips.saved_option_receipts ADD CONSTRAINT pk_saved_option_receipts PRIMARY KEY (trip_id)"
                ),
                (
                    "DROP INDEX trips.ix_saved_option_receipts_expires_at",
                    "CREATE INDEX ix_saved_option_receipts_expires_at ON trips.saved_option_receipts(expires_at)"
                ),
            }
        )
        {
            await db.Database.ExecuteSqlRawAsync(damage, Ct);
            try
            {
                (await readiness.IsReadyAsync(Ct)).ShouldBeFalse();
            }
            finally
            {
                await db.Database.ExecuteSqlRawAsync(repair, Ct);
            }
            (await readiness.IsReadyAsync(Ct)).ShouldBeTrue();
        }
    }

    private static async Task<int> Pid(TripsDbContext db)
    {
        await db.Database.OpenConnectionAsync(Ct);
        return await db
            .Database.SqlQuery<int>($"SELECT pg_backend_pid() AS \"Value\"")
            .SingleAsync(Ct);
    }

    private static Task<DateTimeOffset> WallTime(TripsDbContext db) =>
        db
            .Database.SqlQuery<DateTimeOffset>($"SELECT clock_timestamp() AS \"Value\"")
            .SingleAsync(Ct);

    private static async Task WaitUntil(TripsDbContext observer, DateTimeOffset expires)
    {
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(Ct);
        deadline.CancelAfter(TimeSpan.FromSeconds(15));
        while (await WallTime(observer) < expires)
            await Task.Delay(20, deadline.Token);
    }

    private static async Task ObserveBlocked(TripsDbContext observer, int pid)
    {
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(Ct);
        deadline.CancelAfter(TimeSpan.FromSeconds(15));
        while (
            !await observer
                .Database.SqlQuery<bool>(
                    $"SELECT cardinality(pg_blocking_pids({pid})) > 0 AS \"Value\""
                )
                .SingleAsync(deadline.Token)
        )
            await Task.Delay(20, deadline.Token);
    }

    private sealed class CommitGate(bool rollback) : DbTransactionInterceptor
    {
        public TaskCompletionSource Arrived { get; } =
            new(TaskCreationOptions.RunContinuationsAsynchronously);
        public TaskCompletionSource Release { get; } =
            new(TaskCreationOptions.RunContinuationsAsynchronously);

        public override async ValueTask<InterceptionResult> TransactionCommittingAsync(
            DbTransaction transaction,
            TransactionEventData eventData,
            InterceptionResult result,
            CancellationToken cancellationToken = default
        )
        {
            if (!Arrived.TrySetResult())
                return result;
            await Release.Task.WaitAsync(TimeSpan.FromSeconds(30), cancellationToken);
            if (rollback)
                throw new InvalidOperationException("Fixture rollback before commit.");
            return result;
        }
    }
}
