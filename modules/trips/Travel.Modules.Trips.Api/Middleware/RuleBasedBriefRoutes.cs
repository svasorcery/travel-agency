using Microsoft.AspNetCore.Http;
using Travel.Modules.Trips.Api.Contracts;

namespace Travel.Modules.Trips.Api.Middleware;

internal static class RuleBasedBriefRoutes
{
    private const string Prefix = "/api/trips/rule-based-brief";
    public const string Availability = Prefix + "/availability";
    public const string Candidate = Prefix + "/candidate";

    public static bool Contains(PathString path) =>
        path.StartsWithSegments(Prefix, StringComparison.OrdinalIgnoreCase);

    public static async Task GuardAsync(HttpContext context, RequestDelegate next)
    {
        var request = context.Request;
        var path = request.Path.Value?.TrimEnd('/');
        var discovery =
            HttpMethods.IsGet(request.Method)
            && string.Equals(path, Availability, StringComparison.OrdinalIgnoreCase);
        var parse =
            HttpMethods.IsPost(request.Method)
            && string.Equals(path, Candidate, StringComparison.OrdinalIgnoreCase);
        if (!discovery && !parse)
        {
            await TripsProblems.Problem("Trips.NotFound", 404).ExecuteAsync(context);
            return;
        }
        if (
            request.QueryString.HasValue
            || request.Headers.ContainsKey("If-Match")
            || (parse && !TripsRequestGuardMiddleware.JsonContent(request))
            || (
                discovery
                && (
                    request.ContentLength > 0
                    || request.Headers.ContainsKey("Transfer-Encoding")
                    || context
                        .Features.Get<Microsoft.AspNetCore.Http.Features.IHttpRequestBodyDetectionFeature>()
                        ?.CanHaveBody == true
                )
            )
        )
        {
            await TripsProblems.Problem("Trips.InvalidInput", 400).ExecuteAsync(context);
            return;
        }
        await next(context);
    }
}
