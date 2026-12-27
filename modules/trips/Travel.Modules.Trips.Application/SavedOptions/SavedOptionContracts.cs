using ErrorOr;
using Travel.Modules.Trips.Core;
using Travel.Modules.Trips.Core.Options;

namespace Travel.Modules.Trips.Application.SavedOptions;

public sealed record SavedOptionSelection(
    Guid TripId,
    DateTimeOffset ExpiresAtUtc,
    string SelectionToken
)
{
    public override string ToString() => nameof(SavedOptionSelection);
}

public sealed record IssuedOption(
    int Version,
    Guid TripId,
    DateTimeOffset IssuedAtUtc,
    DateTimeOffset ExpiresAtUtc,
    TripBriefInput Brief,
    TripOptionPreview Preview,
    WalkDecisions? Decisions = null,
    RebuildSource? Source = null
)
{
    public override string ToString() => nameof(IssuedOption);
}

public sealed record HistoricalTripOption(
    int Version,
    TripBriefInput Brief,
    TripOptionPreview Preview,
    DateTimeOffset SavedAtUtc,
    [property: System.Text.Json.Serialization.JsonIgnore(
        Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull
    )]
        WalkDecisions? Decisions = null,
    [property: System.Text.Json.Serialization.JsonIgnore(
        Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull
    )]
        Guid? EventBlockId = null,
    [property: System.Text.Json.Serialization.JsonIgnore(
        Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull
    )]
        string? CreatedAs = null
)
{
    public override string ToString() => nameof(HistoricalTripOption);
}

public sealed record SavedOptionDetail(HistoricalTripOption? SavedOption)
{
    public override string ToString() => nameof(SavedOptionDetail);
}

public interface ISavedOptionProtection
{
    ErrorOr<SavedOptionSelection> Issue(
        OwnerIdentity owner,
        TripBriefInput brief,
        TripOptionPreview preview,
        DateTimeOffset now,
        WalkDecisions? decisions = null,
        RebuildSource? source = null
    );
    ErrorOr<IssuedOption> OpenSelection(OwnerIdentity owner, string token);
    ErrorOr<string> ProtectHistory(OwnerIdentity owner, Guid tripId, HistoricalTripOption option);
    ErrorOr<HistoricalTripOption> OpenHistory(OwnerIdentity owner, Guid tripId, string envelope);
}
