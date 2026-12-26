using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using NATS.Client.Core;
using Npgsql;

namespace Travel.Trips.LocalStack;

// Disposable profile observer. The only input to its control subject is an empty probe.
// Observes the real NATS broker and outgoing activities; no trace or message body is retained.
public sealed class RuleBoundaryObservation : IStartupFilter, IDisposable
{
    private readonly AsyncLocal<bool> tripRequest = new();
    private readonly string[] needles;
    private readonly string controlSubject;
    private readonly int identityPort;
    private readonly ActivityListener traces;
    private long bus,
        queueLeaks,
        traceLeaks,
        tracesSeen,
        http,
        parses,
        previews,
        comparisons,
        rebuilds,
        saves,
        reads;
    private static readonly ActivitySource ControlTrace = new("Travel.Trips.LocalStack.Control");

    public RuleBoundaryObservation(LocalStackState state)
    {
        controlSubject = "travel.fixture.rules." + state.Id;
        identityPort = state.OidcPort;
        using var stream = typeof(RuleBoundaryObservation).Assembly.GetManifestResourceStream(
            "Travel.Trips.LocalStack.rule-fixtures.json"
        )!;
        var phrases = JsonSerializer.Deserialize<Dictionary<string, string>>(stream)!;
        var marker = "private-rule-" + state.Id;
        string[] samples =
        [
            .. phrases.Values,
            phrases["full"] + ". " + marker,
            phrases["december"] + ". " + marker,
            phrases["unsupported"] + ". " + marker,
            marker,
        ];
        needles = samples
            .SelectMany(s =>
            {
                var hash = SHA256.HashData(Encoding.UTF8.GetBytes(s));
                return new[] { s, Convert.ToHexStringLower(hash), Convert.ToBase64String(hash) };
            })
            .ToArray();
        traces = new()
        {
            ShouldListenTo = _ => true,
            Sample = (ref ActivityCreationOptions<ActivityContext> _) =>
                ActivitySamplingResult.AllData,
            ActivityStopped = InspectTrace,
        };
        ActivitySource.AddActivityListener(traces);
    }

    private bool ContainsPrivate(string? value) =>
        value is not null
        && needles.Any(needle => value.Contains(needle, StringComparison.Ordinal));

    private void InspectTrace(Activity a)
    {
        Interlocked.Increment(ref tracesSeen);
        if (
            ContainsPrivate(a.DisplayName)
            || ContainsPrivate(a.StatusDescription)
            || a.TagObjects.Any(t => ContainsPrivate(t.Key) || ContainsPrivate(t.Value?.ToString()))
            || a.Baggage.Any(t => ContainsPrivate(t.Key) || ContainsPrivate(t.Value))
            || a.Events.Any(e =>
                ContainsPrivate(e.Name)
                || e.Tags.Any(t => ContainsPrivate(t.Key) || ContainsPrivate(t.Value?.ToString()))
            )
        )
            Interlocked.Increment(ref traceLeaks);
        if (a.Source.Name != "System.Net.Http" || !tripRequest.Value)
            return;
        if (
            a.GetTagItem("server.address")?.ToString() == "127.0.0.1"
            && a.GetTagItem("server.port")?.ToString()
                == identityPort.ToString(System.Globalization.CultureInfo.InvariantCulture)
        )
            return;
        Interlocked.Increment(ref http);
    }

    public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) =>
        app =>
        {
            app.Use(
                async (context, advance) =>
                {
                    var path = context.Request.Path;
                    tripRequest.Value = path.StartsWithSegments("/api/trips");
                    if (context.Request.Method == "POST")
                    {
                        if (path == "/api/trips/rule-based-brief/candidate")
                            Interlocked.Increment(ref parses);
                        if (path == "/api/trips/option-preview")
                            Interlocked.Increment(ref previews);
                        if (path.Value == "/api/trips/option-comparison")
                            Interlocked.Increment(ref comparisons);
                        if (path.Value == "/api/trips/option-comparison/rebuild")
                            Interlocked.Increment(ref rebuilds);
                        if (path == "/api/trips/saved-options")
                            Interlocked.Increment(ref saves);
                    }
                    if (
                        context.Request.Method == "GET"
                        && path.Value?.EndsWith("/saved-option", StringComparison.Ordinal) == true
                    )
                        Interlocked.Increment(ref reads);
                    try
                    {
                        await advance();
                    }
                    finally
                    {
                        tripRequest.Value = false;
                    }
                }
            );
            next(app);
        };

    private static NatsConnection Connect() =>
        new(NatsOpts.Default with { Url = "nats://nats:4222" });

    public async Task ObserveAsync(CancellationToken ct)
    {
        await using var nc = Connect();
        await using var sub = await nc.SubscribeCoreAsync<byte[]>(">", cancellationToken: ct);
        // Genuine outgoing HTTP and trace controls, isolated from workflow counts.
        tripRequest.Value = true;
        using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(10) };
        using var control = await client.GetAsync("http://127.0.0.1:5098/health/live", ct);
        tripRequest.Value = false;
        var controlHttp = Interlocked.Exchange(ref http, 0);
        var before = Interlocked.Read(ref tracesSeen);
        using (ControlTrace.StartActivity("fixture-positive-control")) { }
        var controlTrace = Interlocked.Read(ref tracesSeen) > before;
        var positiveSubject =
            "travel.ai.fixture_control." + controlSubject["travel.fixture.rules.".Length..];
        long controlBus = 0;
        await nc.PublishAsync(positiveSubject, cancellationToken: ct);
        await foreach (var msg in sub.Msgs.ReadAllAsync(ct))
        {
            if (msg.Subject == controlSubject && msg.ReplyTo is not null)
            {
                var response = JsonSerializer.SerializeToUtf8Bytes(
                    new
                    {
                        busControl = controlBus == 1,
                        controlHttp,
                        controlTrace,
                        modelBus = Interlocked.Read(ref bus),
                        queueLeaks = Interlocked.Read(ref queueLeaks),
                        traceLeaks = Interlocked.Read(ref traceLeaks),
                        outboundHttp = Interlocked.Read(ref http),
                        parses = Interlocked.Read(ref parses),
                        previews = Interlocked.Read(ref previews),
                        comparisons = Interlocked.Read(ref comparisons),
                        rebuilds = Interlocked.Read(ref rebuilds),
                        saves = Interlocked.Read(ref saves),
                        reads = Interlocked.Read(ref reads),
                    }
                );
                await nc.PublishAsync(msg.ReplyTo, response, cancellationToken: ct);
                continue;
            }
            if (msg.Subject.StartsWith("travel.ai.", StringComparison.Ordinal))
            {
                if (msg.Subject == positiveSubject)
                    controlBus++;
                else
                    Interlocked.Increment(ref bus);
            }
            if (
                ContainsPrivate(msg.Subject)
                || ContainsPrivate(msg.ReplyTo)
                || msg.Data is not null && ContainsPrivate(Encoding.UTF8.GetString(msg.Data))
                || msg.Headers?.Any(h =>
                    ContainsPrivate(h.Key) || ContainsPrivate(h.Value.ToString())
                ) == true
            )
                Interlocked.Increment(ref queueLeaks);
        }
    }

    internal static async Task<object> FactsAsync(LocalStackState state, CancellationToken ct)
    {
        if (
            !state.IsComparisonProfile
            && (
                state.RuleBasedBrief != true
                || state.E2eProfile is not ("spb-option" or "saved-spb-option")
            )
        )
            throw new LocalStackRefusal("Requires a disposable rules profile.");
        await using var nc = Connect();
        var reply = await nc.RequestAsync<byte[]>(
            "travel.fixture.rules." + state.Id,
            cancellationToken: ct
        );
        using var doc = JsonDocument.Parse(
            reply.Data ?? throw new LocalStackRefusal("Missing observer response.")
        );
        await using var db = await LocalDatabase.OpenOwnedAsync(state, ct);
        async Task<bool> Exists(string table)
        {
            await using var q = new NpgsqlCommand("SELECT to_regclass(@table) IS NOT NULL", db);
            q.Parameters.AddWithValue("table", table);
            return (bool)(await q.ExecuteScalarAsync(ct))!;
        }
        async Task<long> Count(string sql)
        {
            await using var q = new NpgsqlCommand(sql, db);
            return Convert.ToInt64(
                await q.ExecuteScalarAsync(ct),
                System.Globalization.CultureInfo.InvariantCulture
            );
        }
        var ledgerPresent = await Exists("ai.cost_ledger");
        var ledgerWrites = ledgerPresent ? await Count("SELECT count(*) FROM ai.cost_ledger") : 0;
        var events = await Exists("public.mt_events")
            ? await Count("SELECT count(*) FROM public.mt_events")
            : 0;
        var hotelBookings = await Exists("hotels.reservations")
            ? await Count("SELECT count(*) FROM hotels.reservations")
            : 0;
        var plans = await Count("SELECT count(*) FROM trips.trip_plans");
        var receipts = await Count("SELECT count(*) FROM trips.saved_option_receipts");
        // Tokens and cost are known zero only for an empty ledger and zero model dispatch/HTTP in the caller.
        return new
        {
            observer = doc.RootElement.Clone(),
            ledgerPresent,
            ledgerWrites,
            commercialRecords = events + hotelBookings,
            plans,
            receipts,
        };
    }

    public void Dispose() => traces.Dispose();
}
