import type { TripHotelEvent } from '@travel/api-client';
import { type CalendarEntry, minute } from './trip-walk-calendar';

export interface MeetingCalendar {
  entries: CalendarEntry[];
  calendarEvent?: TripHotelEvent;
  secondBlockId: string;
  checkInAt: string;
}

function rideMinutes(text: string) {
  const value = text.trim();
  return /^\d{1,4}$/.test(value) && Number(value) < 1440 ? Number(value) : null;
}

// A hypothetical stay does not change the checked calendar or create a selectable walk.
export function meetingJourneys(
  { entries, calendarEvent, secondBlockId, checkInAt }: MeetingCalendar,
  checked: { leave: number; deadline: number } | undefined,
  duration: number,
  outbound: string,
  inbound: string,
) {
  const date = checkInAt.slice(0, 10);
  const meetings = entries.filter((b) => b.selected && b.date === date);
  const first = meetings.find((b) => b.walkAfter);
  const second = meetings.find((b) => b.blockId === secondBlockId && !b.walkAfter);
  if (meetings.length !== 2 || !first || !second || first.blockId === second.blockId || first.end > second.start)
    return null;

  const start = minute(first.start);
  const checkIn = minute(checkInAt.slice(11, 16));
  const depart = checkIn + 15;
  const prepare = start - 15;
  const end = minute(second.end);
  const out = rideMinutes(outbound);
  const back = rideMinutes(inbound);
  const validOut = out !== null && depart + out < 1440 && prepare >= out;
  const validBack = back !== null && end + back + 15 + duration < 1440;
  const invalidOut = !!outbound.trim() && !validOut;
  const invalidBack = !!inbound.trim() && !validBack;
  const events = calendarEvent ? [...entries, calendarEvent] : entries;
  // An alternative check-in can occupy a different interval from the saved one.
  const conflict =
    validOut &&
    events.find(
      (b) =>
        b.date === date &&
        b !== first &&
        b !== second &&
        ((minute(b.start) < depart + out && minute(b.end) > checkIn) ||
          (minute(b.start) < start && minute(b.end) > prepare)),
    );
  const outward = validOut
    ? {
        depart,
        arrive: depart + out,
        margin: prepare - depart - out,
        finishBy: prepare - out,
        conflict: conflict ? `${conflict.start}–${conflict.end}` : null,
      }
    : null;

  // The checked window already accounts for the required buffer, appointments and 20:00 limit.
  const window = checked?.leave === end + 15 ? checked : null;
  let evening = null;
  if (window && validBack) {
    const leave = window.leave + back;
    const finishBy = window.deadline - back - 15 - duration;
    evening = {
      depart: end,
      arrive: end + back,
      leave,
      end: leave + duration,
      deadline: window.deadline,
      margin: window.deadline - leave - duration,
      finishBy: finishBy > minute(second.start) ? finishBy : null,
    };
  }
  const reached = !!outward && !outward.conflict && outward.margin >= 0;
  return {
    outward,
    evening,
    travelMinutes: validOut && validBack ? out + back : null,
    invalidOut,
    invalidBack,
    firstStart: start,
    checked: !!window,
    reached,
    fits: reached && !!evening && evening.margin >= 0,
  };
}
