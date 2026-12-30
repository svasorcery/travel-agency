namespace Travel.Modules.Trips.Core.Options;

public sealed record HotelWalkRequest(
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

    public override string ToString() => nameof(HotelWalkRequest);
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

// Checkout is the existing hotel boundary. AirportMinute starts the full flight transfer reserve.
public sealed record CheckoutWalk(
    string Baggage,
    int? DropEndMinute,
    int? PickupMinute,
    int AirportMinute,
    int LeaveMinute,
    int ReturnMinute,
    int RequiredBufferMinutes,
    int BufferMinutes
)
{
    public override string ToString() => nameof(CheckoutWalk);
}

internal sealed class HotelWalkPlan
{
    internal StopWindow Window { get; }
    internal string? Conflict { get; }
    internal IReadOnlyList<HotelAppointment> Busy { get; }
    private readonly TripOption prior;
    internal int DayIndex { get; }
    internal DateOnly Date => prior.Days[DayIndex].Date;
    private readonly MorningWalk? morning;
    private readonly CheckoutWalk? checkout;

    internal HotelWalkPlan(
        TripPlan plan,
        TripOption prior,
        HotelWalkRequest request,
        HotelBlock first,
        HotelBlock second,
        bool afterCheckout
    )
    {
        this.prior = prior;
        DayIndex = afterCheckout ? 1 : 0;
        HotelAppointment[] Times(int index) =>
            plan.Days[index]
                .Blocks.Where(b => b.StartTime is not null && b.EndTime is not null)
                .Select(b => new HotelAppointment(
                    plan.Days[index].Date,
                    b.StartTime!,
                    b.EndTime!,
                    "personal"
                ))
                .ToArray();
        var saturday = Times(0);
        Busy = afterCheckout ? Times(DayIndex) : saturday;
        var arrival =
            (int)prior.Flight.Outbound.ArrivesAt.TimeOfDay.TotalMinutes
            + OptionSchedule.ArrivalTransfer;
        var checkIn = (int)prior.Hotel.CheckInAt.TimeOfDay.TotalMinutes;
        var storage = request.Baggage != "carry";
        var checkOut = (int)prior.Hotel.CheckOutAt.TimeOfDay.TotalMinutes;
        var airport =
            (int)prior.Flight.Inbound.DepartsAt.TimeOfDay.TotalMinutes
            - OptionSchedule.DepartureTransfer;
        var start = afterCheckout ? checkOut : arrival;
        var deadline = afterCheckout ? airport - 15 : checkIn;
        var dropEnd = start + (storage ? 15 : 0);
        var pickup = deadline - (storage ? 10 : 0);
        var ready = checkIn + 15;
        var firstStart = first.Appointment.StartMinute;
        var secondStart = second.Appointment.StartMinute;
        var free =
            secondStart
            - saturday
                .Where(b => b.EndMinute <= secondStart)
                .Select(b => b.EndMinute)
                .DefaultIfEmpty(first.Appointment.EndMinute)
                .Max();
        if (afterCheckout)
            checkout = new(
                request.Baggage,
                storage ? dropEnd : null,
                storage ? pickup : null,
                airport,
                0,
                0,
                request.BufferMinutes,
                free
            );
        else
            morning = new(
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

        static bool Taken(IReadOnlyList<HotelAppointment> entries, int from, int until) =>
            entries.Any(b => b.StartMinute < until && b.EndMinute > from);
        // A manual entry may overlap a meeting even if it is not marked at the hotel.
        bool DoubleBooked(HotelBlock meeting) =>
            plan.Days[0]
                .Blocks.Any(b =>
                    b.StartTime is not null
                    && b.EndTime is not null
                    && b.BlockId != meeting.BlockId
                    && string.CompareOrdinal(b.StartTime, meeting.End) < 0
                    && string.CompareOrdinal(b.EndTime, meeting.Start) > 0
                );
        Conflict =
            DoubleBooked(first) || DoubleBooked(second) ? "calendarConflict"
            : ready + 15 > firstStart
            || Taken(saturday, checkIn, ready)
            || Taken(saturday, firstStart - 15, firstStart)
                ? "checkInBusy"
            : free < request.BufferMinutes ? "meetingBuffer"
            : afterCheckout && prior.Days[DayIndex].Stops.Count > 0 ? "departureOccupied"
            : afterCheckout
            && Taken(Busy, airport, (int)prior.Flight.Inbound.ArrivesAt.TimeOfDay.TotalMinutes)
                ? "airportTravelBusy"
            : afterCheckout && Taken(Busy, deadline, airport) ? "airportBuffer"
            : Window.IsEmpty
                ? afterCheckout ? "departureUnavailable"
                    : "morningUnavailable"
            : storage && Taken(Busy, start, dropEnd) ? "dropOffBusy"
            : storage && Taken(Busy, pickup, deadline) ? "pickupBusy"
            : null;
    }

    internal bool KeepsVisits(OptionDay day, int index) =>
        index == DayIndex
            ? day.Stops.Count > 0
                && day.Stops.Select(s => s.Id).SequenceEqual(prior.Days[0].Stops.Select(s => s.Id))
        : checkout is not null ? day.Stops.Count == 0
        : day.Stops.SequenceEqual(prior.Days[index].Stops);

    internal TripOption Schedule(TripOption option)
    {
        var day = option.Days[DayIndex];
        var leave = HotelAppointment.Minute(day.WindowStart!) - option.HotelToWalkMinutes;
        var back = HotelAppointment.Minute(day.Stops[^1].End) + option.WalkToHotelMinutes;
        return option with
        {
            Morning = morning is null
                ? null
                : morning with
                {
                    LeaveMinute = leave,
                    ReturnMinute = back,
                },
            AfterCheckout = checkout is null
                ? null
                : checkout with
                {
                    LeaveMinute = leave,
                    ReturnMinute = back,
                },
        };
    }

    internal bool Matches(TripOption next)
    {
        if (
            Conflict is not null
            || prior.Flight != next.Flight
            || prior.Hotel != next.Hotel
            || !prior.Price.Components.SequenceEqual(next.Price.Components)
            || prior.Price.KnownSubtotal != next.Price.KnownSubtotal
            || next.Days.Count != prior.Days.Count
            || next.Days.Where((day, index) => !KeepsVisits(day, index)).Any()
            || next.Days[DayIndex].WindowStart is null
        )
            return false;
        var expected = Schedule(next);
        var leave = expected.Morning?.LeaveMinute ?? expected.AfterCheckout!.LeaveMinute;
        var back = expected.Morning?.ReturnMinute ?? expected.AfterCheckout!.ReturnMinute;
        return next.Morning == expected.Morning
            && next.AfterCheckout == expected.AfterCheckout
            && leave >= Window.Start
            && back <= Window.End
            && !Busy.Any(b => b.StartMinute < back && b.EndMinute > leave);
    }
}
