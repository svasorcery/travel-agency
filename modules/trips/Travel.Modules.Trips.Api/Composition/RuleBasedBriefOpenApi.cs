using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.OpenApi;
using Microsoft.OpenApi;
using Travel.Modules.Trips.Api.Endpoints;
using Travel.Modules.Trips.Api.Middleware;
using Travel.Modules.Trips.Application.BriefExtraction;

namespace Travel.Modules.Trips.Api.Composition;

internal sealed class RuleBasedBriefOpenApi : IOpenApiOperationTransformer
{
    public async Task TransformAsync(
        OpenApiOperation operation,
        OpenApiOperationTransformerContext context,
        CancellationToken ct
    )
    {
        var path = "/" + context.Description.RelativePath?.Trim('/');
        if (path is not (RuleBasedBriefRoutes.Availability or RuleBasedBriefRoutes.Candidate))
            return;
        var candidate = path == RuleBasedBriefRoutes.Candidate;
        if (candidate)
        {
            var request = await context.GetOrCreateSchemaAsync(
                typeof(RuleBasedBriefRequest),
                cancellationToken: ct
            );
            request.AdditionalPropertiesAllowed = false;
            request.Required = new HashSet<string> { "requestId", "rulesVersion", "text" };
            operation.RequestBody = new OpenApiRequestBody
            {
                Required = true,
                Description =
                    "First-party rules version 1. At most 8 KiB JSON, 1000 Unicode scalars and 4096 UTF-8 bytes of text.",
                Content = new Dictionary<string, OpenApiMediaType>
                {
                    ["application/json"] = new() { Schema = request },
                },
            };
        }
        operation.Responses ??= new();
        var result = await context.GetOrCreateSchemaAsync(
            candidate ? typeof(TripRuleBasedBriefCandidate) : typeof(RuleBasedBriefAvailability),
            cancellationToken: ct
        );
        operation.Responses["200"] = new OpenApiResponse
        {
            Description = candidate
                ? "Transient review with UTF-16 evidence offsets."
                : "Local parser version and demo profile.",
            Content = new Dictionary<string, OpenApiMediaType>
            {
                ["application/json"] = new() { Schema = result },
            },
        };
        var problem = await context.GetOrCreateSchemaAsync(
            typeof(ProblemDetails),
            cancellationToken: ct
        );
        foreach (
            var code in candidate
                ? new[] { "400", "401", "403", "404", "413", "429", "503", "504" }
                : ["400", "401", "403", "404"]
        )
            operation.Responses[code] = new OpenApiResponse
            {
                Description = "Private Trips problem.",
                Content = new Dictionary<string, OpenApiMediaType>
                {
                    ["application/problem+json"] = new() { Schema = problem },
                },
            };
    }
}
