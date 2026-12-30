import type { TripHotelBlock, TripHotelEvent, TripWalkRebuild } from '@travel/api-client';
import { eventIssue, readHotelEvent, readPlaces, type WalkDraft, type WalkingOption } from './trip-walk-rebuild';

export interface CalendarEntry extends TripHotelBlock {
  title: string;
  selected: boolean;
}

// Match only complete instructions against a unique timed entry. Never inspect a block's text.
export function laterWalk(text: string, draft: WalkDraft, options: WalkingOption[], entries: CalendarEntry[]) {
  const call = draft.hotelEvent;
  if (text.length > 500 || call?.kind !== 'call' || eventIssue(call) || new Date(call.date).getUTCDay() !== 0)
    return null;
  const turn = text
    .toLowerCase()
    .trim()
    .replace(/ё/gu, 'е')
    .replace(/\s+/gu, ' ')
    .replace(/[.!?]+$/u, '');
  const match = /^(.+?)\. перенеси прогулку на попозже\. (.+) (?:оставь|сохрани)\. воскресный созвон не трогай$/u.exec(
    turn,
  );
  if (!match) return null;
  const first = readHotelEvent(match[1], options);
  const event = first?.hotelEvent;
  const places = readPlaces('оставь ' + match[2], options);
  if (
    !first ||
    event?.kind !== 'meeting' ||
    first.excluded.length ||
    !places ||
    places.excluded.length ||
    [...first.pinned, ...places.pinned].some((id) => draft.excluded.includes(id))
  )
    return null;
  const matches = entries.filter((b) => b.date === event.date && b.start === event.start && b.end === event.end);
  if (matches.length !== 1 || entries.some((b) => b.walkAfter && b !== matches[0])) return null;
  return {
    entries: entries.map((b) => (b === matches[0] ? { ...b, selected: true, walkAfter: true } : b)),
    pinned: [...new Set([...draft.pinned, ...first.pinned, ...places.pinned])],
  };
}

export function minute(text: string) {
  return Number(text.slice(0, 2)) * 60 + Number(text.slice(3, 5));
}

export function clock(value: number) {
  return [Math.floor(value / 60), value % 60].map((n) => String(n).padStart(2, '0')).join(':');
}

export function hotelWalkDetails(
  option: WalkingOption | null | undefined,
  entries: CalendarEntry[],
  call?: TripHotelEvent,
) {
  const schedule = option?.morning ?? option?.afterCheckout;
  if (!option || !schedule) return;
  const day = option.days[option.afterCheckout ? 1 : 0];
  const airport = option.afterCheckout?.airportMinute;
  const until = airport !== undefined ? airport - 15 : minute(option.hotel.checkInAt.slice(11, 16));
  const deadline = schedule.pickupMinute ?? until;
  let next = deadline;
  for (const entry of call ? [...entries, call] : entries) {
    const start = minute(entry.start);
    if (entry.date === day.date && start >= schedule.returnMinute && start < next) next = start;
  }
  return {
    day,
    schedule,
    airport,
    until,
    from: option.morning?.arrivalMinute ?? minute(option.hotel.checkOutAt.slice(11, 16)),
    gap: next - schedule.returnMinute,
    endLabel:
      next < deadline
        ? `до записи в ${clock(next)}`
        : schedule.pickupMinute !== null
          ? 'до получения вещей'
          : airport !== undefined
            ? 'до начала сборов'
            : 'до заселения',
  };
}

export function hotelJourney(option: WalkingOption, day: WalkingOption['days'][number]) {
  const first = day.stops[0],
    last = day.stops.at(-1);
  if (!first || !last) return '';
  const leave = clock(minute(first.start) - option.hotelToWalkMinutes);
  const back = clock(minute(last.end) + option.walkToHotelMinutes);
  return 'Выход из гостиницы в ' + leave + ' · возвращение в ' + back;
}

export function calendarConflict(
  option: WalkingOption,
  walk: TripWalkRebuild,
  blocks: CalendarEntry[],
  reasons: string[],
) {
  const events = walk.hotelEvent ? [...blocks, walk.hotelEvent] : blocks;
  if (reasons.includes('timeIncompatible')) {
    const { checkInAt, checkOutAt } = option.hotel;
    const early = events.find((e) => e.date + 'T' + e.start < checkInAt.slice(0, 16));
    if (early) return 'Событие в ' + early.start + ' начинается до заселения в ' + checkInAt.slice(11, 16) + '.';
    const late = events.find((e) => e.date + 'T' + e.end > checkOutAt.slice(0, 16));
    if (late) return 'Событие до ' + late.end + ' заканчивается после выезда в ' + checkOutAt.slice(11, 16) + '.';
  }
  if (reasons.includes('calendarConflict')) {
    if (events.some((a) => events.some((b) => a !== b && a.date === b.date && a.start < b.end && a.end > b.start)))
      return 'События в гостинице пересекаются. Уточните время в календаре.';
    return 'Проверьте другие записи календаря. Нельзя занять их время, переполнить день или удалить событие с вашими данными.';
  }
  if (!blocks.length || !reasons.includes('noWalks')) return null;
  const road = option.hotelToWalkMinutes + option.walkToHotelMinutes;
  const after = blocks.find((b) => b.walkAfter);
  const required = new Set(walk.walkDates);
  if (after) required.add(after.date);
  // A meeting on another day must not hide a blocked required date.
  for (const date of required) {
    const label = new Date(date).toLocaleDateString('ru-RU', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    });
    const prefix = `Обязательная прогулка — ${label}.`;
    const from =
      date === option.hotel.checkInAt.slice(0, 10) ? Math.max(600, minute(option.hotel.checkInAt.slice(11, 16))) : 600;
    const checkout =
      date === option.hotel.checkOutAt.slice(0, 10) ? minute(option.hotel.checkOutAt.slice(11, 16)) : 1440;
    const limit = Math.min(1080, checkout);
    const deadline =
      checkout <= 1080
        ? `Выезд из гостиницы в ${clock(limit)}.`
        : `Прогулку нужно закончить и вернуться в гостиницу к ${clock(limit)}.`;
    const selected = after?.date === date ? after : undefined;
    if (selected && minute(selected.end) >= limit) {
      return `${prefix} Встреча заканчивается в ${selected.end}. ${deadline} После встречи времени на прогулку нет.`;
    }
    if (from >= limit) return `${prefix} Время проживания не совпадает с часами прогулок с 10:00 до 18:00. ${deadline}`;
    const sameDay = events.filter((e) => e.date === date).sort((a, b) => a.start.localeCompare(b.start));
    let cursor = selected ? Math.max(from, minute(selected.end)) : from;
    let longest = 0;
    for (const entry of sameDay) {
      longest = Math.max(longest, Math.min(limit, minute(entry.start)) - cursor);
      cursor = Math.max(cursor, minute(entry.end));
    }
    longest = Math.max(longest, limit - cursor);
    if (longest <= road) {
      const when = selected ? ` после ${selected.end}` : '';
      return `${prefix} ${deadline} Самый длинный свободный промежуток${when} — ${longest} мин. На дорогу туда и обратно нужно ${road} мин. На прогулку времени нет.`;
    }
  }
  return (
    'С учётом встреч и дороги (' +
    road +
    ' мин туда и обратно) не удаётся совместить прогулку со всеми выбранными местами и днями.'
  );
}
