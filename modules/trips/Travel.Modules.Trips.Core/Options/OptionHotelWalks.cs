using Travel.Modules.Trips.Core.Itineraries;

namespace Travel.Modules.Trips.Core.Options;

internal static class OptionHotelWalks
{
    private const int StandardAllowance = 20;
    private const int ModelledMetresPerMinute = 45;

    // Both directions rounded up to the next 10 m on the pinned November 29 OSM extract.
    // Hotel anchor: Nevsky Prospect 69; destination anchors are those of the December v2 package.
    private static readonly Dictionary<string, int> DecemberRouteMetres = new(
        StringComparer.Ordinal
    )
    {
        ["spb-admiralty"] = 2740,
        ["spb-alexander-garden"] = 2650,
        ["spb-alexandrinsky-theatre"] = 1300,
        ["spb-anichkov-bridge"] = 720,
        ["spb-arts-square"] = 1660,
        ["spb-bank-bridge"] = 1910,
        ["spb-bronze-horseman"] = 3170,
        ["spb-catherine-garden"] = 1070,
        ["spb-field-of-mars"] = 2200,
        ["spb-general-staff"] = 2350,
        ["spb-green-bridge"] = 2010,
        ["spb-kazan-cathedral"] = 1790,
        ["spb-malaya-sadovaya"] = 1100,
        ["spb-mariinsky-palace"] = 3030,
        ["spb-pevchesky-bridge"] = 2460,
        ["spb-saint-isaac"] = 3020,
        ["spb-savior-church"] = 2130,
        ["spb-singer-house"] = 1840,
        ["spb-stroganov-palace"] = 1970,
        ["spb-yusupov-palace"] = 3560,
    };

    private static readonly int MinimumDecemberMinutes = ToMinutes(
        DecemberRouteMetres.Values.Min()
    );

    internal static bool MatchesDecemberPackage(ValidatedItineraryFacts facts) =>
        facts.DatasetId == SaintPetersburgOutdoorV1.DatasetId
        && facts.Version == DecemberTestingCatalogue.DatasetVersion
        && facts.DatasetHash == DecemberTestingCatalogue.PayloadHash;

    internal static int? Minutes(string stopId, bool december) =>
        !december ? StandardAllowance
        : DecemberRouteMetres.TryGetValue(stopId, out var metres) ? ToMinutes(metres)
        : null;

    internal static int MinimumMinutes(bool december) =>
        december ? MinimumDecemberMinutes : StandardAllowance;

    internal static (int ToFirst, int FromLast) Maximums(IEnumerable<OptionDay> days, bool december)
    {
        if (!december)
            return (StandardAllowance, StandardAllowance);

        var walks = days.Where(day => day.Stops.Count > 0);
        return (
            walks.Max(day => ToMinutes(DecemberRouteMetres[day.Stops[0].Id])),
            walks.Max(day => ToMinutes(DecemberRouteMetres[day.Stops[^1].Id]))
        );
    }

    private static int ToMinutes(int metres) =>
        (metres + ModelledMetresPerMinute - 1) / ModelledMetresPerMinute;
}
