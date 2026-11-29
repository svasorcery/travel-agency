using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Travel.Modules.Trips.Api.Middleware;
using Wolverine.Attributes;
using Wolverine.Http;

namespace Travel.Modules.Trips.Api.Endpoints;

public sealed record RuleBasedBriefAvailability(string Mode, int RulesVersion, string ProfileId);

public sealed class RuleBasedBriefEndpoint
{
    [Authorize]
    [WolverineGet(RuleBasedBriefRoutes.Availability)]
    public static IResult Get() =>
        Results.Json(new RuleBasedBriefAvailability("rules", 1, "spb-option"));

    [Authorize]
    [NonTransactional]
    [WolverinePost(RuleBasedBriefRoutes.Candidate)]
    public static Task<IResult> Post(HttpContext context) =>
        context.RequestServices.GetRequiredService<RuleBasedBriefReader>().ReadAsync(context);
}
