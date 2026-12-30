using ErrorOr;

namespace Travel.Modules.Trips.Core.Options;

// Preserve the actual saved workspace, including user-entered notes and costs.
public static class PlanRevision
{
    public static bool MatchesBlock(
        TripPlan plan,
        HotelAppointment? original,
        Guid? recorded,
        Guid? selected
    )
    {
        var blocks = plan.Days.SelectMany(d => d.Blocks).ToArray();
        if (recorded is { } known)
            return selected == (blocks.Any(b => b.BlockId == known) ? recorded : null);
        if (original is null)
            return selected is null;
        // An older snapshot has no block reference. Only a confirmed, unique match may be touched.
        var candidates = blocks.Where(b => b.Title == original.CalendarTitle()).ToArray();
        return candidates.Length == 1 && candidates[0].BlockId == selected;
    }

    public static ErrorOr<TripPlan> Build(
        TripPlan plan,
        Guid id,
        string title,
        DateTimeOffset now,
        Guid? previousBlock,
        Guid? newBlock,
        HotelAppointment? original,
        TripOption? next,
        RebuildSource? source = null,
        WalkDecisions? decisions = null,
        TripOption? previousOption = null,
        WalkDecisions? previousDecisions = null
    )
    {
        var updating = id == plan.TripId;
        if (updating && plan.Revision == long.MaxValue)
            return TripErrors.RevisionExhausted;
        if (now < plan.UpdatedAt)
            now = plan.UpdatedAt;
        var days = plan
            .Days.Select(d => new TripDayInput(d.Date, d.Blocks.Select(b => b.ToInput()).ToArray()))
            .ToArray();
        if (next is not null)
        {
            if (source?.Flexibility is not null || source?.HotelWalk is not null)
            {
                if (previousOption is null || decisions?.HotelBlocks is not { } marks)
                    return TripErrors.CalendarConflict;
                var proposed = new WalkRebuild(
                    next.Flight.Id,
                    next.Hotel.Id,
                    decisions.Pinned.Select(p => p.Id).ToArray(),
                    decisions.Excluded.Select(p => p.Id).ToArray(),
                    decisions.WalkDates,
                    next.HotelEvent,
                    source
                );
                var bound = proposed.BindCalendar(plan, previousOption, previousDecisions);
                var shifted = source.PlannedBlocks(plan);
                if (
                    bound.IsError
                    || shifted.IsError
                    || !shifted.Value.SequenceEqual(marks)
                    || !decisions.Matches(next)
                )
                    return TripErrors.CalendarConflict;
                if (bound.Value.HotelWalk is { } hotelWalk)
                {
                    if (!hotelWalk.Matches(next))
                        return TripErrors.CalendarConflict;
                }
                else if (source.Flexibility is { } flex)
                {
                    var moved = marks.Single(b => b.BlockId == flex.BlockId);
                    var walkDay = next.Days.Single(d => d.Date == moved.Date);
                    if (
                        !MeetingSearch.PreservesProgramme(
                            previousOption,
                            next,
                            moved.Date,
                            flex.ReleasedPin
                        )
                        || !bound.Value.Search!.Free(
                            moved.Appointment.StartMinute - flex.BufferMinutes,
                            moved.Appointment.EndMinute
                        )
                        || !bound.Value.Search.Allows(walkDay, marks)
                        || moved.Appointment.StartMinute - bound.Value.Search.ReturnMinute(walkDay)
                            < flex.BufferMinutes
                    )
                        return TripErrors.CalendarConflict;
                    var changes = marks
                        .Where(b =>
                            b.BlockId == moved.BlockId
                            || b.WalkAfter && flex.FirstStartMinute is not null
                        )
                        .ToDictionary(b => b.BlockId);
                    var index = moved.Date.DayNumber - plan.Brief.StartDate.DayNumber;
                    var day = days[index];
                    days[index] = day with
                    {
                        Blocks = day
                            .Blocks.Select(b =>
                                changes.TryGetValue(b.BlockId, out var updated)
                                    ? b with
                                    {
                                        StartTime = updated.Start,
                                        EndTime = updated.End,
                                    }
                                    : b
                            )
                            .ToArray(),
                    };
                }
            }
            var appointment = next.HotelEvent;
            var old = days.SelectMany(d => d.Blocks)
                .SingleOrDefault(b => b.BlockId == previousBlock);
            if (
                appointment is null
                && old is { } removed
                && (
                    removed.Note is not null
                    || removed.Estimate is not null
                    || removed.Title != original?.CalendarTitle()
                )
            )
                return TripErrors.CalendarConflict;

            for (var i = 0; i < days.Length; i++)
            {
                var day = days[i];
                var blocks = day.Blocks.Where(b => b.BlockId != previousBlock).ToList();
                var walk = next.Days[i];
                if (blocks.Any(b => Overlaps(b, day.Date, appointment, walk, next)))
                    return TripErrors.CalendarConflict;
                if (appointment is not null && appointment.Date == day.Date)
                {
                    if (newBlock is null || blocks.Count >= 8)
                        return TripErrors.CalendarConflict;
                    var name =
                        old is not null && old.Title != original?.CalendarTitle()
                            ? old.Title
                            : appointment.CalendarTitle();
                    var entry = new TripBlockInput(
                        newBlock.Value,
                        name,
                        old?.Note,
                        appointment.Start,
                        appointment.End,
                        old?.Estimate
                    );
                    var index = Array.FindIndex(
                        day.Blocks.ToArray(),
                        b => b.BlockId == previousBlock
                    );
                    blocks.Insert(index < 0 ? blocks.Count : index, entry);
                }
                days[i] = new TripDayInput(day.Date, blocks);
            }
        }
        return TripPlan.Restore(
            id,
            plan.Owner,
            updating ? plan.Revision + 1 : 1,
            title,
            plan.Brief.ToInput(),
            plan.Destination,
            days,
            updating ? plan.CreatedAt : now,
            now,
            plan.ManualStays.Select(s => s.ToInput()).ToArray(),
            plan.ExpenseEstimates.ToInput()
        );
    }

    internal static bool Overlaps(
        TripBlockInput block,
        DateOnly date,
        HotelAppointment? appointment,
        OptionDay walk,
        TripOption option
    )
    {
        if (block.StartTime is null || block.EndTime is null)
            return false;
        static int Minute(string text) =>
            (int)
                TimeOnly
                    .ParseExact(text, "HH:mm", System.Globalization.CultureInfo.InvariantCulture)
                    .ToTimeSpan()
                    .TotalMinutes;
        var start = Minute(block.StartTime);
        var end = Minute(block.EndTime);
        if (
            appointment?.Date == date
            && start < appointment.EndMinute
            && end > appointment.StartMinute
        )
            return true;
        if (
            walk.Stops.Count > 0
            && start < Minute(walk.Stops[^1].End) + option.WalkToHotelMinutes
            && end > Minute(walk.Stops[0].Start) - option.HotelToWalkMinutes
        )
            return true;
        var leg =
            date == option.Days[0].Date ? option.Flight.Outbound
            : date == option.Days[^1].Date ? option.Flight.Inbound
            : null;
        if (leg is null)
            return false;
        var outbound = leg == option.Flight.Outbound;
        var from =
            (int)leg.DepartsAt.TimeOfDay.TotalMinutes
            - (outbound ? 0 : option.DepartureTransferMinutes);
        var until =
            (int)leg.ArrivesAt.TimeOfDay.TotalMinutes
            + (outbound ? option.ArrivalTransferMinutes : 0);
        return start < until && end > from;
    }
}
