using ErrorOr;
using Travel.Modules.Trips.Application.Itineraries;
using Travel.Modules.Trips.Core;
using Travel.Modules.Trips.Core.Options;

namespace Travel.Modules.Trips.Application.Options;

/// <summary>The snapshot instant belongs only to the offer catalogue and walking evidence.</summary>
public sealed class TripOptionScenario(string catalogueVersion, DateTimeOffset asOfUtc)
    : TimeProvider
{
    public static readonly DateTimeOffset HistoricalInstant = new(
        2026,
        10,
        27,
        12,
        0,
        0,
        TimeSpan.Zero
    );
    public string CatalogueVersion { get; } = catalogueVersion;
    public bool IsDecemberTesting => CatalogueVersion == DecemberTestingCatalogue.Version;
    public string ComparisonVersion =>
        IsDecemberTesting
            ? DecemberTestingCatalogue.Version
            : FictionalOptionCatalogue.ComparisonVersion;
    public DateOnly ExampleStart =>
        IsDecemberTesting ? DecemberTestingCatalogue.StartDate : new(2026, 10, 28);
    public DateOnly ExampleEnd =>
        IsDecemberTesting ? DecemberTestingCatalogue.EndDate : new(2026, 10, 30);
    public string DataMode => IsDecemberTesting ? "captured" : "fictional";

    public override DateTimeOffset GetUtcNow() => asOfUtc;
}

public sealed class TripOptionService(
    TripOptionScenario scenario,
    IItineraryFactSource historicalSource,
    ItineraryAdmissionGate admission,
    Func<bool> withdrawn
)
{
    public Task<ErrorOr<TripOptionPreview>> PreviewAsync(
        TripBriefInput input,
        CancellationToken ct
    ) => GenerateAsync(input, false, ct).Then(result => result.First);

    public Task<ErrorOr<RankedTripOptions>> CompareAsync(
        TripBriefInput input,
        CancellationToken ct
    ) => GenerateAsync(input, true, ct);

    public Task<ErrorOr<RankedTripOptions>> RebuildAsync(
        TripBriefInput input,
        WalkRebuild rebuild,
        CancellationToken ct
    ) => GenerateAsync(input, true, ct, rebuild);

    private async Task<ErrorOr<RankedTripOptions>> GenerateAsync(
        TripBriefInput input,
        bool comparing,
        CancellationToken ct,
        WalkRebuild? rebuild = null
    )
    {
        TripItineraryMeasurements.Previews.Add(1);
        var brief = TripBrief.Create(input);
        if (brief.IsError || brief.Value.OriginId is null)
            return TripErrors.InvalidInput;
        ct.ThrowIfCancellationRequested();
        var asOf = scenario.GetUtcNow();
        var version = comparing ? scenario.ComparisonVersion : scenario.CatalogueVersion;
        if (OptionPlanner.Unsupported(brief.Value, asOf, version) is { } outside)
            return new RankedTripOptions(outside);
        if (!admission.TryEnter())
            return Error.Failure("Trips.ItineraryBusy", "Itinerary generation is busy.");
        try
        {
            using var deadline = new CancellationTokenSource(
                TimeSpan.FromSeconds(2),
                TimeProvider.System
            );
            using var request = CancellationTokenSource.CreateLinkedTokenSource(ct, deadline.Token);
            try
            {
                var token = request.Token;
                token.ThrowIfCancellationRequested();
                var destination = CityCatalogue.Find("saint-petersburg").Value;
                var facts = await historicalSource.ReadAsync(destination, token);
                token.ThrowIfCancellationRequested();
                if (
                    facts.IsError
                    || withdrawn()
                    || asOf < facts.Value.BuildAsOfUtc
                    || asOf >= facts.Value.ReleaseValidUntil
                    || asOf >= facts.Value.ModelSource.ValidUntil
                )
                    return Unavailable();
                var result = OptionPlanner.Rank(
                    brief.Value,
                    facts.Value,
                    asOf,
                    scenario.IsDecemberTesting
                        ? DecemberTestingCatalogue.For(brief.Value.Adults)
                        : FictionalOptionCatalogue.For(version, brief.Value),
                    comparing || scenario.IsDecemberTesting,
                    token,
                    rebuild
                );
                token.ThrowIfCancellationRequested();
                if (withdrawn() || scenario.GetUtcNow() >= facts.Value.ReleaseValidUntil)
                    return Unavailable();
                return result;
            }
            catch (OperationCanceledException)
                when (!ct.IsCancellationRequested && deadline.IsCancellationRequested)
            {
                return Error.Failure("Trips.ItineraryDeadline", "Preview deadline exceeded.");
            }
        }
        finally
        {
            admission.Exit();
        }
    }

    private static Error Unavailable() =>
        Error.Failure("Trips.OptionUnavailable", "Preview evidence is unavailable.");
}
