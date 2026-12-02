using System.Data;
using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Travel.Modules.Trips.Infrastructure.Persistence;

namespace Travel.Trips.LocalStack;

public sealed record TripDatabaseSnapshot(
    Guid TripId,
    string OwnerIssuer,
    Guid OwnerSubject,
    long Revision,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    int PayloadLength,
    string PayloadSha256,
    IReadOnlyDictionary<string, string> KeyFileHashes
);

public static class LocalDatabase
{
    public static void ValidateConnection(string connection, string password)
    {
        NpgsqlConnectionStringBuilder settings;
        try
        {
            settings = new(connection);
        }
        catch (ArgumentException)
        {
            throw new LocalStackRefusal("Invalid owned database configuration.");
        }
        var allowed = new HashSet<string>(
            ["Host", "Port", "Database", "Username", "Password"],
            StringComparer.OrdinalIgnoreCase
        );
        if (
            settings.Host != "postgres"
            || settings.Port != 5432
            || settings.Database != "travel"
            || settings.Username != "postgres"
            || settings.Password != password
            || settings.Keys.Cast<string>().Any(key => !allowed.Contains(key))
        )
            throw new LocalStackRefusal("Database configuration is outside the owned profile.");
    }

    public static void ValidateOwner(IReadOnlyList<string> owners, string id)
    {
        if (owners.Count != 1 || owners[0] != id)
            throw new LocalStackRefusal("Database ownership marker does not match this stack.");
    }

    internal static async Task<NpgsqlConnection> OpenOwnedAsync(
        LocalStackState state,
        CancellationToken ct
    )
    {
        var password = LocalProvisioning.ReadSecrets(state).DatabasePassword;
        var settings = new NpgsqlConnectionStringBuilder
        {
            Host = "postgres",
            Port = 5432,
            Database = "travel",
            Username = "postgres",
            Password = password,
        };
        var configured = Environment.GetEnvironmentVariable("ConnectionStrings__travel");
        if (configured is not null)
            ValidateConnection(configured, password);
        var connection = new NpgsqlConnection(settings.ConnectionString);
        try
        {
            await connection.OpenAsync(ct);
            await using var command = new NpgsqlCommand(
                "select id from public.trips_demo_owner limit 2",
                connection
            );
            await using var reader = await command.ExecuteReaderAsync(ct);
            var owners = new List<string>();
            while (await reader.ReadAsync(ct))
                owners.Add(reader.GetString(0));
            ValidateOwner(owners, state.Id);
            return connection;
        }
        catch
        {
            await connection.DisposeAsync();
            throw;
        }
    }

    public static async Task ApplySchemaAsync(LocalStackState state, CancellationToken ct)
    {
        await using var connection = await OpenOwnedAsync(state, ct);
        await using var context = Context(connection);
        await context.Database.MigrateAsync(ct);
    }

    internal static async Task<object> SavedFactsAsync(
        LocalStackState state,
        Guid? tripId,
        CancellationToken ct
    )
    {
        if (
            !state.IsComparisonProfile
            && !(state.E2eProfile == "saved-spb-option" && state.Mode == "saved-spb-option")
        )
            throw new LocalStackRefusal("Requires the disposable saved profile.");
        await using var connection = await OpenOwnedAsync(state, ct);
        await using var cmd = new NpgsqlCommand(
            """
            SELECT count(*), count(protected_option), (SELECT count(*) FROM trips.saved_option_receipts),
              (SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'
                AND wait_event='advisory' AND pid<>pg_backend_pid()),
              count(*) FILTER (WHERE trip_id=@id), count(protected_option) FILTER (WHERE trip_id=@id),
              (SELECT count(*) FROM trips.saved_option_receipts WHERE trip_id=@id),
              coalesce(max(revision) FILTER (WHERE trip_id=@id),0),
              max(encode(sha256(convert_to(protected_option,'UTF8')),'hex')) FILTER (WHERE trip_id=@id)
            FROM trips.trip_plans
            """,
            connection
        );
        cmd.Parameters.AddWithValue("id", tripId ?? Guid.Empty);
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        await reader.ReadAsync(ct);
        return new
        {
            plans = reader.GetInt64(0),
            snapshots = reader.GetInt64(1),
            receipts = reader.GetInt64(2),
            waitingForOwner = reader.GetInt64(3),
            matchingPlans = reader.GetInt64(4),
            matchingSnapshots = reader.GetInt64(5),
            matchingReceipts = reader.GetInt64(6),
            revision = reader.GetInt64(7),
            protectedHistorySha256 = reader.IsDBNull(8) ? null : reader.GetString(8),
            keysSha256 = Convert.ToHexStringLower(
                SHA256.HashData(
                    System.Text.Json.JsonSerializer.SerializeToUtf8Bytes(KeyHashes(state))
                )
            ),
        };
    }

    internal static async Task<long?> CountTaggedPlansAsync(
        LocalStackState state,
        bool simulateUnavailable,
        CancellationToken ct
    )
    {
        if (state.Mode != "e2e" || state.E2eProfile != "hotel-links")
            throw new LocalStackRefusal(
                "The rollback aggregate requires the owned hotel-links profile."
            );
        await using var connection = await OpenOwnedAsync(state, ct);
        await using var transaction = await connection.BeginTransactionAsync(
            IsolationLevel.RepeatableRead,
            ct
        );
        await using var readOnly = new NpgsqlCommand(
            "SET TRANSACTION READ ONLY",
            connection,
            transaction
        );
        await readOnly.ExecuteNonQueryAsync(ct);
        if (simulateUnavailable)
        {
            await using var restrict = new NpgsqlCommand(
                "SET LOCAL ROLE pg_read_all_stats",
                connection,
                transaction
            );
            await restrict.ExecuteNonQueryAsync(ct);
        }
        await using var count = new NpgsqlCommand(
            "SELECT COUNT(*) FROM trips.trip_plans WHERE strpos(protected_payload, ':') > 0",
            connection,
            transaction
        );
        try
        {
            return (long)(await count.ExecuteScalarAsync(ct))!;
        }
        catch (PostgresException error)
            when (simulateUnavailable && error.SqlState == PostgresErrorCodes.InsufficientPrivilege)
        {
            return null;
        }
    }

    public static async Task<TripDatabaseSnapshot> CaptureAsync(
        LocalStackState state,
        Guid tripId,
        CancellationToken ct
    )
    {
        if (tripId == Guid.Empty)
            throw new LocalStackRefusal("A nonempty trip id is required.");
        await using var connection = await OpenOwnedAsync(state, ct);
        await using var context = Context(connection);
        var row =
            await context.Plans.AsNoTracking().SingleOrDefaultAsync(x => x.TripId == tripId, ct)
            ?? throw new LocalStackRefusal("The owned trip row does not exist.");
        return Snapshot(row, KeyHashes(state));
    }

    internal static async Task<object> FlightLinkFactsAsync(
        LocalStackState state,
        Guid? tripId,
        CancellationToken ct
    )
    {
        FlightLinksSeed.RequireProfile(state);
        await using var connection = await OpenOwnedAsync(state, ct);
        if (tripId is null)
        {
            await using var count = new NpgsqlCommand(
                "SELECT count(*) FROM public.mt_events",
                connection
            );
            return new { eventCount = (long)(await count.ExecuteScalarAsync(ct))! };
        }
        if (tripId == Guid.Empty)
            throw new LocalStackRefusal("A nonempty trip id is required.");
        // One SQL snapshot distinguishes a deleted parent, a virtual collection, and an orphan.
        await using var facts = new NpgsqlCommand(
            """
            SELECT (SELECT count(*) FROM public.mt_events),
                   EXISTS (SELECT 1 FROM trips.trip_plans WHERE trip_id = q.id),
                   links.links_revision,
                   encode(sha256(convert_to(links.protected_payload, 'UTF8')), 'hex')
              FROM (SELECT @id::uuid AS id) AS q
              LEFT JOIN trips.trip_flight_links AS links ON links.trip_id = q.id
            """,
            connection
        );
        facts.Parameters.AddWithValue("id", tripId.Value);
        await using var reader = await facts.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct))
            throw new LocalStackRefusal("Owned database facts are unavailable.");
        return FlightLinkFacts(
            reader.GetBoolean(1),
            reader.IsDBNull(2) ? null : reader.GetInt64(2),
            reader.IsDBNull(3) ? null : reader.GetString(3),
            reader.GetInt64(0),
            KeyHashes(state)
        );
    }

    internal static object FlightLinkFacts(
        bool planExists,
        long? revision,
        string? payloadSha256,
        long eventCount,
        IReadOnlyDictionary<string, string> keyHashes
    )
    {
        var hashedKeys = System.Text.Json.JsonSerializer.SerializeToUtf8Bytes(keyHashes);
        return new
        {
            planExists,
            collectionExists = revision.HasValue,
            linksRevision = revision?.ToString(System.Globalization.CultureInfo.InvariantCulture),
            payloadSha256,
            eventCount,
            protectionKeyFingerprint = Convert.ToHexStringLower(SHA256.HashData(hashedKeys)),
        };
    }

    private static TripsDbContext Context(NpgsqlConnection connection)
    {
        var options = new DbContextOptionsBuilder<TripsDbContext>().UseNpgsql(connection);
        TripsDbContextConfiguration.Configure(options);
        return new(options.Options);
    }

    public static TripDatabaseSnapshot Snapshot(
        TripPlanEntity entity,
        IReadOnlyDictionary<string, string> keys
    )
    {
        var payload = Encoding.UTF8.GetBytes(entity.ProtectedPayload);
        return new(
            entity.TripId,
            entity.OwnerIssuer,
            entity.OwnerSubject,
            entity.Revision,
            entity.CreatedAt,
            entity.UpdatedAt,
            payload.Length,
            Convert.ToHexStringLower(SHA256.HashData(payload)),
            keys
        );
    }

    private static SortedDictionary<string, string> KeyHashes(LocalStackState state)
    {
        var root = Path.Combine(state.StateDir, "private", "keys");
        var result = new SortedDictionary<string, string>(StringComparer.Ordinal);
        var modules =
            state.E2eProfile == "hotel-links"
                ? new[] { "trips", "flights", "support", "hotels" }
                : new[] { "trips", "flights", "support" };
        foreach (var module in modules)
        {
            var ring = Path.Combine(root, module, "ring");
            LocalStackState.RequireNoLinks(ring);
            var files = Directory.GetFiles(ring, "*.xml");
            if (files.Length is < 1 or > 32)
                throw new LocalStackRefusal("Unexpected owned key ring size.");
            foreach (var file in files.Append(Path.Combine(root, module, "certificate.pfx")))
            {
                LocalStackState.RequireNoLinks(file);
                if (new FileInfo(file).Length is <= 0 or > 1048576)
                    throw new LocalStackRefusal("Unexpected owned key file size.");
                result.Add(
                    Path.GetRelativePath(root, file).Replace('\\', '/'),
                    Convert.ToHexStringLower(SHA256.HashData(File.ReadAllBytes(file)))
                );
            }
        }
        return result;
    }
}
