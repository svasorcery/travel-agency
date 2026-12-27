using System.Globalization;

namespace Travel.Modules.Trips.Core.Options;

/// <summary>A same-day commitment at the hotel in destination local time.</summary>
public sealed record HotelAppointment(DateOnly Date, string Start, string End, string Kind)
{
    internal int StartMinute => Minute(Start);
    internal int EndMinute => Minute(End);

    public bool IsValid() =>
        Kind is "call" or "meeting" or "personal" && !DayLocalTimeRange.Create(Start, End).IsError;

    public bool Fits(OptionHotel stay) =>
        IsValid()
        && Date.ToDateTime(TimeOnly.MinValue).AddMinutes(StartMinute) >= stay.CheckInAt.DateTime
        && Date.ToDateTime(TimeOnly.MinValue).AddMinutes(EndMinute) <= stay.CheckOutAt.DateTime;

    public string CalendarTitle() =>
        Kind switch
        {
            "call" => "Созвон в гостинице",
            "meeting" => "Встреча в гостинице",
            _ => "Личное время в гостинице",
        };

    internal static int Minute(string value) =>
        (int)
            TimeOnly
                .ParseExact(value, "HH:mm", CultureInfo.InvariantCulture)
                .ToTimeSpan()
                .TotalMinutes;

    public override string ToString() => nameof(HotelAppointment);
}
