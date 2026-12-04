using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Encodings.Web;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Configuration.Json;
using Microsoft.Extensions.Configuration.Memory;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Testcontainers.PostgreSql;
using Travel.Modules.Trips.Application;
using Travel.Modules.Trips.Application.Itineraries;
using Travel.Modules.Trips.Core;
using Travel.Modules.Trips.Infrastructure.Persistence;
using Travel.Modules.Trips.Infrastructure.Privacy;
using Travel.Modules.Trips.Tests.Integration;
using Wolverine;
using Wolverine.Runtime;

namespace Travel.Host.Tests.Integration.Trips;

// Actual Program.cs, Wolverine policies, EF store and protection. Only identity and external transports are fictional.
internal sealed class TripsHostFixture(
    IItineraryFactSource? facts = null,
    TimeProvider? clock = null,
    bool flightLinks = false,
    Action<IServiceCollection>? diagnostics = null,
    bool hotelLinks = false,
    bool rulesPreview = false,
    bool installedItineraryPackages = false
) : IAsyncDisposable
{
    internal const string Issuer = "https://fictional.trips-host.test/realms/travel";
    internal static readonly Guid Owner = Guid.Parse("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    private readonly PostgreSqlContainer postgres = new PostgreSqlBuilder(
        "pgvector/pgvector:pg17"
    ).Build();
    private readonly TripsTestRing ring = new();
    private Factory? factory;
    internal HttpClient Client { get; private set; } = null!;
    internal TripsProtectionProvider Protection => ring.Provider;
    internal bool UsePetersburgMapV2 { get; set; }
    internal bool WithdrawPetersburgMap { get; set; }

    internal string[] LinkRouteDescriptions() =>
        factory!
            .Services.GetRequiredService<Microsoft.AspNetCore.Mvc.ApiExplorer.IApiDescriptionGroupCollectionProvider>()
            .ApiDescriptionGroups.Items.SelectMany(group => group.Items)
            .Where(d =>
                d.RelativePath?.Contains("flight-links", StringComparison.OrdinalIgnoreCase) == true
            )
            .Select(d => d.HttpMethod + " " + d.RelativePath)
            .ToArray();

    internal string[] KeyHashes() =>
        Directory
            .GetFiles(ring.Settings.KeyRingPath!)
            .Order()
            .Select(path =>
                Path.GetFileName(path)
                + ":"
                + Convert.ToHexStringLower(SHA256.HashData(File.ReadAllBytes(path)))
            )
            .ToArray();

    // Upgrade fixture: exact plaintext produced by the base codec, protected here with
    // disposable current-runtime keys. This is not a claim about historical ciphertext.
    internal async Task<Guid> SeedLegacyAsync(string plaintext, CancellationToken ct)
    {
        using var json = JsonDocument.Parse(plaintext);
        var body = json.RootElement;
        var owner = OwnerIdentity.Create(Issuer, Owner).Value;
        var id = body.GetProperty("tripId").GetGuid();
        var revision = long.Parse(
            body.GetProperty("revision").GetString()!,
            System.Globalization.CultureInfo.InvariantCulture
        );
        using var scope = factory!.Services.CreateScope();
        var protector = scope.ServiceProvider.GetRequiredService<ITripPlanProtector>();
        var encrypted = await protector.ProtectAsync(plaintext, new(owner, id, revision), ct);
        if (encrypted.IsError)
            throw new InvalidOperationException("Old codec fixture protection failed.");
        var row = new TripPlanRecord(
            id,
            owner,
            revision,
            body.GetProperty("createdAt").GetDateTimeOffset(),
            body.GetProperty("updatedAt").GetDateTimeOffset(),
            encrypted.Value
        );
        var stored = await scope
            .ServiceProvider.GetRequiredService<ITripPlanStore>()
            .TryCreateAsync(row, 100, ct);
        if (stored.IsError)
            throw new InvalidOperationException("Old codec fixture persistence failed.");
        return id;
    }

    internal TripsDbContext Db()
    {
        var options = new DbContextOptionsBuilder<TripsDbContext>().UseNpgsql(
            postgres.GetConnectionString()
        );
        TripsDbContextConfiguration.Configure(options);
        return new(options.Options);
    }

    internal async Task StartAsync(CancellationToken ct)
    {
        await postgres.StartAsync(ct);
        // Explicit provisioning only in this owned disposable fixture; ordinary Host never provisions Trips.
        await using (var db = Db())
            await db.Database.MigrateAsync(ct);
        StartHost();
    }

    private void StartHost()
    {
        factory = new Factory(
            postgres.GetConnectionString(),
            ring,
            facts,
            clock,
            flightLinks,
            diagnostics,
            hotelLinks,
            rulesPreview,
            installedItineraryPackages,
            UsePetersburgMapV2,
            WithdrawPetersburgMap
        );
        factory.ClientOptions.AllowAutoRedirect = false;
        Client = factory.CreateClient();
        Client.DefaultRequestHeaders.Add("X-Trips-Owner", Owner.ToString());
        var configuration = (IConfigurationRoot)
            factory.Services.GetRequiredService<IConfiguration>();
        if (
            !factory.Services.GetRequiredService<IHostEnvironment>().IsEnvironment("Testing")
            || configuration.Providers.Any(p => p is not MemoryConfigurationProvider)
        )
            throw new InvalidOperationException(
                "Trips Host fixture configuration is not isolated."
            );
    }

    internal async Task RestartAsync()
    {
        await StopHostAsync();
        StartHost();
    }

    private async ValueTask StopHostAsync()
    {
        Client?.Dispose();
        if (factory is null)
            return;
        if (factory.Services.GetService<IWolverineRuntime>() is WolverineRuntime runtime)
            runtime.StopMode = StopMode.Quick;
        await factory.DisposeAsync();
        factory = null;
    }

    public async ValueTask DisposeAsync()
    {
        try
        {
            await StopHostAsync();
        }
        finally
        {
            try
            {
                await postgres.DisposeAsync();
            }
            finally
            {
                ring.Dispose();
            }
        }
    }

    private sealed class Factory(
        string connection,
        TripsTestRing ring,
        IItineraryFactSource? facts,
        TimeProvider? clock,
        bool flightLinks,
        Action<IServiceCollection>? diagnostics,
        bool hotelLinks,
        bool rulesPreview,
        bool installedItineraryPackages,
        bool usePetersburgMapV2,
        bool withdrawPetersburgMap
    ) : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            var root = new DirectoryInfo(Directory.GetCurrentDirectory());
            while (root is not null && !File.Exists(Path.Combine(root.FullName, "Travel.slnx")))
                root = root.Parent;
            if (root is null)
                throw new InvalidOperationException(
                    "Run the Trips Host fixture inside the repository."
                );
            builder.UseContentRoot(Path.Combine(root.FullName, "apps", "Travel.Host"));
            builder.UseEnvironment("Testing");
            builder.UseSetting("ConnectionStrings:travel", connection);
            builder.UseSetting("ConnectionStrings:nats", "");
            builder.UseSetting("ConnectionStrings:redis", "");
            builder.UseSetting("OTEL_EXPORTER_OTLP_ENDPOINT", "");
            builder.UseSetting("Trips:Enabled", "true");
            builder.UseSetting("Trips:FlightLinks:Enabled", flightLinks.ToString());
            builder.UseSetting("Trips:HotelLinks:Enabled", hotelLinks.ToString());
            builder.UseSetting(
                "Trips:Itinerary:Enabled",
                (facts is not null || rulesPreview || installedItineraryPackages).ToString()
            );
            builder.UseSetting(
                "Trips:Itinerary:Destinations:saint-petersburg:UseMapV2",
                usePetersburgMapV2.ToString()
            );
            builder.UseSetting("Trips:OptionPreview:Enabled", rulesPreview.ToString());
            builder.UseSetting("Trips:OptionComparison:Enabled", rulesPreview.ToString());
            builder.UseSetting("Trips:OptionPreview:Profile", "spb-option");
            builder.UseSetting("Trips:OptionPreview:Catalogue", "B");
            builder.UseSetting("Trips:SavedOptions:Enabled", rulesPreview.ToString());
            builder.UseSetting("Trips:RuleBasedBrief:Enabled", rulesPreview.ToString());
            builder.ConfigureLogging(logging => logging.ClearProviders());
            builder.ConfigureAppConfiguration(
                (context, configuration) =>
                {
                    if (
                        !context.HostingEnvironment.IsEnvironment("Testing")
                        || configuration
                            .Sources.OfType<JsonConfigurationSource>()
                            .Any(s =>
                                string.Equals(
                                    Path.GetFileName(s.Path),
                                    "secrets.json",
                                    StringComparison.OrdinalIgnoreCase
                                )
                            )
                    )
                        throw new InvalidOperationException(
                            "Saved-secret configuration cannot enter the Trips fixture."
                        );
                    configuration.Sources.Clear();
                    configuration.AddInMemoryCollection(
                        new Dictionary<string, string?>
                        {
                            ["environment"] = "Testing",
                            ["Trips:FlightLinks:Enabled"] = flightLinks.ToString(),
                            ["Trips:HotelLinks:Enabled"] = hotelLinks.ToString(),
                            ["ConnectionStrings:travel"] = connection,
                            ["ConnectionStrings:nats"] = "",
                            ["ConnectionStrings:redis"] = "",
                            ["OTEL_EXPORTER_OTLP_ENDPOINT"] = "",
                            ["HealthEndpoints:InternalPort"] = "5098",
                            ["Keycloak:Authority"] = "",
                            ["Keycloak:Audience"] = "travel-web",
                            ["Flights:FeatureFlags:Travelpayouts:Enabled"] = "false",
                            ["Flights:FeatureFlags:NlSearch:Enabled"] = "false",
                            ["Flights:Duffel:BaseUrl"] = "http://127.0.0.1:1",
                            ["Flights:Providers:Frankfurter:BaseAddress"] = "http://127.0.0.1:1",
                            ["Trips:Enabled"] = "true",
                            ["Trips:Itinerary:Enabled"] = (
                                facts is not null || rulesPreview || installedItineraryPackages
                            ).ToString(),
                            ["Trips:Itinerary:Destinations:saint-petersburg:UseMapV2"] =
                                usePetersburgMapV2.ToString(),
                            ["Trips:Itinerary:Destinations:saint-petersburg:Withdrawn"] =
                                withdrawPetersburgMap.ToString(),
                            ["Trips:OptionPreview:Enabled"] = rulesPreview.ToString(),
                            ["Trips:OptionComparison:Enabled"] = rulesPreview.ToString(),
                            ["Trips:OptionPreview:Profile"] = "spb-option",
                            ["Trips:OptionPreview:Catalogue"] = "B",
                            ["Trips:SavedOptions:Enabled"] = rulesPreview.ToString(),
                            ["Trips:RuleBasedBrief:Enabled"] = rulesPreview.ToString(),
                            ["Trips:Protection:KeyRingPath"] = ring.Settings.KeyRingPath,
                            ["Trips:Protection:ActiveCertificatePath"] =
                                ring.Settings.ActiveCertificatePath,
                            ["Trips:Protection:ActiveCertificatePassword"] =
                                ring.Settings.ActiveCertificatePassword,
                        }
                    );
                }
            );
            builder.ConfigureServices(services =>
            {
                // Retain real transaction middleware and durable local storage; only external transports are disabled.
                services.DisableAllExternalWolverineTransports();
                if (facts is not null)
                {
                    services.RemoveAll<IItineraryFactSource>();
                    services.AddSingleton(facts);
                }
                if (clock is not null)
                {
                    services.RemoveAll<TimeProvider>();
                    services.AddSingleton(clock);
                    // Application/source expiry is varied; actual owned key readiness keeps wall time.
                    services.RemoveAll<TripsProtectionProvider>();
                    services.AddSingleton(provider => new TripsProtectionProvider(
                        provider.GetRequiredService<IOptions<TripsProtectionOptions>>(),
                        TimeProvider.System
                    ));
                }
                services
                    .AddAuthentication(options =>
                    {
                        options.DefaultAuthenticateScheme = "TripsHostFictional";
                        options.DefaultChallengeScheme = "TripsHostFictional";
                    })
                    .AddScheme<AuthenticationSchemeOptions, TripsHostAuthentication>(
                        "TripsHostFictional",
                        _ => { }
                    );
            });
            if (diagnostics is not null)
                builder.ConfigureTestServices(diagnostics);
        }
    }
}

public sealed class TripsHostAuthentication(
    IOptionsMonitor<AuthenticationSchemeOptions> options,
    ILoggerFactory logger,
    UrlEncoder encoder
) : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    protected override Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        if (!Guid.TryParse(Request.Headers["X-Trips-Owner"], out var owner) || owner == Guid.Empty)
            return Task.FromResult(AuthenticateResult.NoResult());
        List<Claim> claims =
        [
            new("sub", owner.ToString(), ClaimValueTypes.String, TripsHostFixture.Issuer),
            new("iss", TripsHostFixture.Issuer, ClaimValueTypes.String, TripsHostFixture.Issuer),
        ];
        if (Request.Headers.TryGetValue("X-Trips-OtherSubject", out var other))
            claims.Add(
                new("sub", other.ToString(), ClaimValueTypes.String, TripsHostFixture.Issuer)
            );
        if (Request.Headers["X-Trips-Hotels-Scope"] == "true")
        {
            claims.Add(new Claim("scope", "hotels:book"));
            claims.Add(new Claim("aud", "travel-web"));
        }
        var identity = new ClaimsIdentity(claims, Scheme.Name);
        return Task.FromResult(
            AuthenticateResult.Success(new(new ClaimsPrincipal(identity), Scheme.Name))
        );
    }
}
