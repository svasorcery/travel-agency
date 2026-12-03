using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Travel.Modules.Trips.Api.Endpoints;
using Travel.Modules.Trips.Application.Itineraries;
using Travel.Modules.Trips.Application.Options;
using Travel.Modules.Trips.Core.Options;
using Travel.Modules.Trips.Infrastructure.Itineraries;

namespace Travel.Modules.Trips.Api.Composition;

public sealed record TripOptionFeature(bool Enabled)
{
    public bool SaveEnabled { get; private init; }
    public bool ComparisonEnabled { get; private init; }
    public bool RuleBasedBriefEnabled { get; private init; }
    internal Func<TripOptionPreview, bool> CanCreate { get; private init; } = _ => false;

    public static void Register(IHostApplicationBuilder builder, bool itineraryEnabled)
    {
        var config = builder.Configuration;
        var version = config["Trips:OptionPreview:Catalogue"];
        var profile = config["Trips:OptionPreview:Profile"];
        var december =
            profile == DecemberTestingCatalogue.Profile
            && version == DecemberTestingCatalogue.Version;
        var enabled =
            itineraryEnabled
            && builder.Environment.IsEnvironment("Testing")
            && config.GetValue<bool>("Trips:OptionPreview:Enabled")
            && (december || (profile == "spb-option" && version is "A" or "B"));
        bool Withdrawn() =>
            config.GetValue<bool>("Trips:Itinerary:Withdrawn")
            || config.GetValue<bool>("Trips:Itinerary:Destinations:saint-petersburg:Withdrawn");
        var saving = enabled && config.GetValue<bool>("Trips:SavedOptions:Enabled");
        var comparison = enabled && config.GetValue<bool>("Trips:OptionComparison:Enabled");
        var parsing = enabled && config.GetValue<bool>("Trips:RuleBasedBrief:Enabled");
        builder.Services.AddSingleton(
            new TripOptionFeature(enabled)
            {
                SaveEnabled = saving,
                ComparisonEnabled = comparison,
                RuleBasedBriefEnabled = parsing,
                CanCreate = p =>
                    saving
                    && !Withdrawn()
                    && (
                        p.CatalogueVersion == FictionalOptionCatalogue.ComparisonVersion
                            ? comparison && config.GetValue<bool>("Trips:OptionComparison:Enabled")
                            : p.CatalogueVersion == config["Trips:OptionPreview:Catalogue"]
                    )
                    && p.PolicyVersion == TripOptionPreview.Policy
                    && p.DatasetHash
                        == (
                            december
                                ? DecemberTestingCatalogue.PayloadHash
                                : Contracts.TripsItineraryProtocol.SaintPetersburgHash
                        ),
            }
        );
        if (!enabled)
            return;
        if (parsing)
            builder.Services.AddSingleton<RuleBasedBriefReader>();
        if (saving)
            builder.Services.AddSingleton<SavedOptionPreviewReadiness>();
        var release = december
            ? CuratedItineraryRelease.ForCandidateVerification(
                CuratedItineraryRelease.ReviewedSaintPetersburgV1.DatasetId,
                DecemberTestingCatalogue.DatasetVersion,
                DecemberTestingCatalogue.ManifestHash
            )
            : CuratedItineraryRelease.ReviewedSaintPetersburgV1;
        builder.Services.AddSingleton(
            new TripOptionScenario(
                version!,
                december
                    ? DecemberTestingCatalogue.ObservedAt
                    : TripOptionScenario.HistoricalInstant
            )
        );
        builder.Services.AddSingleton(services =>
        {
            var scenario = services.GetRequiredService<TripOptionScenario>();
            return new TripOptionService(
                scenario,
                new CuratedItineraryFacts(
                    (december ? config["Trips:OptionPreview:DecemberPackageDirectory"] : null)
                        ?? Path.Combine(
                            AppContext.BaseDirectory,
                            "Trips",
                            "Itineraries",
                            release.DatasetId,
                            release.Version
                        ),
                    scenario,
                    Withdrawn,
                    release
                ),
                services.GetRequiredService<ItineraryAdmissionGate>(),
                Withdrawn
            );
        });
    }
}
