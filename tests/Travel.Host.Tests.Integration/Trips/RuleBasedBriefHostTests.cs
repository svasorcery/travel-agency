using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Shouldly;
using Travel.Modules.Trips.Application;
using Travel.Modules.Trips.Core;
using Travel.Modules.Trips.Infrastructure.Privacy;
using Xunit;

namespace Travel.Host.Tests.Integration.Trips;

[Trait("Category", "Integration")]
[Collection(HostIntegrationCollection.Name)]
public sealed class RuleBasedBriefHostTests
{
    private const string Rules = "/api/trips/rule-based-brief";
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Actual_host_declares_the_rule_contract_and_only_persists_reviewed_fields()
    {
        await using var fixture = new TripsHostFixture(rulesPreview: true);
        await fixture.StartAsync(Ct);
        using var contract = JsonDocument.Parse(
            await fixture.Client.GetStringAsync("/openapi/v1.json", Ct)
        );
        var paths = contract.RootElement.GetProperty("paths");
        var parse = paths.GetProperty(Rules + "/candidate").GetProperty("post");
        parse.GetProperty("requestBody").GetProperty("required").GetBoolean().ShouldBeTrue();
        foreach (
            var status in new[] { "200", "400", "401", "403", "404", "413", "429", "503", "504" }
        )
            parse.GetProperty("responses").TryGetProperty(status, out _).ShouldBeTrue();
        paths.GetProperty(Rules + "/availability").TryGetProperty("get", out _).ShouldBeTrue();

        fixture.Client.DefaultRequestHeaders.Remove("X-Trips-Owner");
        using var anonymous = await fixture.Client.PostAsJsonAsync(
            Rules + "/candidate",
            new { },
            Ct
        );
        anonymous.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        anonymous.Headers.CacheControl!.NoStore.ShouldBeTrue();
        fixture.Client.DefaultRequestHeaders.Add(
            "X-Trips-Owner",
            TripsHostFixture.Owner.ToString()
        );
        fixture.Client.DefaultRequestHeaders.Add("X-Trips-OtherSubject", Guid.NewGuid().ToString());
        using var foreign = await fixture.Client.PostAsJsonAsync(Rules + "/candidate", new { }, Ct);
        foreign.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        fixture.Client.DefaultRequestHeaders.Remove("X-Trips-OtherSubject");

        var marker = Guid.NewGuid().ToString("N");
        var phrase =
            "Из Москвы в Питер с 28 по 30 октября 2026 года, двое взрослых. Хочется посмотреть архитектуру, гулять в спокойном темпе. "
            + marker;
        var digests = new[] { marker, phrase }
            .Select(s => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(s))))
            .ToArray();
        void CheckPrivate(string contents)
        {
            contents.Contains(marker, StringComparison.Ordinal).ShouldBeFalse();
            digests
                .Any(d => contents.Contains(d, StringComparison.OrdinalIgnoreCase))
                .ShouldBeFalse();
        }

        using var parsed = await fixture.Client.PostAsJsonAsync(
            Rules + "/candidate",
            new
            {
                requestId = Guid.NewGuid(),
                rulesVersion = 1,
                text = phrase,
            },
            Ct
        );
        parsed.EnsureSuccessStatusCode();
        var body = await parsed.Content.ReadAsStringAsync(Ct);
        CheckPrivate(body);
        using var result = JsonDocument.Parse(body);
        var fields = result.RootElement.GetProperty("fields");
        var brief = fields
            .EnumerateObject()
            .ToDictionary(p => p.Name, p => (object?)p.Value.GetProperty("value"));
        brief.Add("currency", "RUB");
        brief.Add("totalBudget", null);
        using (
            var ordinary = await fixture.Client.PostAsJsonAsync(
                "/api/trips/option-preview",
                new { brief },
                Ct
            )
        )
        using (var legacy = JsonDocument.Parse(await ordinary.Content.ReadAsByteArrayAsync(Ct)))
        {
            ordinary.EnsureSuccessStatusCode();
            legacy.RootElement.GetProperty("catalogueVersion").GetString().ShouldBe("B");
            legacy.RootElement.TryGetProperty("selection", out _).ShouldBeFalse();
        }
        foreach (
            var (budget, count) in new (string?, int)[] { (null, 2), ("25000", 1), ("23000", 0) }
        )
        {
            brief["totalBudget"] = budget;
            using var compared = await fixture.Client.PostAsJsonAsync(
                "/api/trips/option-comparison",
                new { brief },
                Ct
            );
            compared.EnsureSuccessStatusCode();
            compared.Headers.CacheControl!.NoStore.ShouldBeTrue();
            using var answer = JsonDocument.Parse(await compared.Content.ReadAsByteArrayAsync(Ct));
            answer
                .RootElement.EnumerateObject()
                .Select(p => p.Name)
                .ShouldBe(["outcome", "reasons", "items"]);
            answer
                .RootElement.GetProperty("outcome")
                .GetString()
                .ShouldBe(count == 0 ? "noMatch" : "options");
            var items = answer.RootElement.GetProperty("items").EnumerateArray().ToArray();
            items.Length.ShouldBe(count);
            foreach (var item in items)
            {
                item.EnumerateObject().Select(p => p.Name).ShouldBe(["preview", "selection"]);
                item.GetProperty("preview")
                    .GetProperty("catalogueVersion")
                    .GetString()
                    .ShouldBe("C");
                item.GetProperty("selection")
                    .GetProperty("tripId")
                    .GetGuid()
                    .ShouldNotBe(Guid.Empty);
            }
        }
        brief["totalBudget"] = null;
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/trips/option-preview")
        {
            Content = JsonContent.Create(new { brief }),
        };
        request.Headers.Add("X-Trips-Option-Save", "1");
        using var reply = await fixture.Client.SendAsync(request, Ct);
        reply.EnsureSuccessStatusCode();
        using var option = JsonDocument.Parse(await reply.Content.ReadAsStringAsync(Ct));
        var selection = option.RootElement.GetProperty("selection");
        var token = selection.GetProperty("selectionToken").GetString()!;
        var tripId = selection.GetProperty("tripId").GetGuid();
        var owner = OwnerIdentity.Create(TripsHostFixture.Issuer, TripsHostFixture.Owner).Value;
        void CheckEnvelope(string envelope, params string[] purposes)
        {
            var bytes = fixture
                .Protection.Unprotect(Convert.FromBase64String(envelope), purposes)
                .Value;
            try
            {
                CheckPrivate(Encoding.UTF8.GetString(bytes));
            }
            finally
            {
                CryptographicOperations.ZeroMemory(bytes);
            }
        }
        CheckEnvelope(
            token,
            "trip-option-selection",
            "1",
            owner.Issuer,
            owner.Subject.ToString("N")
        );
        await using var db = fixture.Db();
        (await db.Plans.CountAsync(Ct)).ShouldBe(0);
        (await db.SavedOptionReceipts.CountAsync(Ct)).ShouldBe(0);
        using var saved = await fixture.Client.PostAsJsonAsync(
            "/api/trips/saved-options",
            new { selectionToken = token },
            Ct
        );
        saved.StatusCode.ShouldBe(HttpStatusCode.Created);
        var row = await db.Plans.AsNoTracking().SingleAsync(Ct);
        row.TripId.ShouldBe(tripId);
        row.Revision.ShouldBe(1);
        CheckEnvelope(
            row.ProtectedOption!,
            "trip-option-history",
            "1",
            owner.Issuer,
            owner.Subject.ToString("N"),
            tripId.ToString("N")
        );
        var plan = await new DataProtectionTripPlanProtector(fixture.Protection).UnprotectAsync(
            row.ProtectedPayload,
            new TripPlanBinding(owner, tripId, row.Revision),
            Ct
        );
        CheckPrivate(plan.Value.Plaintext);
        CheckPrivate(
            JsonSerializer.Serialize(await db.SavedOptionReceipts.AsNoTracking().SingleAsync(Ct))
        );
    }
}
