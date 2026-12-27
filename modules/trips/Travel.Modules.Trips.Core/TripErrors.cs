using ErrorOr;

namespace Travel.Modules.Trips.Core;

public static class TripErrors
{
    public static Error InvalidInput =>
        Error.Validation("Trips.InvalidInput", "The trip request is invalid.");
    public static Error SelectionUnavailable =>
        Error.Conflict("Trips.SelectionUnavailable", "This selection can no longer create a plan.");
    public static Error Forbidden =>
        Error.Forbidden("Trips.Forbidden", "Trip access is forbidden.");
    public static Error NotFound =>
        Error.NotFound("Trips.NotFound", "The trip plan was not found.");
    public static Error Unavailable =>
        Error.Failure("Trips.Unavailable", "Trips is temporarily unavailable.");
    public static Error CalendarConflict =>
        Error.Conflict("Trips.CalendarConflict", "The calendar needs review.");
    public static Error LinkedPlan =>
        Error.Conflict("Trips.LinkedPlan", "Linked journeys cannot be rebuilt.");
    public static Error RevisionMismatch =>
        Error.Conflict("Trips.RevisionMismatch", "The saved revision has changed.");
    public static Error FlightLinkLimitReached =>
        Error.Conflict(
            "Trips.FlightLinkLimitReached",
            "The trip already has four linked flight orders."
        );
    public static Error CapacityExceeded =>
        Error.Conflict("Trips.CapacityExceeded", "The owner plan capacity has been reached.");
    public static Error DateRangeWouldDropBlocks =>
        Error.Conflict(
            "Trips.DateRangeWouldDropBlocks",
            "Move or remove blocks before shortening the date range."
        );
    public static Error BriefChangeRequiresEmptyPlan =>
        Error.Conflict(
            "Trips.BriefChangeRequiresEmptyPlan",
            "Clear blocks before changing destination or currency."
        );
    public static Error CurrencyChangeRequiresClearingExpenses =>
        Error.Conflict(
            "Trips.CurrencyChangeRequiresClearingExpenses",
            "Clear trip expenses before changing currency."
        );
    public static Error DateRangeWouldExcludeStay =>
        Error.Conflict(
            "Trips.DateRangeWouldExcludeStay",
            "Both stay dates must be inside the trip range."
        );
    public static Error ManualStaysOverlap =>
        Error.Conflict("Trips.ManualStaysOverlap", "Manual stays cannot share the same night.");
    public static Error PlanVersionRequired =>
        Error.Conflict("Trips.PlanVersionRequired", "This trip needs the current workspace.");
    public static Error DestinationChangeRequiresRemovingStay =>
        Error.Conflict(
            "Trips.DestinationChangeRequiresRemovingStay",
            "Save removal of the stay before changing the destination."
        );
    public static Error RevisionExhausted =>
        Error.Conflict("Trips.RevisionExhausted", "This plan cannot accept further revisions.");
    public static Error PlanTooLarge =>
        Error.Validation("Trips.PlanTooLarge", "The complete trip plan exceeds the size limit.");
    public static Error InvalidCursor =>
        Error.Validation("Trips.InvalidCursor", "The trip list cursor is invalid.");
}
