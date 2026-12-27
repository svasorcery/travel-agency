import type { TripComparison, TripHotelEvent, TripOptionPreview, TripWalkRebuild } from '@travel/api-client';
import { displayAmount, optionCosts, savings } from './trip-option-comparison';

export type WalkingOption = NonNullable<TripOptionPreview['option']>;
export type WalkCard = TripComparison['items'][number];
export type PlaceMark = 'pinned' | 'excluded';
export interface WalkDraft {
  original?: number;
  target: number;
  pinned: string[];
  excluded: string[];
  hotelEvent?: TripHotelEvent;
}
export interface EventOutcome {
  card?: WalkCard;
  reason?: string;
}
export type WalkSession = WalkDraft & {
  phase: 'edit' | 'loading' | 'review' | 'accepted';
  candidate?: WalkCard;
  outcomes?: EventOutcome[];
  places: ReturnType<typeof displayedPlaces>;
  previous?: WalkDraft & { option: WalkingOption };
  message?: string;
};

export function placeName(title: string) {
  return title.split(' — ')[0].trim();
}
export function displayedPlaces(options: WalkingOption[], known: { id: string; name: string }[] = []) {
  const places = new Map(known.map(({ id, name }) => [id, name]));
  for (const option of options)
    for (const day of option.days) for (const stop of day.stops) places.set(stop.id, placeName(stop.title));
  return Array.from(places, ([id, name]) => ({ id, name }));
}
export function walkPrice(option: WalkingOption) {
  const { totals, incomplete } = optionCosts(option);
  return !incomplete && totals.length === 1
    ? displayAmount(totals[0].amount, totals[0].currency)
    : 'Цена не определена';
}

const normalize = (value: string) => value.toLowerCase().replace(/ё/gu, 'е').trim().replace(/\s+/gu, ' ');
const aliases: Record<string, string> = {
  'арку главного штаба': 'арка главного штаба',
  'дворцовую площадь': 'дворцовая площадь',
};

// Only accept complete lists of unambiguous displayed names. Text never reaches the API.
export function readPlaces(text: string, options: WalkingOption[], original?: number): WalkDraft | null {
  if (text.length > 500) return null;
  const turn = normalize(text).replace(/[.!?]+$/u, '');
  const match =
    /^(?:(?:хочу |можно |давай )?(?:по)?дешевле,? (?:но )?)?(?:обязательно )?(оставь|сохрани|закрепи|исключи|убери) (.+)$/u.exec(
      turn,
    );
  if (!match) return null;
  const base = original ?? 0;
  let target = base;
  if (turn.includes('дешевле')) {
    const difference = savings(options);
    if (!difference || difference.cheaper === base) return null;
    target = difference.cheaper;
  }
  const places = displayedPlaces(options);
  const draft: WalkDraft = { original, target, pinned: [], excluded: [] };
  const clauses = (match[1] + ' ' + match[2]).split(/,? (?:а |и )?(?=(?:оставь|сохрани|закрепи|исключи|убери) )/u);
  for (const clause of clauses) {
    const words = clause.split(' ');
    const action = words.shift();
    const list = action === 'исключи' || action === 'убери' ? draft.excluded : draft.pinned;
    for (const part of words.join(' ').split(/, ?| и /u)) {
      const matches = places.filter((p) => normalize(p.name) === (aliases[part] ?? part));
      if (matches.length !== 1) return null;
      const id = matches[0].id;
      if (draft.pinned.includes(id) || draft.excluded.includes(id)) return null;
      list.push(id);
    }
  }
  return draft;
}

export function readHotelEvent(text: string, options: WalkingOption[], original?: number): WalkDraft | null {
  if (text.length > 500) return null;
  const turn = normalize(text)
    .replace(/[.!?]+$/u, '')
    .replace(/\. какой вариант мне подойдет$/u, '');
  const match =
    /^(?:в|во) ([а-я]+) с (\d{1,2}:\d{2}) до (\d{1,2}:\d{2}) (?:у меня )?(созвон|встреча) (?:из гостиницы|в гостинице|из отеля|в отеле)(?:[.,]? (?:хочу оставить|оставь|сохрани) (.+))?$/u.exec(
      turn,
    );
  if (!match) return null;
  const weekday = ['воскресенье', 'понедельник', 'вторник', 'среду', 'четверг', 'пятницу', 'субботу'].indexOf(match[1]);
  const date = options[0]?.days.find((d) => new Date(d.date).getUTCDay() === weekday)?.date;
  const start = match[2].padStart(5, '0'),
    end = match[3].padStart(5, '0');
  if (!date || ![start, end].every((t) => /^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(t))) return null;
  const draft = match[5]
    ? readPlaces('оставь ' + match[5], options, original)
    : { original, target: original ?? 0, pinned: [], excluded: [] };
  return draft
    ? { ...draft, hotelEvent: { date, start, end, kind: match[4] === 'созвон' ? 'call' : 'meeting' } }
    : null;
}

export function defaultHotelEvent(date: string): TripHotelEvent {
  return { date, start: '10:00', end: '10:30', kind: 'call' };
}

export function removingOnlyEvent(plan: WalkSession) {
  return !!plan.previous?.hotelEvent && !plan.hotelEvent && !plan.pinned.length && !plan.excluded.length;
}

export function eventIssue(event?: TripHotelEvent) {
  if (!event) return '';
  if (!event.start || !event.end || !event.date) return 'Укажите дату, начало и окончание события.';
  if (event.start >= event.end) return 'Событие должно закончиться позже начала в тот же день.';
  return '';
}

function minutes(time: string) {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

export function hotelReturn(option: WalkingOption, day: WalkingOption['days'][number]) {
  const event = option.hotelEvent;
  const last = day.stops.at(-1);
  if (!event || event.date !== day.date || day.date !== option.hotel.checkOutAt.slice(0, 10) || !last || !day.windowEnd)
    return '';
  const checkout = option.hotel.checkOutAt.slice(11, 16);
  // Window end already deducts this route's return journey from the binding deadline.
  const limit = Math.min(1080, minutes(checkout), day.windowEnd <= event.start ? minutes(event.start) : 1440);
  const back = limit - minutes(day.windowEnd);
  const arrival = minutes(last.end) + back;
  if (back < 0 || arrival > limit) return '';
  const clock = [Math.floor(arrival / 60), arrival % 60].map((n) => String(n).padStart(2, '0')).join(':');
  return `Возвращение к ${clock} · выезд в ${checkout}`;
}

export function eventConflict(option: WalkingOption, walk: TripWalkRebuild, reasons: string[], pace: string) {
  if (reasons.includes('timeIncompatible')) return 'Событие выходит за время проживания. Проверьте заезд и выезд.';
  if (!reasons.includes('noWalks') || !walk.hotelEvent) return 'Вариант недоступен для этих условий.';
  const event = walk.hotelEvent;
  const available = option.days.filter((d) => d.emptyReason !== 'noWalkingWindow');
  const limit = pace === 'relaxed' ? 2 : pace === 'balanced' ? 3 : 4;
  if (
    walk.walkDates.some((date) => !available.some((d) => d.date === date)) ||
    walk.pinned.length > limit * available.length
  )
    return conflictMessage(option, walk, pace);
  const onlyDay = available.length === 1 && available[0].date === event.date;
  const required = walk.walkDates.includes(event.date);
  const label = new Date(event.date).toLocaleDateString('ru-RU', { weekday: 'long', timeZone: 'UTC' });
  if (onlyDay || required) {
    const start =
      event.date === option.hotel.checkInAt.slice(0, 10)
        ? Math.max(600, minutes(option.hotel.checkInAt.slice(11, 16)))
        : 600;
    const departure = event.date === option.hotel.checkOutAt.slice(0, 10);
    const checkout = option.hotel.checkOutAt.slice(11, 16);
    const end = departure ? Math.min(minutes(checkout), 1080) : 1080;
    const before = Math.max(0, Math.min(end, minutes(event.start)) - start);
    const after = Math.max(0, end - Math.max(start, minutes(event.end)));
    const road = option.hotelToWalkMinutes + option.walkToHotelMinutes;
    const prefix = onlyDay ? `Единственный день для прогулки — ${label}.` : `Обязательный день прогулки — ${label}.`;
    if (!before && !after) return `${prefix} Событие ${event.start}–${event.end} занимает всё доступное время.`;
    if (option.hotel.id === 'H4' && before <= road && after <= road)
      return `${prefix} До события есть ${before} мин, после него${departure ? ' до выезда в ' + checkout : ''} — ${after} мин. Только дорога туда и обратно занимает ${road} мин.`;
    if (required)
      return `${prefix} При событии ${event.start}–${event.end} не удаётся совместить прогулку и дорогу в обе стороны со всеми условиями.`;
  }
  if (!walk.pinned.length)
    return 'Нет подходящей прогулки с учётом события, дороги и выбранных условий. Измените время или выберите другой рейс.';
  return conflictMessage(option, walk, pace);
}

export function walkRequest(target: WalkingOption, draft: WalkDraft, weekdays: number[]): TripWalkRebuild | null {
  const walkDates = target.days.filter((day) => weekdays.includes(new Date(day.date).getUTCDay())).map((d) => d.date);
  if (walkDates.length !== weekdays.length) return null;
  return {
    flightId: target.flight.id,
    hotelId: target.hotel.id,
    pinned: draft.pinned,
    excluded: draft.excluded,
    walkDates,
    ...(draft.hotelEvent ? { hotelEvent: draft.hotelEvent } : {}),
  };
}

export function samePackage(previous: WalkCard, candidate: WalkCard, hotelDates: string[] = []): boolean {
  const a = previous.preview,
    b = candidate.preview;
  return (
    !!a.option &&
    !!b.option &&
    a.policyVersion === b.policyVersion &&
    a.datasetHash === b.datasetHash &&
    a.catalogueVersion === b.catalogueVersion &&
    Date.parse(a.asOfUtc) === Date.parse(b.asOfUtc) &&
    a.option.arrivalTransferMinutes === b.option.arrivalTransferMinutes &&
    a.option.departureTransferMinutes === b.option.departureTransferMinutes &&
    a.option.days.every(
      (day, i) =>
        (day.emptyReason === 'noWalkingWindow') === (b.option?.days[i].emptyReason === 'noWalkingWindow') ||
        ((day.date === b.option?.hotelEvent?.date || hotelDates.includes(day.date)) &&
          b.option?.days[i].emptyReason === 'noWalkingWindow'),
    ) &&
    JSON.stringify([a.option.flight, a.option.hotel, a.option.price]) ===
      JSON.stringify([b.option.flight, b.option.hotel, b.option.price])
  );
}

export function conflictMessage(target: WalkingOption, walk: TripWalkRebuild, pace: string) {
  const closed = target.days.find((day) => walk.walkDates.includes(day.date) && day.emptyReason === 'noWalkingWindow');
  if (closed) {
    const weekday = new Date(closed.date).toLocaleDateString('ru-RU', { weekday: 'long', timeZone: 'UTC' });
    return `Для обязательной прогулки нет времени (${weekday}, ${closed.date.slice(8)}.${closed.date.slice(5, 7)}). Выберите другой рейс или вернитесь к исходным условиям.`;
  }
  const available = target.days.filter((day) => day.emptyReason !== 'noWalkingWindow').length;
  const limit = pace === 'relaxed' ? 2 : pace === 'balanced' ? 3 : 4;
  if (walk.pinned.length > limit * available)
    return `Закреплено мест — ${walk.pinned.length}. В выбранном темпе доступно не больше ${limit} за день. Дней для прогулок — ${available}. Снимите часть закреплений или выберите другой рейс.`;
  return 'Не удалось соединить все обязательные места с учётом времени, переходов и исключений. Измените условия или выберите другой рейс.';
}
