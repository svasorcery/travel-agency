namespace Travel.Modules.Trips.Core.Options;

// Snapshot only the confirmed interval. Titles, notes and money belong to the workspace.
public sealed record HotelBlock(
    Guid BlockId,
    DateOnly Date,
    string Start,
    string End,
    bool WalkAfter
)
{
    internal HotelAppointment Appointment => new(Date, Start, End, "personal");

    public override string ToString() => nameof(HotelBlock);

    public static bool MatchesSource(IReadOnlyList<HotelBlock>? blocks, RebuildSource? source)
    {
        if (source?.HotelBlockIds is not { } ids)
            return blocks is null or { Count: 0 };
        return blocks is not null
            && ids.Count == blocks.Count
            && blocks.All(b =>
                b is not null
                && ids.Contains(b.BlockId)
                && b.WalkAfter
                    == (source.BeforeCheckIn is null && source.WalkAfterBlockId == b.BlockId)
            );
    }

    internal static bool Matches(IReadOnlyList<HotelBlock>? blocks, TripOption option)
    {
        if (blocks is null)
            return true;
        if (
            blocks.Count is 0 or > RebuildSource.MaximumBlocks
            || blocks.Any(b =>
                b is null || b.BlockId == Guid.Empty || !b.Appointment.Fits(option.Hotel)
            )
            || blocks.DistinctBy(b => b.BlockId).Count() != blocks.Count
            || blocks.Count(b => b.WalkAfter) > 1
            || Overlap(
                blocks
                    .Select(b => b.Appointment)
                    .Concat(option.HotelEvent is null ? [] : [option.HotelEvent])
            )
        )
            return false;
        foreach (var block in blocks)
        {
            var day = option.Days.FirstOrDefault(d => d.Date == block.Date);
            if (day is null || (block.WalkAfter && day.Stops.Count == 0))
                return false;
            if (day.WindowStart is null || day.WindowEnd is null)
                continue;
            var interval = block.Appointment;
            var leave = HotelAppointment.Minute(day.WindowStart) - option.HotelToWalkMinutes;
            var back = HotelAppointment.Minute(day.WindowEnd) + option.WalkToHotelMinutes;
            if (leave < interval.EndMinute && (block.WalkAfter || back > interval.StartMinute))
                return false;
        }
        return true;
    }

    internal static bool Overlap(IEnumerable<HotelAppointment> appointments)
    {
        HotelAppointment? previous = null;
        foreach (
            var item in appointments
                .OrderBy(a => a.Date)
                .ThenBy(a => a.Start, StringComparer.Ordinal)
        )
        {
            if (previous?.Date == item.Date && previous.EndMinute > item.StartMinute)
                return true;
            previous = item;
        }
        return false;
    }
}
