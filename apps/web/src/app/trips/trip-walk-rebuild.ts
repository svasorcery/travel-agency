import type { TripComparison, TripOptionPreview, TripWalkRebuild } from '@travel/api-client';
import { displayAmount, optionCosts, savings } from './trip-option-comparison';

export type WalkingOption = NonNullable<TripOptionPreview['option']>;
export type WalkCard = TripComparison['items'][number];
export type PlaceMark = 'pinned' | 'excluded';
export interface WalkDraft {
  original?: number;
  target: number;
  pinned: string[];
  excluded: string[];
}
export type WalkSession = WalkDraft & {
  phase: 'edit' | 'loading' | 'review' | 'accepted';
  candidate?: WalkCard;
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

export function walkRequest(target: WalkingOption, draft: WalkDraft, weekdays: number[]): TripWalkRebuild | null {
  const walkDates = target.days.filter((day) => weekdays.includes(new Date(day.date).getUTCDay())).map((d) => d.date);
  if (walkDates.length !== weekdays.length) return null;
  return {
    flightId: target.flight.id,
    hotelId: target.hotel.id,
    pinned: draft.pinned,
    excluded: draft.excluded,
    walkDates,
  };
}

export function samePackage(previous: WalkCard, candidate: WalkCard): boolean {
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
      (day, i) => (day.emptyReason === 'noWalkingWindow') === (b.option?.days[i].emptyReason === 'noWalkingWindow'),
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
