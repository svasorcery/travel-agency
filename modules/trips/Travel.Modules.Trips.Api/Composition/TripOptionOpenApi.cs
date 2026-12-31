using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.OpenApi;
using Microsoft.OpenApi;
using Travel.Modules.Trips.Api.Endpoints;
using Travel.Modules.Trips.Application.SavedOptions;
using Travel.Modules.Trips.Core.Options;

namespace Travel.Modules.Trips.Api.Composition;

internal sealed class TripOptionOpenApi : IOpenApiOperationTransformer
{
    public async Task TransformAsync(
        OpenApiOperation operation,
        OpenApiOperationTransformerContext context,
        CancellationToken ct
    )
    {
        var path = context.Description.RelativePath?.Trim('/');
        path = path?.Replace("{tripId:guid}", "{tripId}", StringComparison.OrdinalIgnoreCase);
        var save = path == "api/trips/saved-options";
        var read = path == "api/trips/{tripId}/saved-option";
        var rebuild = path == "api/trips/option-comparison/rebuild";
        var comparison = rebuild || path == "api/trips/option-comparison";
        var comparisonDiscovery = path == "api/trips/option-comparison/availability";
        if (
            !save
            && !read
            && !comparison
            && !comparisonDiscovery
            && path is not ("api/trips/option-preview" or "api/trips/option-preview/availability")
        )
            return;
        var preview = path == "api/trips/option-preview";
        operation.Responses ??= new OpenApiResponses();
        var output = await context.GetOrCreateSchemaAsync(
            save ? typeof(SavedTripLocation)
                : read ? typeof(SavedOptionDetail)
                : preview ? typeof(TripOptionPreview)
                : comparison ? typeof(NegotiatedTripOption)
                : comparisonDiscovery ? typeof(TripComparisonAvailability)
                : typeof(TripOptionAvailability),
            cancellationToken: ct
        );
        IOpenApiSchema successSchema = output;
        if (comparison)
        {
            var item = new OpenApiSchema
            {
                Type = JsonSchemaType.Object,
                AdditionalPropertiesAllowed = false,
                Properties = output.Properties,
                Required = new HashSet<string> { "preview", "selection" },
            };
            var meeting = rebuild
                ? await context.GetOrCreateSchemaAsync(typeof(MeetingAdvice), cancellationToken: ct)
                : null;
            var concession = rebuild
                ? await context.GetOrCreateSchemaAsync(
                    typeof(WalkAlternative),
                    cancellationToken: ct
                )
                : null;
            successSchema = new OpenApiSchema
            {
                OneOf =
                [
                    ComparisonOutcome("options", item, meeting),
                    ComparisonOutcome("noMatch", item, meeting, concession),
                    ComparisonOutcome("unsupported", item),
                ],
            };
        }
        if (preview)
        {
            var negotiated = await context.GetOrCreateSchemaAsync(
                typeof(NegotiatedTripOption),
                cancellationToken: ct
            );
            successSchema = new OpenApiSchema { OneOf = [output, negotiated] };
            operation.Parameters ??= [];
            operation.Parameters.Add(
                new OpenApiParameter
                {
                    In = ParameterLocation.Header,
                    Name = "X-Trips-Option-Save",
                    Required = false,
                    Description =
                        "Request format 1 to receive the same preview and an optional owner-bound save selection.",
                    Schema = new OpenApiSchema { Type = JsonSchemaType.String, Pattern = "^1$" },
                }
            );
        }
        var location = new OpenApiHeader
        {
            Required = true,
            Description = "URI of the returned plan. For apply this is the updated source.",
            Schema = new OpenApiSchema { Type = JsonSchemaType.String },
        };
        operation.Responses["200"] = new OpenApiResponse
        {
            Description =
                save
                    ? "Replay of the same selection and decision. Returns the existing plan ID without another write."
                : read ? "Historical saved option, or null for a manual plan."
                : preview ? "One fictional option, unsupported request, or no matching combination."
                : rebuild
                    ? "One recalculated programme for the requested flight and stay, or no match."
                : comparison ? "Up to two distinct historical options from one calculation."
                : "Historical preview profile and example dates.",
            Headers =
                read
                    ? new Dictionary<string, IOpenApiHeader>
                    {
                        ["X-Trips-Rebuild"] = new OpenApiHeader
                        {
                            Required = false,
                            Description =
                                "Value 1 advertises the fictional saved-journey flow. Source revision and active links are checked separately.",
                            Schema = new OpenApiSchema
                            {
                                Type = JsonSchemaType.String,
                                Pattern = "^1$",
                            },
                        },
                    }
                : save ? new Dictionary<string, IOpenApiHeader> { ["Location"] = location }
                : null,
            Content = new Dictionary<string, OpenApiMediaType>
            {
                ["application/json"] = new() { Schema = successSchema },
            },
        };
        if (save)
            operation.Responses["201"] = new OpenApiResponse
            {
                Description =
                    "Create or copy returns a new private plan at revision 1. First apply updates the source at its next revision, preserves the previous version as another plan and returns the source ID.",
                Headers = new Dictionary<string, IOpenApiHeader> { ["Location"] = location },
                Content = new Dictionary<string, OpenApiMediaType>
                {
                    ["application/json"] = new() { Schema = output },
                },
            };
        if (preview || comparison || save)
        {
            var body = await context.GetOrCreateSchemaAsync(
                save ? typeof(SaveSelectionRequest)
                    : rebuild ? typeof(TripRebuildRequest)
                    : typeof(TripOptionRequest),
                cancellationToken: ct
            );
            body.AdditionalPropertiesAllowed = false;
            if (save && body.Properties is not null)
            {
                body.Properties["expenseEstimates"] = TripWorkspaceOpenApi.ExpensesSchema();
                body.Properties["revisionAction"] = new OpenApiSchema
                {
                    Type = JsonSchemaType.String,
                    Pattern = "^(apply|copy)$",
                };
                body.Properties["walkDates"] = new OpenApiSchema
                {
                    Type = JsonSchemaType.Array,
                    MinItems = 1,
                    MaxItems = 3,
                    UniqueItems = true,
                    Items = new OpenApiSchema { Type = JsonSchemaType.String, Format = "date" },
                };
            }
            operation.RequestBody = new OpenApiRequestBody
            {
                Required = true,
                Description =
                    save
                        ? "Owner-bound selection, optional title, walking dates and whole-trip estimates. A revision-bound selection requires only revisionAction (apply or copy) and selectionToken. Maximum 128 KiB."
                    : rebuild
                        ? "Brief and walk constraints. Without walk.source supply a hotelEvent or a place. A saved journey may omit both with walk.source containing tripId, revision as a decimal string and optional eventBlockId. For saved fictional plans hotelBlockIds can name 1–24 distinct timed manual blocks at the hotel. Optional walkAfterBlockId requires a walk that day after one of those blocks. For saved weekend walks, specify either source.beforeCheckIn or source.afterCheckout instead of flexibility. Each requires secondBlockId, bufferMinutes (0–1439), replaceWalkAfter=true and baggage (estimate, carry or hotel). Estimate never issues a save selection. Hotel means explicit user confirmation of free storage. Both marked meetings keep their times. afterCheckout explicitly moves the same visits to the departure date, protects pickup and the full airport reserve, and requires a separate baggage decision. Alternatively source.evening requires secondBlockId, bufferMinutes, replaceWalkAfter=true and baggage=room. It plans the reviewed Saturday route 15 minutes after the second meeting with return by 20:00. Passage remains unconfirmed. Optional source.flexibility specifies a different marked blockId, maxDelayMinutes, bufferMinutes and optional exact delayMinutes (whole minutes 0–1439). Optional exploreMinutes requests non-selectable alternatives on conflict for a shorter first meeting and individual pins. For an exact delay, specify either releasedPin (omit it from pinned and explicitly set the accepted bufferMinutes) or both firstStartMinute and firstDurationMinutes for the walkAfterBlockId. Meeting advice includes the checked stops, local departure and return minutes since midnight, and delays from the original start. The buffer must be free immediately before the meeting. Use up to 24 distinct places and 3 walking dates. A hotelEvent has a date, local start and end (HH:mm), and kind (call, meeting or personal). Maximum 4096 UTF-8 bytes."
                    : "Current unsaved structured brief; maximum 4096 UTF-8 bytes.",
                Content = new Dictionary<string, OpenApiMediaType>
                {
                    ["application/json"] = new() { Schema = body },
                },
            };
        }
        var problem = await context.GetOrCreateSchemaAsync(
            typeof(ProblemDetails),
            cancellationToken: ct
        );
        foreach (
            var code in save ? new[] { "400", "401", "403", "404", "409", "412", "413", "503" }
            : read ? new[] { "400", "401", "403", "404", "503" }
            : preview || comparison
                ? new[] { "400", "401", "403", "404", "409", "412", "413", "429", "503", "504" }
            : ["400", "401", "403", "404"]
        )
            operation.Responses[code] = new OpenApiResponse
            {
                Description = "Trips problem.",
                Content = new Dictionary<string, OpenApiMediaType>
                {
                    ["application/problem+json"] = new() { Schema = problem },
                },
            };
    }

    private static OpenApiSchema ComparisonOutcome(
        string outcome,
        IOpenApiSchema item,
        IOpenApiSchema? meeting = null,
        IOpenApiSchema? concession = null
    )
    {
        var success = outcome == "options";
        var schema = new OpenApiSchema
        {
            Type = JsonSchemaType.Object,
            AdditionalPropertiesAllowed = false,
            Required = new HashSet<string> { "outcome", "reasons", "items" },
            Properties = new Dictionary<string, IOpenApiSchema>
            {
                ["outcome"] = new OpenApiSchema
                {
                    Type = JsonSchemaType.String,
                    Pattern = $"^{outcome}$",
                },
                ["reasons"] = new OpenApiSchema
                {
                    Type = JsonSchemaType.Array,
                    Items = new OpenApiSchema { Type = JsonSchemaType.String },
                    MinItems = success ? 0 : 1,
                    MaxItems = success ? 0 : null,
                },
                ["items"] = new OpenApiSchema
                {
                    Type = JsonSchemaType.Array,
                    Items = item,
                    MinItems = success ? 1 : 0,
                    MaxItems = success ? (meeting is not null ? 1 : 2) : 0,
                },
            },
        };
        if (meeting is not null)
            schema.Properties["meeting"] = meeting;
        if (concession is not null)
            schema.Properties["alternatives"] = new OpenApiSchema
            {
                Type = JsonSchemaType.Array,
                Items = concession,
                MaxItems = 3,
            };
        return schema;
    }
}
