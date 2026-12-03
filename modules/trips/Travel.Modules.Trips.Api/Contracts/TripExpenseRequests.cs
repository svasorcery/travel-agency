using System.Text.Json;
using Microsoft.AspNetCore.Http;

namespace Travel.Modules.Trips.Api.Contracts;

internal static class TripExpenseRequests
{
    public const string WorkspaceHeader = "X-Trips-Workspace-Expenses";

    public static bool IncludesExpenses(HttpRequest request) =>
        request.Headers.TryGetValue(WorkspaceHeader, out var value)
        && value.Count == 1
        && value[0] == "1";

    public static bool ValidEstimates(JsonElement value)
    {
        if (value.ValueKind != JsonValueKind.Object)
            return false;
        var names = new HashSet<string>(StringComparer.Ordinal);
        return value
            .EnumerateObject()
            .All(p =>
                (p.NameEquals("meals") || p.NameEquals("transfers"))
                && names.Add(p.Name)
                && (
                    p.Value.ValueKind == JsonValueKind.Null
                    || (
                        p.Value.ValueKind == JsonValueKind.String
                        && p.Value.GetString() is { Length: > 0 and <= 12 }
                    )
                )
            );
    }
}
