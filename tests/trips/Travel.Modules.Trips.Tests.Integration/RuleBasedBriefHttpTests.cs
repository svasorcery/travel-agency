using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.TestHost;
using Shouldly;
using Xunit;

namespace Travel.Modules.Trips.Tests.Integration;

public sealed class RuleBasedBriefHttpTests
{
    private const string Root = "/api/trips/rule-based-brief/";
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Theory]
    [InlineData(false, true, "Testing")]
    [InlineData(true, false, "Testing")]
    [InlineData(true, true, "Production")]
    public async Task Disabled_routes_are_hidden_before_identity(
        bool rules,
        bool preview,
        string environment
    )
    {
        await using var fixture = await Start(rules, preview, environment);
        fixture.Client.DefaultRequestHeaders.Remove("X-Trips-Owner");
        using var get = await fixture.Client.GetAsync(Root + "availability", Ct);
        using var post = await fixture.Client.PostAsync(Root + "candidate", Json("malformed"), Ct);
        get.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        post.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        get.Headers.CacheControl!.NoStore.ShouldBeTrue();
        post.Headers.CacheControl!.NoStore.ShouldBeTrue();
        fixture.Authentication.Calls.ShouldBe(0);
    }

    [Fact]
    public async Task Authenticated_parser_needs_no_store_or_model_and_does_not_echo_text()
    {
        await using var fixture = await Start();
        using var get = await fixture.Client.GetAsync(Root + "availability", Ct);
        get.StatusCode.ShouldBe(HttpStatusCode.OK);
        using var metadata = JsonDocument.Parse(await get.Content.ReadAsByteArrayAsync(Ct));
        metadata.RootElement.GetProperty("mode").GetString().ShouldBe("rules");
        metadata.RootElement.GetProperty("rulesVersion").GetInt32().ShouldBe(1);
        metadata.RootElement.GetProperty("profileId").GetString().ShouldBe("spb-option");
        var id = Guid.NewGuid();
        var marker = Guid.NewGuid().ToString("N");
        var input = new
        {
            requestId = id,
            rulesVersion = 1,
            text = "Из Москвы в Питер. " + marker,
        };
        using var reply = await fixture.Client.PostAsJsonAsync(Root + "candidate", input, Ct);
        reply.StatusCode.ShouldBe(HttpStatusCode.OK);
        reply.Headers.CacheControl!.NoStore.ShouldBeTrue();
        var wire = await reply.Content.ReadAsStringAsync(Ct);
        wire.ShouldNotContain(marker);
        using var doc = JsonDocument.Parse(wire);
        doc.RootElement.GetProperty("requestId").GetGuid().ShouldBe(id);
        doc.RootElement.GetProperty("fields")
            .GetProperty("originId")
            .GetProperty("value")
            .GetString()
            .ShouldBe("moscow");
        fixture.Store.Rows.ShouldBeEmpty();
        fixture.Client.DefaultRequestHeaders.Remove("X-Trips-Owner");
        using var anon = await fixture.Client.PostAsync(Root + "candidate", Json("not json"), Ct);
        anon.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        fixture.Client.DefaultRequestHeaders.Add("X-Trips-Owner", "invalid");
        using var forbidden = await fixture.Client.PostAsync(
            Root + "candidate",
            Json("not json"),
            Ct
        );
        forbidden.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task Strict_input_rejects_wrong_versions_fields_lengths_and_unicode()
    {
        await using var fixture = await Start();
        const string prefix =
            """{"requestId":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","rulesVersion":1,"text":""";
        foreach (
            var (body, status) in new[]
            {
                ("{", 400),
                (prefix.Replace("Version\":1", "Version\":2") + "\"test\"}", 400),
                (prefix + "\" \"}", 400),
                (prefix + "\"test\",\"text\":\"test\"}", 400),
                (prefix + "\"test\",\"other\":1}", 400),
                (prefix + "\"\\uD800\"}", 400),
                (prefix + "\"" + new string('ж', 1001) + "\"}", 413),
                (prefix + "\"" + new string('ж', 1000) + "\"}", 200),
                (prefix + "\"test\"}" + new string(' ', 8192), 413),
            }
        )
        {
            using var response = await fixture.Client.PostAsync(Root + "candidate", Json(body), Ct);
            ((int)response.StatusCode).ShouldBe(status);
            response.Headers.CacheControl!.NoStore.ShouldBeTrue();
        }
        var bytes = Encoding
            .UTF8.GetBytes(prefix + "\"test\"}")
            .Concat(new byte[] { 0xff })
            .ToArray();
        using var invalid = new ByteArrayContent(bytes);
        invalid.Headers.ContentType = new("application/json");
        using var malformed = await fixture.Client.PostAsync(Root + "candidate", invalid, Ct);
        malformed.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        using var stream = new UnknownLengthContent();
        stream.Headers.ContentType = new("application/json");
        using var chunked = await fixture.Client.PostAsync(Root + "candidate", stream, Ct);
        ((int)chunked.StatusCode).ShouldBe(413);
    }

    private sealed class UnknownLengthContent : HttpContent
    {
        protected override Task SerializeToStreamAsync(Stream stream, TransportContext? context) =>
            stream.WriteAsync(new byte[8193]).AsTask();

        protected override bool TryComputeLength(out long length)
        {
            length = 0;
            return false;
        }
    }

    [Theory]
    [InlineData("В Питер на выходные", 1, 200)]
    [InlineData("Из Москвы в Казань", 1, 200)]
    [InlineData("Из Москвы в Питер", 2, 400)]
    public async Task Parsing_and_refusals_do_not_dispatch_to_business_ports(
        string phrase,
        int version,
        int status
    )
    {
        var probe = new TripOptionEffectsProbe();
        await using var fixture = await TripsHttpFixture.Start(
            itinerary: true,
            environment: "Testing",
            optionPreview: true,
            optionProfile: "spb-option",
            optionCatalogue: "B",
            ruleBasedBrief: true,
            configureAfterWolverine: probe.Register
        );
        var marker = Guid.NewGuid().ToString("N");
        var label = Guid.NewGuid().ToString("N");
        using var request = new HttpRequestMessage(HttpMethod.Post, Root + "candidate")
        {
            Content = JsonContent.Create(
                new
                {
                    requestId = Guid.NewGuid(),
                    rulesVersion = version,
                    text = phrase + ". " + marker,
                }
            ),
        };
        request.Headers.Add(TripOptionEffectsProbe.Header, label);
        using var reply = await fixture.Client.SendAsync(request, Ct);
        ((int)reply.StatusCode).ShouldBe(status);
        var completion = await probe.Completion(label, Ct);
        completion.CacheControl.ShouldContain("no-store");
        probe.Counts(label).ShouldBeEmpty();
        probe.Counts("outside-request").ShouldBeEmpty();
        fixture.Store.Rows.ShouldBeEmpty();
        fixture.Logs.Overflow.ShouldBeFalse();
        (await reply.Content.ReadAsStringAsync(Ct))
            .Contains(marker, StringComparison.Ordinal)
            .ShouldBeFalse();
        fixture
            .Logs.Values.Any(line => line.Contains(marker, StringComparison.Ordinal))
            .ShouldBeFalse();
    }

    [Fact]
    public async Task Pending_body_reads_share_two_slots_and_release_them_on_timeout_or_abort()
    {
        await using var fixture = await Start();
        using var abort = CancellationTokenSource.CreateLinkedTokenSource(Ct);
        using var stalled = new StalledBody();
        using var cancelled = new StalledBody();
        Task<HttpContext> Send(Stream body, CancellationToken token) =>
            fixture
                .App.GetTestServer()
                .SendAsync(
                    ctx =>
                    {
                        ctx.Request.Method = "POST";
                        ctx.Request.Path = Root + "candidate";
                        ctx.Request.Headers["X-Trips-Owner"] = TripsHttpFixture.Owner.ToString();
                        ctx.Request.ContentType = "application/json";
                        ctx.Request.Body = body;
                    },
                    token
                );
        var expiring = Send(stalled, Ct);
        var aborting = Send(cancelled, abort.Token);
        await Task.WhenAll(stalled.Entered.Task, cancelled.Entered.Task)
            .WaitAsync(TimeSpan.FromSeconds(6), Ct);
        using var busy = await fixture.Client.PostAsync(Root + "candidate", Json("{}"), Ct);
        busy.StatusCode.ShouldBe(HttpStatusCode.TooManyRequests);
        await abort.CancelAsync();
        await Should.ThrowAsync<OperationCanceledException>(async () => await aborting);
        (await expiring).Response.StatusCode.ShouldBe(504);
        using var released = await fixture.Client.PostAsync(Root + "candidate", Json("{}"), Ct);
        released.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    private sealed class StalledBody : MemoryStream
    {
        internal TaskCompletionSource Entered { get; } =
            new(TaskCreationOptions.RunContinuationsAsynchronously);

        public override async ValueTask<int> ReadAsync(
            Memory<byte> buffer,
            CancellationToken cancellationToken = default
        )
        {
            Entered.TrySetResult();
            await Task.Delay(Timeout.InfiniteTimeSpan, cancellationToken);
            return 0;
        }
    }

    private static StringContent Json(string body) => new(body, Encoding.UTF8, "application/json");

    private static Task<TripsHttpFixture> Start(
        bool rules = true,
        bool preview = true,
        string environment = "Testing"
    ) =>
        TripsHttpFixture.Start(
            ready: false,
            itinerary: true,
            optionPreview: preview,
            environment: environment,
            optionProfile: "spb-option",
            optionCatalogue: "B",
            ruleBasedBrief: rules
        );
}
