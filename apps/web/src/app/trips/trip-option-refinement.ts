import type { TripOptionPreview } from '@travel/api-client';
import { displayAmount, estimatedDifference, optionCosts } from './trip-option-comparison';

type Option = NonNullable<TripOptionPreview['option']>;
export type Refinement = {
  days: number[];
  state: 'review' | 'unsupported' | 'chosen';
};

const weekdays = ['воскресенье', 'понедельник', 'вторник', 'среду', 'четверг', 'пятницу', 'субботу'];
export const walkDay = (day: number) => (day === 2 ? 'во ' : 'в ') + weekdays[day];

// Match the whole turn. An extra condition or a negation must never become a plain price request.
export function refineTrip(text: string, days: number[]): Refinement {
  if (text.length > 200) return { days, state: 'unsupported' };
  const request = text
    .trim()
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[,!.?]+$/u, '')
    .replace(/\s+/gu, ' ');
  const match =
    /^(?:(?:хочу|можно|давай|найди|покажи) )?(?:вариант )?(?:по)?дешевле(?:,? (?:но |и )?(?:(?:сохрани|оставь) прогулку|с прогулкой) (в|во) ([а-я]+))?$/u.exec(
      request,
    );
  if (!match) return { days, state: 'unsupported' };
  if (!match[2]) return { days, state: 'review' };
  const day = weekdays.indexOf(match[2]);
  if (day < 0 || (match[1] === 'во' && day !== 2)) return { days, state: 'unsupported' };
  return { days: [...new Set([...days, day])], state: 'review' };
}

function walks(option: Option) {
  return option.days.filter((day) => day.stops.length > 0).map((day) => new Date(day.date).getUTCDay());
}

export function reviewOptions(options: Option[], choice: number | undefined, review: Refinement) {
  const base = choice ?? 0;
  const schedules = options.map(walks);
  const missing = schedules.map((schedule) => review.days.filter((day) => !schedule.includes(day)));
  const costs = options.map(optionCosts);
  const difference = estimatedDifference(costs);
  const cheaper = difference?.cheaper;
  const offer =
    difference && cheaper != null && cheaper !== base
      ? {
          index: cheaper,
          amount: difference.amount,
          price: displayAmount(costs[cheaper].totals[0].amount, costs[cheaper].totals[0].currency),
          lost: schedules[base].filter((day) => !schedules[cheaper].includes(day)),
          kept: review.days.filter((day) => schedules[cheaper].includes(day)),
          absent: missing[cheaper].filter((day) => !schedules[base].includes(day)),
          missing: missing[cheaper],
        }
      : null;
  let reason = '';
  if (options.length === 1) reason = 'Для этих условий есть только один вариант.';
  else if (!difference) reason = 'Цены неполные или в разных валютах. Сравнить их нельзя.';
  else if (cheaper === null) reason = 'Перелёт и проживание стоят одинаково.';
  else if (cheaper === base)
    reason = choice === undefined ? 'Первый вариант уже дешевле.' : 'Уже выбран более дешёвый вариант.';
  return { base, missing, offer, reason };
}
