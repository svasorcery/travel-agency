using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Travel.Modules.Trips.Api.Composition;
using Travel.Modules.Trips.Api.Contracts;
using Travel.Modules.Trips.Api.Middleware;
using Travel.Modules.Trips.Application;
using Travel.Modules.Trips.Application.Options;
using Travel.Modules.Trips.Application.SavedOptions;
using Travel.Modules.Trips.Core;
using Travel.Modules.Trips.Core.Options;
using Wolverine.Attributes;
using Wolverine.Http;

namespace Travel.Modules.Trips.Api.Endpoints;

public sealed record TripComparisonAvailability(
    string ProfileId,
    DateTimeOffset AsOfUtc,
    DateOnly StartDate,
    DateOnly EndDate,
    string DataMode,
    string CatalogueVersion
);

public sealed record TripComparisonResponse(
    string Outcome,
    IReadOnlyList<string> Reasons,
    IReadOnlyList<NegotiatedTripOption> Items,
    [property: System.Text.Json.Serialization.JsonIgnore(
        Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull
    )]
        MeetingAdvice? Meeting = null,
    [property: System.Text.Json.Serialization.JsonIgnore(
        Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull
    )]
        IReadOnlyList<WalkAlternative>? Alternatives = null
);

public sealed record TripRebuildRequest(TripBriefInput Brief, WalkRebuild Walk)
{
    public override string ToString() => nameof(TripRebuildRequest);
}

public sealed class TripOptionComparisonEndpoint
{
    [WolverineGet(TripOptionRoutes.ComparisonAvailability)]
    [Authorize]
    public static IResult Get(HttpContext context, [FromServices] TripOptionScenario scenario)
    {
        var owner = TripsEndpoint.Owner(context);
        return owner.IsError
            ? TripsEndpoint.Failure(owner.FirstError)
            : Results.Json(
                new TripComparisonAvailability(
                    scenario.IsDecemberTesting
                        ? DecemberTestingCatalogue.ComparisonProfile
                        : "compare-spb-options",
                    scenario.GetUtcNow(),
                    scenario.IsDecemberTesting
                        ? scenario.ExampleStart
                        : FictionalOptionCatalogue.WeekendStart,
                    scenario.IsDecemberTesting
                        ? scenario.ExampleEnd
                        : FictionalOptionCatalogue.WeekendEnd,
                    scenario.DataMode,
                    scenario.ComparisonVersion
                )
            );
    }

    [WolverinePost(TripOptionRoutes.Comparison)]
    [Authorize]
    [NonTransactional]
    public static async Task<IResult> Post(
        TripOptionRequest body,
        HttpContext context,
        [FromServices] TripOptionService service,
        CancellationToken ct
    )
    {
        var owner = TripsEndpoint.Owner(context);
        if (owner.IsError)
            return TripsEndpoint.Failure(owner.FirstError);
        var result = await service.CompareAsync(body.Brief, ct);
        if (result.IsError)
            return TripsProblems.Error(result.FirstError);
        return await RespondAsync(
            result.Value,
            body.Brief,
            owner.Value,
            context.RequestServices,
            ct
        );
    }

    [WolverinePost(TripOptionRoutes.Rebuild)]
    [Authorize]
    [NonTransactional]
    public static async Task<IResult> Rebuild(
        TripRebuildRequest body,
        HttpContext context,
        [FromServices] TripOptionService service,
        CancellationToken ct
    )
    {
        var owner = TripsEndpoint.Owner(context);
        if (owner.IsError)
            return TripsEndpoint.Failure(owner.FirstError);
        (TripPlan Plan, HistoricalTripOption History)? baseline = null;
        var walk = body.Walk;
        if (walk.Source is { } source)
        {
            var feature = context.RequestServices.GetRequiredService<TripOptionFeature>();
            if (!feature.SaveEnabled)
                return TripsProblems.Error(TripErrors.NotFound);
            var saved = context.RequestServices.GetRequiredService<SavedOptionService>();
            var current = await saved.CheckSourceAsync(owner.Value, source, body.Brief, ct);
            if (current.IsError)
                return TripsProblems.Error(current.FirstError);
            baseline = current.Value;
            var bound = walk.BindCalendar(
                current.Value.Plan,
                current.Value.History.Preview.Option,
                current.Value.History.Decisions
            );
            if (bound.IsError)
                return TripsProblems.Error(bound.FirstError);
            walk = bound.Value;
        }
        var result = await service.RebuildAsync(body.Brief, walk, ct);
        if (result.IsError)
            return TripsProblems.Error(result.FirstError);
        var issuedSource = body.Walk.Source;
        if (
            issuedSource?.Flexibility is { } flex
            && result.Value.Meeting?.SelectedDelay is { } delay
        )
            issuedSource = issuedSource with
            {
                Flexibility = flex with { DelayMinutes = delay, ExploreMinutes = null },
            };
        if (baseline is { } savedSource && result.Value.First.Option is { } proposal)
        {
            var block = body.Walk.Source!.EventBlockId;
            var check = PlanRevision.Build(
                savedSource.Plan,
                savedSource.Plan.TripId,
                savedSource.Plan.Title,
                savedSource.Plan.UpdatedAt,
                block,
                proposal.HotelEvent is null ? null : block ?? Guid.NewGuid(),
                savedSource.History.Preview.Option!.HotelEvent,
                proposal,
                issuedSource,
                result.Value.Decisions,
                savedSource.History.Preview.Option,
                savedSource.History.Decisions
            );
            if (check.IsError)
                return check.FirstError.Code == "Trips.CalendarConflict"
                    ? Results.Json(new TripComparisonResponse("noMatch", ["calendarConflict"], []))
                    : TripsProblems.Error(check.FirstError);
        }
        return await RespondAsync(
            result.Value,
            body.Brief,
            owner.Value,
            context.RequestServices,
            ct,
            issuedSource
        );
    }

    private static async Task<IResult> RespondAsync(
        RankedTripOptions ranked,
        TripBriefInput brief,
        OwnerIdentity owner,
        IServiceProvider services,
        CancellationToken ct,
        RebuildSource? source = null
    )
    {
        if (ranked.First.Option is null)
            return Results.Json(
                new TripComparisonResponse(
                    ranked.First.Outcome,
                    ranked.First.Reasons,
                    [],
                    ranked.Meeting,
                    ranked.Alternatives
                )
            );
        NegotiatedTripOption[] items = ranked.Alternative is { } alternative
            ? [new(ranked.First, null), new(alternative, null)]
            : [new(ranked.First, null)];
        var json = services
            .GetRequiredService<IOptions<Microsoft.AspNetCore.Http.Json.JsonOptions>>()
            .Value.SerializerOptions;
        if (
            items.Any(item =>
                JsonSerializer.SerializeToUtf8Bytes(item.Preview, json).Length
                > TripOptionPreview.MaximumBytes
            )
        )
            return TripsProblems.Error(TripErrors.Unavailable);
        var response = new TripComparisonResponse("options", [], items, ranked.Meeting);
        var readable = JsonSerializer.SerializeToUtf8Bytes(response, json);
        if (readable.Length > TripPlanService.MaximumBodyBytes)
            return TripsProblems.Error(TripErrors.Unavailable);
        var feature = services.GetRequiredService<TripOptionFeature>();
        if (
            feature.SaveEnabled
            && (source?.BeforeCheckIn ?? source?.AfterCheckout)?.Baggage != "estimate"
            && await services.GetRequiredService<SavedOptionPreviewReadiness>().IsReadyAsync(ct)
        )
        {
            var protect = services.GetRequiredService<ISavedOptionProtection>();
            var now = services.GetRequiredService<TimeProvider>().GetUtcNow();
            for (var i = 0; i < items.Length; i++)
            {
                ct.ThrowIfCancellationRequested();
                if (!feature.CanCreate(items[i].Preview))
                    continue;
                var issued = protect.Issue(
                    owner,
                    brief,
                    items[i].Preview,
                    now,
                    ranked.Decisions,
                    source
                );
                if (!issued.IsError)
                    items[i] = items[i] with { Selection = issued.Value };
            }
            var withSelections = JsonSerializer.SerializeToUtf8Bytes(response, json);
            if (withSelections.Length <= TripPlanService.MaximumBodyBytes)
                return Results.Bytes(withSelections, "application/json");
        }
        return Results.Bytes(readable, "application/json");
    }
}
