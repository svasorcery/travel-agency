namespace Travel.Modules.Trips.Core.Options;

public sealed record BeforeCheckInRequest(
    Guid SecondBlockId,
    int BufferMinutes,
    string Baggage,
    bool ReplaceWalkAfter
)
{
    public bool IsValid() =>
        SecondBlockId != Guid.Empty
        && BufferMinutes is >= 0 and < 1440
        && Baggage is "estimate" or "hotel" or "carry"
        && ReplaceWalkAfter;

    public override string ToString() => nameof(BeforeCheckInRequest);
}

// Times are local to the arrival date. Storage is reported by the traveler.
public sealed record MorningWalk(
    string Baggage,
    int ArrivalMinute,
    int? DropEndMinute,
    int? PickupMinute,
    int CheckInDoneMinute,
    int LeaveMinute,
    int ReturnMinute,
    int RequiredBufferMinutes,
    int BufferMinutes
)
{
    public override string ToString() => nameof(MorningWalk);
}

internal sealed class MorningPlan
{
    internal StopWindow Window { get; }
    internal string? Conflict { get; }
    internal IReadOnlyList<HotelAppointment> Busy { get; }
    private readonly TripOption prior;
    private readonly MorningWalk times;

    internal MorningPlan(
        TripPlan plan,
        TripOption prior,
        BeforeCheckInRequest request,
        HotelBlock first,
        HotelBlock second
    )
    {
        this.prior = prior;
        var timed = plan.Days[0]
            .Blocks.Where(b => b.StartTime is not null && b.EndTime is not null);
        Busy = timed
            .Select(b => new HotelAppointment(first.Date, b.StartTime!, b.EndTime!, "personal"))
            .ToArray();
        var arrival =
            (int)prior.Flight.Outbound.ArrivesAt.TimeOfDay.TotalMinutes
            + OptionSchedule.ArrivalTransfer;
        var checkIn = (int)prior.Hotel.CheckInAt.TimeOfDay.TotalMinutes;
        var storage = request.Baggage != "carry";
        var dropEnd = arrival + (storage ? 15 : 0);
        var pickup = checkIn - (storage ? 10 : 0);
        var ready = checkIn + 15;
        var firstStart = first.Appointment.StartMinute;
        var secondStart = second.Appointment.StartMinute;
        var free =
            secondStart
            - Busy.Where(b => b.EndMinute <= secondStart)
                .Select(b => b.EndMinute)
                .DefaultIfEmpty(first.Appointment.EndMinute)
                .Max();
        times = new(
            request.Baggage,
            arrival,
            storage ? dropEnd : null,
            storage ? pickup : null,
            ready,
            0,
            0,
            request.BufferMinutes,
            free
        );
        Window = new(Math.Max(600, dropEnd), Math.Min(1080, pickup));

        bool Taken(int from, int until) =>
            Busy.Any(b => b.StartMinute < until && b.EndMinute > from);
        // A manual entry may overlap a meeting even if it is not marked at the hotel.
        bool DoubleBooked(HotelBlock meeting) =>
            timed.Any(b =>
                b.BlockId != meeting.BlockId
                && string.CompareOrdinal(b.StartTime, meeting.End) < 0
                && string.CompareOrdinal(b.EndTime, meeting.Start) > 0
            );
        Conflict =
            DoubleBooked(first) || DoubleBooked(second) ? "calendarConflict"
            : ready + 15 > firstStart || Taken(checkIn, ready) || Taken(firstStart - 15, firstStart)
                ? "checkInBusy"
            : free < request.BufferMinutes ? "meetingBuffer"
            : Window.IsEmpty ? "morningUnavailable"
            : storage && Taken(arrival, dropEnd) ? "dropOffBusy"
            : storage && Taken(pickup, checkIn) ? "pickupBusy"
            : null;
    }

    internal bool KeepsVisits(OptionDay day, int index) =>
        index == 0
            ? day.Stops.Count > 0
                && day.Stops.Select(s => s.Id).SequenceEqual(prior.Days[0].Stops.Select(s => s.Id))
            : day.Stops.SequenceEqual(prior.Days[index].Stops);

    internal MorningWalk Schedule(OptionDay day, int approach, int back) =>
        times with
        {
            LeaveMinute = HotelAppointment.Minute(day.WindowStart!) - approach,
            ReturnMinute = HotelAppointment.Minute(day.Stops[^1].End) + back,
        };

    internal bool Matches(TripOption next)
    {
        if (
            Conflict is not null
            || next.Morning is not { } morning
            || prior.Flight != next.Flight
            || prior.Hotel != next.Hotel
            || !prior.Price.Components.SequenceEqual(next.Price.Components)
            || prior.Price.KnownSubtotal != next.Price.KnownSubtotal
            || next.Days.Count != prior.Days.Count
            || next.Days.Where((day, index) => !KeepsVisits(day, index)).Any()
            || next.Days[0].WindowStart is null
        )
            return false;
        var expected = Schedule(next.Days[0], next.HotelToWalkMinutes, next.WalkToHotelMinutes);
        return morning == expected
            && expected.LeaveMinute >= Window.Start
            && expected.ReturnMinute <= Window.End
            && !Busy.Any(b =>
                b.StartMinute < expected.ReturnMinute && b.EndMinute > expected.LeaveMinute
            );
    }
}
