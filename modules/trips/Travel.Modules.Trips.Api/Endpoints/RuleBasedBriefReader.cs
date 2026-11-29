using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Http;
using Travel.Modules.Trips.Api.Contracts;
using Travel.Modules.Trips.Application.BriefExtraction;

namespace Travel.Modules.Trips.Api.Endpoints;

public sealed record RuleBasedBriefRequest(Guid RequestId, int RulesVersion, string Text)
{
    public override string ToString() => nameof(RuleBasedBriefRequest);
}

// A slot covers body admission, parsing and encoding. There is no queue or background dispatch.
internal sealed class RuleBasedBriefReader(TimeProvider clock) : IDisposable
{
    private readonly SemaphoreSlim slots = new(2, 2);
    private static readonly UTF8Encoding StrictUtf8 = new(false, true);

    public async Task<IResult> ReadAsync(HttpContext context)
    {
        if (context.Request.ContentLength > TripBriefExtractionDtos.MaximumBodyBytes)
            return TooLarge();
        if (!slots.Wait(0))
            return TripsProblems.Problem("Trips.BriefBusy", 429);

        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5), clock);
        using var linked = CancellationTokenSource.CreateLinkedTokenSource(
            context.RequestAborted,
            timeout.Token
        );
        var bytes = new byte[TripBriefExtractionDtos.MaximumBodyBytes + 1];
        try
        {
            var length = await context.Request.Body.ReadAtLeastAsync(
                bytes,
                bytes.Length,
                throwOnEndOfStream: false,
                cancellationToken: linked.Token
            );
            if (length == bytes.Length)
                return TooLarge();
            StrictUtf8.GetCharCount(bytes, 0, length);
            using var doc = JsonDocument.Parse(
                bytes.AsMemory(0, length),
                new JsonDocumentOptions { MaxDepth = 4 }
            );
            var root = doc.RootElement;
            if (
                root.ValueKind != JsonValueKind.Object
                || root.EnumerateObject().Count() != 3
                || !root.TryGetProperty("requestId", out var id)
                || id.ValueKind != JsonValueKind.String
                || !id.TryGetGuid(out var requestId)
                || requestId == Guid.Empty
                || !root.TryGetProperty("rulesVersion", out var version)
                || version.ValueKind != JsonValueKind.Number
                || !version.TryGetInt32(out var number)
                || number != 1
                || !root.TryGetProperty("text", out var value)
                || value.ValueKind != JsonValueKind.String
            )
                return Invalid();
            var text = value.GetString()!;
            if (text.EnumerateRunes().Count() > 1000 || StrictUtf8.GetByteCount(text) > 4096)
                return TooLarge();
            if (!TripBriefTextRules.IsValid(text))
                return Invalid();
            linked.Token.ThrowIfCancellationRequested();
            var result = TripRuleBasedBriefParser.Parse(requestId, text, linked.Token);
            var encoded = JsonSerializer.SerializeToUtf8Bytes(result, JsonSerializerOptions.Web);
            linked.Token.ThrowIfCancellationRequested();
            return encoded.Length <= TripBriefExtractionDtos.MaximumResultBytes
                ? new FrozenItineraryJson(encoded)
                : TripsProblems.Problem("Trips.BriefUnavailable", 503);
        }
        catch (OperationCanceledException)
            when (!context.RequestAborted.IsCancellationRequested && timeout.IsCancellationRequested
            )
        {
            return Deadline();
        }
        catch (RegexMatchTimeoutException)
        {
            // The exception carries the private text. Return only the public failure code.
            return Deadline();
        }
        catch (Exception ex)
            when (ex
                    is JsonException
                        or DecoderFallbackException
                        or EncoderFallbackException
                        or InvalidOperationException
            )
        {
            return Invalid();
        }
        finally
        {
            CryptographicOperations.ZeroMemory(bytes);
            slots.Release();
        }
    }

    private static IResult Invalid() => TripsProblems.Problem("Trips.BriefInvalidInput", 400);

    private static IResult TooLarge() => TripsProblems.Problem("Trips.BriefTooLarge", 413);

    private static IResult Deadline() => TripsProblems.Problem("Trips.BriefDeadline", 504);

    public void Dispose() => slots.Dispose();
}
