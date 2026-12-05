using Travel.Modules.Trips.Core.Itineraries;

namespace Travel.Modules.Trips.Core.Options;

public static class DecemberTestingCatalogue
{
    public const string Profile = "spb-december-testing";
    public const string ComparisonProfile = "compare-spb-december-2026";
    public const string Version = "D";
    public const string DatasetVersion = SaintPetersburgOutdoorV2.Version;
    internal const string HotelId = "nevsky-forum-deluxe";
    public const string ManifestHash = SaintPetersburgOutdoorV2.ManifestHash;
    public const string PayloadHash = SaintPetersburgOutdoorV2.PayloadHash;

    // The local December comparison already exposes this historical offer URL.
    public const string DataUrl =
        "/trips-data/saint-petersburg-outdoor/2/saint-petersburg-v2.manifest.json";

    public static DateTimeOffset ObservedAt { get; } =
        new(2026, 12, 2, 15, 38, 37, 137, TimeSpan.Zero);
    public static DateOnly StartDate { get; } = new(2026, 12, 15);
    public static DateOnly EndDate { get; } = new(2026, 12, 17);

    public static OptionCatalogue For(int adults)
    {
        if (adults != 2)
            return new(Version, [], []);

        var inbound = new OptionLeg(
            "LED",
            "SVO",
            OptionSchedule.At(EndDate, new(22, 5)),
            OptionSchedule.At(EndDate, new(23, 40))
        );
        FlightOffer RoundTrip(string id, TimeOnly departs, TimeOnly arrives, string price) =>
            new(
                id,
                adults,
                new(
                    "SVO",
                    "LED",
                    OptionSchedule.At(StartDate, departs),
                    OptionSchedule.At(StartDate, arrives)
                ),
                inbound,
                [Charge("flightBase", price)]
            );
        var stay = new StayOffer(
            HotelId,
            "Невский Форум",
            "saint-petersburg",
            adults,
            2,
            [StartDate, StartDate.AddDays(1)],
            new(14, 0),
            new(23, 59),
            new(12, 0),
            new(12, 0),
            [Charge("hotelBase", "12200.00")]
        );
        return new(
            Version,
            [
                RoundTrip("morning-departure", new(6, 0), new(7, 35), "20332.00"),
                RoundTrip("evening-departure", new(20, 0), new(21, 35), "21532.00"),
            ],
            [stay]
        );
    }

    private static OptionCharge Charge(string component, string price) =>
        new(
            component,
            OptionChargeKind.TravelerMandatory,
            PlanningMoney.Create(price, "RUB").Value
        );
}
