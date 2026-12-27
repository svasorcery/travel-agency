using System.Globalization;
using ErrorOr;
using Travel.Modules.Trips.Core;
using Travel.Modules.Trips.Core.Options;

namespace Travel.Modules.Trips.Application.SavedOptions;

public sealed partial class SavedOptionService
{
    public async Task<ErrorOr<(TripPlan Plan, HistoricalTripOption History)>> CheckSourceAsync(
        OwnerIdentity owner,
        RebuildSource source,
        TripBriefInput input,
        CancellationToken ct
    )
    {
        if (!source.IsValid())
            return TripErrors.InvalidInput;
        var plan = await plans.GetAsync(owner, source.TripId, ct);
        if (plan.IsError)
            return plan.Errors;
        var current = plan.Value;
        if (current.Revision.ToString(CultureInfo.InvariantCulture) != source.Revision)
            return TripErrors.RevisionMismatch;
        var requested = TripBrief.Create(input);
        if (requested.IsError || !current.Brief.HasSameValues(requested.Value))
            return TripErrors.RevisionMismatch;
        var loaded = await ReadAsync(owner, source.TripId, ct);
        if (loaded.IsError)
            return loaded.Errors;
        if (
            loaded.Value.SavedOption is not { } history
            || history.Preview.CatalogueVersion is not ("A" or "B" or "C")
        )
            return TripErrors.SelectionUnavailable;
        if (
            history.Brief.StartDate != current.Brief.StartDate
            || history.Brief.EndDate != current.Brief.EndDate
            || history.Brief.DestinationId != current.Brief.DestinationId
            || history.Brief.OriginId != current.Brief.OriginId
        )
            return TripErrors.RevisionMismatch;
        if (
            !PlanRevision.MatchesBlock(
                current,
                history.Preview.Option!.HotelEvent,
                history.EventBlockId,
                source.EventBlockId
            )
        )
            return TripErrors.CalendarConflict;
        var unlinked = await store.CheckUnlinkedAsync(owner, source.TripId, ct);
        if (unlinked.IsError)
            return unlinked.Errors;
        return (current, history);
    }

    private async Task<ErrorOr<SavedOptionWrite>> ReviseAsync(
        OwnerIdentity owner,
        IssuedOption selected,
        string action,
        Func<TripOptionPreview, bool> admissible,
        CancellationToken ct
    )
    {
        var source = selected.Source!;
        var apply = action == "apply";
        var role = apply ? "previous" : "copy";
        var written = await store.TrySaveAsync(
            owner,
            selected.TripId,
            selected.ExpiresAtUtc,
            Prepare,
            ct
        );
        if (written.IsError)
            return written.Errors;
        // The selection ID names the extra row in either mode. A replay may
        // acknowledge the same decision only, never reinterpret a copy as an update.
        if (!written.Value.Created)
        {
            var replay = await ReadAsync(owner, selected.TripId, ct);
            if (replay.IsError || replay.Value.SavedOption?.CreatedAs != role)
                return TripErrors.SelectionUnavailable;
            if (apply && (await ReadAsync(owner, source.TripId, ct)).IsError)
                return TripErrors.SelectionUnavailable;
        }
        return new SavedOptionWrite(apply ? source.TripId : selected.TripId, written.Value.Created);

        async Task<ErrorOr<NewSavedOption>> Prepare(CancellationToken cancellation)
        {
            if (!admissible(selected.Preview))
                return TripErrors.SelectionUnavailable;
            var checkedSource = await CheckSourceAsync(owner, source, selected.Brief, cancellation);
            if (checkedSource.IsError)
                return checkedSource.Errors;
            var (current, prior) = checkedSource.Value;
            var entries = source.PlannedBlocks(current);
            if (
                entries.IsError
                || !entries.Value.SequenceEqual(selected.Decisions?.HotelBlocks ?? [])
            )
                return TripErrors.CalendarConflict;
            var now = plans.WriteNow();
            var option = selected.Preview.Option!;
            Guid? eventId = option.HotelEvent is null
                ? null
                : source.EventBlockId ?? Guid.NewGuid();
            var planned = PlanRevision.Build(
                current,
                apply ? source.TripId : selected.TripId,
                apply ? current.Title : Label("Вариант"),
                now,
                source.EventBlockId,
                eventId,
                prior.Preview.Option!.HotelEvent,
                option,
                source,
                selected.Decisions,
                prior.Preview.Option,
                prior.Decisions
            );
            if (planned.IsError)
                return planned.Errors;
            var next = new HistoricalTripOption(
                1,
                selected.Brief,
                selected.Preview,
                planned.Value.UpdatedAt,
                selected.Decisions,
                eventId,
                apply ? prior.CreatedAs : role
            );
            var revised = await Pack(planned.Value, next, cancellation);
            if (revised.IsError)
                return revised.Errors;
            if (!apply)
                return revised.Value with { Source = source };

            var backup = PlanRevision.Build(
                current,
                selected.TripId,
                Label("До изменений"),
                now,
                null,
                null,
                null,
                null
            );
            if (backup.IsError)
                return backup.Errors;
            var archived = await Pack(backup.Value, prior with { CreatedAs = role }, cancellation);
            if (archived.IsError)
                return archived.Errors;
            return archived.Value with { Source = source, Replacement = revised.Value };

            string Label(string suffix)
            {
                var name = current.Title + " · " + suffix;
                return name.Length <= 100 ? name : current.Title;
            }
        }
    }

    private async Task<ErrorOr<NewSavedOption>> Pack(
        TripPlan plan,
        HistoricalTripOption option,
        CancellationToken ct
    )
    {
        var row = await plans.PrepareAsync(plan, ct);
        if (row.IsError)
            return row.Errors;
        var history = protection.ProtectHistory(plan.Owner, plan.TripId, option);
        return history.IsError ? history.Errors : new NewSavedOption(row.Value, history.Value);
    }
}
