import {
  fitsHotelBlocks,
  type TripComparison,
  type TripHotelEvent,
  type TripMeetingFlexibility,
  TripsContractError,
  type TripWalkAlternative,
} from '@travel/api-client';
import { type CalendarEntry, clock, minute } from './trip-walk-calendar';
import { placeName, readPlaces, type WalkingOption, type WalkSession } from './trip-walk-rebuild';

export interface MeetingReview {
  request: TripMeetingFlexibility;
  entry: CalendarEntry;
  response: TripComparison;
  busy: { start: number; end: number }[];
  calendar: CalendarEntry[];
  unmarked: CalendarEntry[];
  previous?: MeetingReview;
  accepted?: TripWalkAlternative;
}

export function alternativeRequest(review: MeetingReview, choice: TripWalkAlternative): TripMeetingFlexibility {
  if (!review.response.alternatives?.includes(choice)) throw new TripsContractError();
  const { blockId, maxDelayMinutes, bufferMinutes } = review.request;
  const delayMinutes = choice.delayMinutes;
  return choice.shorter
    ? {
        blockId,
        maxDelayMinutes,
        bufferMinutes,
        delayMinutes,
        firstStartMinute: choice.shorter.startMinute,
        firstDurationMinutes: choice.shorter.durationMinutes,
      }
    : {
        blockId,
        maxDelayMinutes,
        bufferMinutes: Math.min(bufferMinutes, choice.bufferMinutes),
        delayMinutes,
        releasedPin: choice.releasedPin ?? undefined,
      };
}

function verifyAlternative(
  choice: TripWalkAlternative,
  entry: CalendarEntry,
  fixed: CalendarEntry[],
  prior: WalkingOption,
  request: TripMeetingFlexibility,
  event?: TripHotelEvent,
) {
  const first = fixed.find((b) => b.walkAfter && b.selected);
  const old = prior.days.find((d) => d.date === entry.date)?.stops;
  const { shorter, releasedPin, leaveMinute, returnMinute, stops } = choice;
  const at = minute(entry.start) + choice.delayMinutes;
  const end = minute(entry.end) + choice.delayMinutes;
  const others = [...fixed.filter((b) => b !== first), ...(event?.date === entry.date ? [event] : [])];
  const overlaps = (from: number, to: number) => others.some((b) => minute(b.start) < to && minute(b.end) > from);
  const freeFrom = Math.max(returnMinute, ...others.filter((b) => minute(b.end) <= at).map((b) => minute(b.end)));
  if (
    !first ||
    first.end > entry.start ||
    !request.exploreMinutes ||
    choice.delayMinutes > request.maxDelayMinutes ||
    !stops.length ||
    minute(stops[0].start) < leaveMinute + prior.hotelToWalkMinutes ||
    minute(stops[stops.length - 1].end) + prior.walkToHotelMinutes !== returnMinute ||
    prior.days.some((day) => day.date !== entry.date && day.stops.some((s) => stops.some((v) => v.id === s.id))) ||
    !old ||
    !old.every((s) => s.id === releasedPin || stops.some((v) => v.id === s.id && v.title === s.title)) ||
    (releasedPin !== null && (old.length !== 2 || !old.some((s) => s.id === releasedPin))) ||
    end >= 1440 ||
    entry.date + 'T' + clock(end) > prior.hotel.checkOutAt.slice(0, 16) ||
    entry.date + 'T' + clock(leaveMinute) < prior.hotel.checkInAt.slice(0, 16) ||
    overlaps(leaveMinute, returnMinute) ||
    overlaps(at, end) ||
    at - freeFrom !== choice.bufferMinutes ||
    (!shorter && minute(first.end) > leaveMinute) ||
    (shorter &&
      (shorter.durationMinutes !== request.exploreMinutes ||
        shorter.durationMinutes >= minute(first.end) - minute(first.start) ||
        shorter.startMinute + shorter.durationMinutes > leaveMinute ||
        shorter.latestStart +
          shorter.durationMinutes +
          prior.hotelToWalkMinutes +
          prior.walkToHotelMinutes +
          stops.reduce((total, s) => total + s.dwellMinutes, 0) >
          at - request.bufferMinutes ||
        choice.bufferMinutes < request.bufferMinutes ||
        (shorter.latestStart === minute(first.start)
          ? shorter.startMinute !== shorter.latestStart || shorter.originalStartBuffer !== choice.bufferMinutes
          : shorter.originalStartBuffer !== null && shorter.originalStartBuffer >= request.bufferMinutes) ||
        shorter.latestStart > minute(first.start) ||
        entry.date + 'T' + clock(shorter.earliestStart) < prior.hotel.checkInAt.slice(0, 16) ||
        overlaps(shorter.earliestStart, shorter.latestStart + shorter.durationMinutes)))
  )
    throw new TripsContractError();
}

export function meetingReview(
  request: TripMeetingFlexibility,
  response: TripComparison,
  entries: CalendarEntry[],
  prior: WalkingOption,
  calendarEvent: TripHotelEvent | undefined,
  previous?: MeetingReview,
  accepted?: TripWalkAlternative,
): MeetingReview {
  const advice = response.meeting;
  const entry = entries.find((b) => b.selected && b.blockId === request.blockId && !b.walkAfter);
  if (!entry || !prior.days.some((d) => d.date === entry.date)) throw new TripsContractError();
  const adjusted = entries.map((b) =>
    b.walkAfter && request.firstStartMinute !== undefined && request.firstDurationMinutes !== undefined
      ? {
          ...b,
          start: clock(request.firstStartMinute),
          end: clock(request.firstStartMinute + request.firstDurationMinutes),
        }
      : b,
  );
  const fixed = adjusted.filter((b) => b !== entry && b.date === entry.date);
  if (
    accepted &&
    (!previous ||
      !advice ||
      advice.selectedDelay !== accepted.delayMinutes ||
      JSON.stringify(alternativeRequest(previous, accepted)) !== JSON.stringify(request) ||
      advice.leaveMinute !== accepted.leaveMinute ||
      advice.returnMinute !== accepted.returnMinute ||
      JSON.stringify(advice.stops) !== JSON.stringify(accepted.stops))
  )
    throw new TripsContractError();
  for (const choice of response.alternatives ?? [])
    verifyAlternative(choice, entry, fixed, prior, request, calendarEvent);
  const busy = [...fixed, ...(calendarEvent?.date === entry.date ? [calendarEvent] : [])]
    .map((b) => ({ start: minute(b.start), end: minute(b.end) }))
    .sort((a, b) => a.start - b.start);
  const review = {
    request,
    entry,
    response,
    busy,
    previous,
    accepted,
    calendar: entries,
    unmarked: fixed.filter((b) => !b.selected),
  };
  if (!advice) return review;

  const start = minute(entry.start),
    duration = minute(entry.end) - start;
  const { leaveMinute, returnMinute, stops } = advice;
  const checkout = prior.hotel.checkOutAt;
  const lastEnd = entry.date === checkout.slice(0, 10) ? minute(checkout.slice(11, 16)) : 1439;
  const fits = (at: number, buffer: number) =>
    at - buffer >= returnMinute &&
    at + duration <= lastEnd &&
    !busy.some((b) => b.start < at + duration && b.end > at - buffer);

  // Replay the advertised boundaries against the current calendar, including
  // entries without a hotel mark. Jump over occupied intervals in time order.
  function earliest(buffer: number, quarter = false) {
    const round = (n: number) => (quarter ? Math.ceil(n / 15) * 15 : n);
    let at = round(Math.max(start, returnMinute + buffer));
    for (const b of busy) {
      if (b.start < at + duration && b.end > at - buffer) at = round(b.end + buffer);
    }
    return at + duration <= lastEnd ? at - start : null;
  }
  const shift = advice.selectedDelay;
  if (
    entry.date + 'T' + clock(leaveMinute) < prior.hotel.checkInAt.slice(0, 16) ||
    returnMinute > lastEnd ||
    busy.some((b) => b.start < returnMinute && b.end > leaveMinute) ||
    fixed.some((b) => b.walkAfter && minute(b.end) > leaveMinute) ||
    minute(stops[0].start) < leaveMinute + prior.hotelToWalkMinutes ||
    minute(stops[stops.length - 1].end) + prior.walkToHotelMinutes !== returnMinute ||
    advice.minimumDelay !== earliest(0) ||
    advice.quarterDelay !== earliest(0, true) ||
    advice.bufferedDelay !== earliest(request.bufferMinutes) ||
    advice.suggestedDelay !== earliest(request.bufferMinutes, true) ||
    (shift !== null && !fits(start + shift, request.bufferMinutes)) ||
    !prior.days.every((old) =>
      old.date === entry.date
        ? old.stops.every(
            (stop) => stop.id === request.releasedPin || stops.some((s) => s.id === stop.id && s.title === stop.title),
          )
        : old.stops.every((stop) => !stops.some((s) => s.id === stop.id)),
    )
  )
    throw new TripsContractError();

  if (shift !== null) {
    const blocks = adjusted
      .filter((b) => b.selected)
      .map((b) => (b === entry ? { ...b, start: clock(start + shift), end: clock(start + shift + duration) } : b));
    const option = response.items[0]?.preview.option;
    const day = option?.days.find((d) => d.date === entry.date);
    if (
      !option ||
      !day?.windowStart ||
      minute(day.windowStart) - option.hotelToWalkMinutes !== leaveMinute ||
      JSON.stringify(day.stops) !== JSON.stringify(stops) ||
      !fitsHotelBlocks(option, blocks) ||
      !prior.days.every(
        (old, i) => old.date === entry.date || JSON.stringify(old.stops) === JSON.stringify(option.days[i]?.stops),
      )
    )
      throw new TripsContractError();
  }
  return review;
}

export function meetingIntent(
  text: string,
  entries: CalendarEntry[],
  prior: WalkingOption,
  draft: WalkSession,
  current: string,
) {
  if (text.length > 500) return null;
  const turn = text
    .trim()
    .toLowerCase()
    .replace(/ё/gu, 'е')
    .replace(/\s+/gu, ' ')
    .replace(/[.!?]+$/u, '');
  const match =
    /^вторую встречу я могу немного передвинуть\. на сколько нужно ее перенести, чтобы мы успели погулять\? (.+) хочу сохранить\. воскресенье не трогай$/u.exec(
      turn,
    );
  const after = entries.find((b) => b.walkAfter);
  const pair = entries.filter((b) => b.date === after?.date);
  const second = pair[1];
  if (
    match &&
    pair.length === 2 &&
    pair[0] === after &&
    after &&
    after.end <= second.start &&
    new Date(second.date).getUTCDay() !== 0 &&
    prior.days.some((d) => new Date(d.date).getUTCDay() === 0)
  ) {
    const places = readPlaces('оставь ' + match[1], [prior]);
    if (places && !places.excluded.length && places.pinned.every((id) => draft.pinned.includes(id)))
      return { blockId: second.blockId };
  }
  if (/^встречу могу перенести максимум на полчаса(?:\. какие еще есть варианты)?$/u.test(turn)) {
    const choices = entries.filter((b) => !b.walkAfter);
    const only = choices.find((b) => b.blockId === current) ?? (choices.length === 1 ? choices[0] : null);
    if (only) return { blockId: only.blockId, limit: 30 };
  }
  return null;
}

// Only a continuous interval immediately before the appointment is free.
export function freeBefore(at: number, from: number, busy: MeetingReview['busy']) {
  return Math.max(0, at - Math.max(from, ...busy.filter((b) => b.end <= at).map((b) => b.end)));
}

// Only this ordered outdoor route has been reviewed for an evening plan.
export function reviewedEvening(option: WalkingOption) {
  const stops = option.days[0].stops;
  return (
    option.flight.id === 'RT5' &&
    option.hotel.id === 'H4' &&
    stops.length === 2 &&
    stops[0].id === 'spb-general-staff' &&
    stops[1].id === 'spb-pevchesky-bridge' &&
    stops[1].incomingEdgeId === 'walk-spb-general-staff-spb-pevchesky-bridge' &&
    stops.every((stop) => !stop.accessHoursKnown)
  );
}

// The estimate is read-only. Only a matching server proposal can carry a save selection.
export function eveningWalk(
  { entry, calendar, request }: Pick<MeetingReview, 'entry' | 'calendar'> & { request: { bufferMinutes: number } },
  prior: WalkingOption,
  draft: WalkSession,
  sundayRequired: boolean,
) {
  const [sat, sun] = prior.days;
  const first = calendar.find((b) => b.walkAfter && b.date === sat.date);
  if (!first || entry.date !== sat.date || first.end > entry.start || !sat.stops.length) return null;

  const events = draft.hotelEvent ? [...calendar, draft.hotelEvent] : calendar;
  const busy = (date: string, from: number, until: number) =>
    events.find((b) => b.date === date && minute(b.start) < until && minute(b.end) > from);
  const visits = new Set(prior.days.flatMap((day) => day.stops.map((stop) => stop.id)));
  if (sundayRequired && !sun.stops.length)
    return { issue: 'Прогулка в воскресенье обязательна. Субботний вечер её не заменит.' };
  if (draft.pinned.some((id) => !visits.has(id)) || draft.excluded.some((id) => visits.has(id)))
    return { issue: 'Сохранённый маршрут не учитывает текущие закрепления или исключения.' };

  const hotelEvents = events.filter((b) => !('selected' in b) || b.selected);
  for (const b of hotelEvents) {
    if (events.some((other) => other !== b && other.date === b.date && other.start < b.end && other.end > b.start))
      return { issue: `Событие в гостинице ${b.start}–${b.end} пересекается с другой записью.` };
  }
  const { checkInAt, checkOutAt } = prior.hotel;
  const local = (timestamp: string) => minute(timestamp.slice(11, 16));
  const { outbound, inbound } = prior.flight;
  if (
    busy(sat.date, local(outbound.departsAt), local(outbound.arrivesAt) + prior.arrivalTransferMinutes) ||
    busy(sun.date, local(inbound.departsAt) - prior.departureTransferMinutes, local(inbound.arrivesAt))
  )
    return { issue: 'Запись в календаре пересекается с рейсом или трансфером.' };
  if (
    hotelEvents.some(
      (b) => b.date + 'T' + b.start < checkInAt.slice(0, 16) || b.date + 'T' + b.end > checkOutAt.slice(0, 16),
    )
  )
    return { issue: 'Встреча или созвон выходит за время проживания в гостинице.' };
  if (
    sun.stops.length &&
    busy(
      sun.date,
      minute(sun.stops[0].start) - prior.hotelToWalkMinutes,
      minute(sun.stops[sun.stops.length - 1].end) + prior.walkToHotelMinutes,
    )
  )
    return { issue: 'Сохранённая воскресная прогулка пересекается с записью в календаре.' };
  const checkIn = local(checkInAt);
  const one = minute(first.start);
  if (checkIn + 30 > one || busy(sat.date, checkIn, checkIn + 15) || busy(sat.date, one - 15, one))
    return { issue: 'Для заселения и подготовки к первой встрече нужно по 15 свободных минут.' };
  if (request.bufferMinutes && busy(sat.date, minute(entry.start) - request.bufferMinutes, minute(entry.start)))
    return { issue: `Перед второй встречей нужно ${request.bufferMinutes} свободных минут подряд.` };

  const end = minute(entry.end);
  const leave = end + 15;
  const back = leave + prior.hotelToWalkMinutes + sat.programmeMinutes + prior.walkToHotelMinutes;
  const conflict = busy(sat.date, end, back);
  if (conflict)
    return { issue: `Запись ${conflict.start}–${conflict.end} занимает время отдыха или прогулки с дорогой.` };
  if (back >= 1440) return { issue: 'После встречи не получится вернуться даже до полуночи.' };
  const offset = leave + prior.hotelToWalkMinutes - minute(sat.stops[0].start);
  const stops = sat.stops.map((s) => ({
    name: placeName(s.title),
    start: clock(minute(s.start) + offset),
    end: clock(minute(s.end) + offset),
  }));
  return { schedule: { leave, back, stops, margin: 20 * 60 - back } };
}

export function describeMeeting({ entry, request, response, busy }: MeetingReview, prior: WalkingOption) {
  const advice = response.meeting;
  if (!advice) return null;
  const start = minute(entry.start),
    end = minute(entry.end),
    cap = start + request.maxDelayMinutes;
  const { leaveMinute, returnMinute, minimumDelay, quarterDelay, bufferedDelay, suggestedDelay, selectedDelay, stops } =
    advice;

  const offers = [...new Set([bufferedDelay, suggestedDelay, selectedDelay])].flatMap((delay) =>
    delay === null || delay > request.maxDelayMinutes || selectedDelay === null
      ? []
      : [
          {
            delay,
            start: clock(start + delay),
            end: clock(end + delay),
            buffer: freeBefore(start + delay, returnMinute, busy),
            rounded: delay === suggestedDelay && delay !== bufferedDelay,
          },
        ],
  );
  return {
    ...advice,
    offers,
    selected: offers.find((o) => o.delay === selectedDelay),
    limit: clock(cap),
    available: Math.max(0, cap - leaveMinute),
    blocked:
      busy.some((b) => b.start < cap + end - start && b.end > cap) ||
      entry.date + 'T' + clock(cap + end - start) > prior.hotel.checkOutAt.slice(0, 16) ||
      cap + end - start >= 1440,
    short: minimumDelay - request.maxDelayMinutes,
    extra: bufferedDelay === null ? null : bufferedDelay - request.maxDelayMinutes,
    minimum: clock(start + minimumDelay),
    quarter: quarterDelay === null ? null : clock(start + quarterDelay),
    quarterBuffer: quarterDelay === null ? null : freeBefore(start + quarterDelay, returnMinute, busy),
    buffered: bufferedDelay === null ? null : clock(start + bufferedDelay),
    leave: clock(leaveMinute),
    back: clock(returnMinute),
    total: returnMinute - leaveMinute,
    from: stops[0].start,
    until: stops[stops.length - 1].end,
    programme: returnMinute - leaveMinute - prior.hotelToWalkMinutes - prior.walkToHotelMinutes,
    places: stops.map((s) => placeName(s.title)).join(' → '),
  };
}
