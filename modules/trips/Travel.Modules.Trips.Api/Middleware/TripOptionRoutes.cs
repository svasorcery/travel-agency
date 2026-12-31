using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Travel.Modules.Trips.Api.Contracts;
using Travel.Modules.Trips.Core.Options;

namespace Travel.Modules.Trips.Api.Middleware;

internal static class TripOptionRoutes
{
    internal const string Preview = "/api/trips/option-preview";
    internal const string Availability = Preview + "/availability";
    internal const string Comparison = "/api/trips/option-comparison";
    internal const string Rebuild = Comparison + "/rebuild";
    internal const string ComparisonAvailability = Comparison + "/availability";
    internal const string Save = "/api/trips/saved-options";
    internal const string FormatHeader = "X-Trips-Option-Save";

    internal static bool IsSave(PathString path) => path.StartsWithSegments(Save);

    internal static bool IsComparison(PathString path) => path.StartsWithSegments(Comparison);

    internal static bool Contains(PathString path) =>
        path.StartsWithSegments(Preview) || IsComparison(path);

    internal static async Task GuardAsync(HttpContext context, RequestDelegate next)
    {
        var request = context.Request;
        var save = IsSave(request.Path);
        var comparing = IsComparison(request.Path);
        var maximumBytes = save ? 128 * 1024 : 4096;
        if (
            request.Headers.TryGetValue(FormatHeader, out var format)
            && (
                save
                || comparing
                || !HttpMethods.IsPost(request.Method)
                || format.Count != 1
                || format[0] != "1"
            )
        )
        {
            await Invalid(context);
            return;
        }
        var path = request.Path.Value?.TrimEnd('/');
        var rebuild = string.Equals(path, Rebuild, StringComparison.OrdinalIgnoreCase);
        if (request.QueryString.HasValue)
        {
            await Invalid(context);
            return;
        }
        if (
            HttpMethods.IsGet(request.Method)
            && string.Equals(
                path,
                comparing ? ComparisonAvailability : Availability,
                StringComparison.OrdinalIgnoreCase
            )
        )
        {
            if (await TripsRequestGuardMiddleware.HasBody(context))
                await Invalid(context);
            else
                await next(context);
            return;
        }
        if (
            !HttpMethods.IsPost(request.Method)
            || !string.Equals(
                path,
                save ? Save
                    : rebuild ? Rebuild
                    : comparing ? Comparison
                    : Preview,
                StringComparison.OrdinalIgnoreCase
            )
        )
        {
            await TripsProblems.Problem("Trips.NotFound", 404).ExecuteAsync(context);
            return;
        }
        if (request.ContentLength > maximumBytes)
        {
            await TooLarge(context);
            return;
        }
        if (!TripsRequestGuardMiddleware.JsonContent(request))
        {
            await Invalid(context);
            return;
        }
        var original = request.Body;
        var bytes = new byte[maximumBytes + 1];
        try
        {
            var length = await original.ReadAtLeastAsync(
                bytes,
                bytes.Length,
                throwOnEndOfStream: false,
                cancellationToken: context.RequestAborted
            );
            if (length > maximumBytes)
            {
                await TooLarge(context);
                return;
            }
            if (!Valid(bytes.AsMemory(0, length), save, rebuild))
            {
                await Invalid(context);
                return;
            }
            using var body = new MemoryStream(bytes, 0, length, writable: false);
            request.Body = body;
            await next(context);
        }
        finally
        {
            request.Body = original;
            CryptographicOperations.ZeroMemory(bytes);
        }
    }

    private static bool Valid(ReadOnlyMemory<byte> body, bool save, bool rebuild)
    {
        try
        {
            using var document = JsonDocument.Parse(
                body,
                new JsonDocumentOptions { MaxDepth = 8, AllowDuplicateProperties = false }
            );
            var root = document.RootElement;
            if (save)
                return ValidSelection(root);
            return root.ValueKind == JsonValueKind.Object
                && root.EnumerateObject().Count() == (rebuild ? 2 : 1)
                && root.TryGetProperty("brief", out var brief)
                && TripsRequestGuardMiddleware.ValidBrief(brief)
                && (!rebuild || (root.TryGetProperty("walk", out var walk) && ValidWalk(walk)));
        }
        catch (Exception e)
            when (e is JsonException or InvalidOperationException or ArgumentException)
        {
            return false;
        }
    }

    private static bool ValidWalk(JsonElement walk)
    {
        static bool Id(JsonElement item) =>
            item.ValueKind == JsonValueKind.String && item.GetString() is { Length: > 0 and <= 64 };
        static bool ListOfIds(JsonElement items) =>
            items.ValueKind == JsonValueKind.Array
            && items.GetArrayLength() <= WalkRebuild.MaximumPlaces
            && items.EnumerateArray().All(Id);
        return walk.ValueKind == JsonValueKind.Object
            && walk.EnumerateObject().Count()
                == (walk.TryGetProperty("hotelEvent", out var appointment) ? 6 : 5)
                    + (walk.TryGetProperty("source", out var source) ? 1 : 0)
            && (source.ValueKind == JsonValueKind.Undefined || ValidSource(source))
            && (appointment.ValueKind == JsonValueKind.Undefined || ValidHotelEvent(appointment))
            && walk.TryGetProperty("flightId", out var flight)
            && Id(flight)
            && walk.TryGetProperty("hotelId", out var hotel)
            && Id(hotel)
            && walk.TryGetProperty("pinned", out var pinned)
            && ListOfIds(pinned)
            && walk.TryGetProperty("excluded", out var excluded)
            && ListOfIds(excluded)
            && walk.TryGetProperty("walkDates", out var dates)
            && dates.ValueKind == JsonValueKind.Array
            && dates.GetArrayLength() <= WalkRebuild.MaximumDays
            && dates
                .EnumerateArray()
                .All(date =>
                    date.ValueKind == JsonValueKind.String
                    && DateOnly.TryParseExact(
                        date.GetString(),
                        "yyyy-MM-dd",
                        System.Globalization.CultureInfo.InvariantCulture,
                        System.Globalization.DateTimeStyles.None,
                        out _
                    )
                );
    }

    private static bool ValidSource(JsonElement value)
    {
        static bool Id(JsonElement item) =>
            item.ValueKind == JsonValueKind.String
            && item.TryGetGuid(out var id)
            && id != Guid.Empty;
        return value.ValueKind == JsonValueKind.Object
            && value.EnumerateObject().Count()
                == (value.TryGetProperty("eventBlockId", out var block) ? 3 : 2)
                    + (value.TryGetProperty("hotelBlockIds", out var entries) ? 1 : 0)
                    + (value.TryGetProperty("walkAfterBlockId", out var after) ? 1 : 0)
                    + (value.TryGetProperty("flexibility", out var flex) ? 1 : 0)
                    + (
                        value.TryGetProperty("beforeCheckIn", out var hotelWalk)
                        || value.TryGetProperty("afterCheckout", out hotelWalk)
                        || value.TryGetProperty("evening", out hotelWalk)
                            ? 1
                            : 0
                    )
            && (
                hotelWalk.ValueKind == JsonValueKind.Undefined
                || (
                    flex.ValueKind == JsonValueKind.Undefined
                    && hotelWalk.ValueKind == JsonValueKind.Object
                    && hotelWalk.EnumerateObject().Count() == 4
                    && hotelWalk.TryGetProperty("secondBlockId", out var second)
                    && Id(second)
                    && hotelWalk.TryGetProperty("baggage", out var baggage)
                    && baggage.ValueKind == JsonValueKind.String
                    && hotelWalk.TryGetProperty("bufferMinutes", out var reserve)
                    && reserve.TryGetInt32(out var required)
                    && hotelWalk.TryGetProperty("replaceWalkAfter", out var replace)
                    && replace.ValueKind == JsonValueKind.True
                    && new HotelWalkRequest(
                        second.GetGuid(),
                        required,
                        baggage.GetString()!,
                        true
                    ).IsValid(value.TryGetProperty("evening", out _))
                )
            )
            && (
                flex.ValueKind == JsonValueKind.Undefined
                || (
                    flex.ValueKind == JsonValueKind.Object
                    && flex.EnumerateObject().Count()
                        == (flex.TryGetProperty("delayMinutes", out var delay) ? 4 : 3)
                            + (flex.TryGetProperty("exploreMinutes", out var explore) ? 1 : 0)
                            + (flex.TryGetProperty("releasedPin", out var released) ? 1 : 0)
                            + (flex.TryGetProperty("firstStartMinute", out var first) ? 1 : 0)
                            + (
                                flex.TryGetProperty("firstDurationMinutes", out var duration)
                                    ? 1
                                    : 0
                            )
                    && flex.TryGetProperty("blockId", out var movable)
                    && Id(movable)
                    && flex.TryGetProperty("maxDelayMinutes", out var max)
                    && max.TryGetInt32(out var limit)
                    && flex.TryGetProperty("bufferMinutes", out var buffer)
                    && buffer.TryGetInt32(out var minutes)
                    && (delay.ValueKind == JsonValueKind.Undefined || delay.TryGetInt32(out _))
                    && (explore.ValueKind == JsonValueKind.Undefined || explore.TryGetInt32(out _))
                    && (released.ValueKind is JsonValueKind.Undefined or JsonValueKind.String)
                    && (first.ValueKind == JsonValueKind.Undefined || first.TryGetInt32(out _))
                    && (
                        duration.ValueKind == JsonValueKind.Undefined || duration.TryGetInt32(out _)
                    )
                    && new MeetingFlexibility(
                        movable.GetGuid(),
                        limit,
                        minutes,
                        delay.ValueKind == JsonValueKind.Undefined ? null : delay.GetInt32(),
                        explore.ValueKind == JsonValueKind.Undefined ? null : explore.GetInt32(),
                        released.ValueKind == JsonValueKind.Undefined ? null : released.GetString(),
                        first.ValueKind == JsonValueKind.Undefined ? null : first.GetInt32(),
                        duration.ValueKind == JsonValueKind.Undefined ? null : duration.GetInt32()
                    ).IsValid()
                )
            )
            && (
                entries.ValueKind == JsonValueKind.Undefined
                || (
                    entries.ValueKind == JsonValueKind.Array
                    && entries.GetArrayLength() is > 0 and <= RebuildSource.MaximumBlocks
                    && entries.EnumerateArray().All(Id)
                )
            )
            && (after.ValueKind == JsonValueKind.Undefined || Id(after))
            && (block.ValueKind == JsonValueKind.Undefined || Id(block))
            && value.TryGetProperty("tripId", out var trip)
            && Id(trip)
            && value.TryGetProperty("revision", out var revision)
            && revision.ValueKind == JsonValueKind.String
            && new RebuildSource(trip.GetGuid(), revision.GetString()!).IsValid();
    }

    private static bool ValidHotelEvent(JsonElement value)
    {
        return value.ValueKind == JsonValueKind.Object
            && value.EnumerateObject().Count() == 4
            && value.TryGetProperty("date", out var date)
            && date.ValueKind == JsonValueKind.String
            && DateOnly.TryParseExact(
                date.GetString(),
                "yyyy-MM-dd",
                System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.None,
                out var day
            )
            && value.TryGetProperty("start", out var start)
            && start.GetString() is { } from
            && value.TryGetProperty("end", out var end)
            && end.GetString() is { } to
            && value.TryGetProperty("kind", out var kind)
            && kind.GetString() is { } type
            && new HotelAppointment(day, from, to, type).IsValid();
    }

    private static bool ValidSelection(JsonElement root)
    {
        if (
            root.ValueKind != JsonValueKind.Object
            || !root.TryGetProperty("selectionToken", out var token)
            || token.ValueKind != JsonValueKind.String
            || token.GetString() is not { Length: > 0 and <= 65536 }
        )
            return false;
        if (root.TryGetProperty("revisionAction", out var action))
            return root.EnumerateObject().Count() == 2
                && action.ValueKind == JsonValueKind.String
                && action.GetString() is "copy" or "apply";
        return root.EnumerateObject()
            .All(p =>
                p.NameEquals("selectionToken")
                || (
                    p.NameEquals("title")
                    && (
                        p.Value.ValueKind == JsonValueKind.Null
                        || p.Value.ValueKind == JsonValueKind.String
                    )
                )
                || (
                    p.NameEquals("walkDates")
                    && p.Value.ValueKind == JsonValueKind.Array
                    && p.Value.GetArrayLength() is > 0 and <= 3
                    && p.Value.EnumerateArray()
                        .All(v =>
                            v.ValueKind == JsonValueKind.String
                            && DateOnly.TryParseExact(
                                v.GetString(),
                                "yyyy-MM-dd",
                                System.Globalization.CultureInfo.InvariantCulture,
                                System.Globalization.DateTimeStyles.None,
                                out _
                            )
                        )
                )
                || (p.NameEquals("expenseEstimates") && TripExpenseRequests.ValidEstimates(p.Value))
            );
    }

    private static Task Invalid(HttpContext context) =>
        TripsProblems.Problem("Trips.InvalidInput", 400).ExecuteAsync(context);

    private static Task TooLarge(HttpContext context) =>
        TripsProblems.Problem("Trips.OptionRequestTooLarge", 413).ExecuteAsync(context);
}
