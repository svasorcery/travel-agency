import { TripsContractError, tripDate, tripRecord } from './trips.decoder';
import { tripCities, tripInterests, tripPaces } from './trips.types';
import type { TripBriefEvidence, TripBriefField, TripBriefSlot } from './trips-brief.types';

export const failBrief = (): never => {
  throw new TripsContractError();
};
export function briefMember<T extends string>(x: unknown, values: readonly T[]): T {
  return typeof x === 'string' && values.includes(x as T) ? (x as T) : failBrief();
}
export function briefList<T>(x: unknown, max: number, decode: (v: unknown) => T): T[] {
  if (!Array.isArray(x) || x.length > max) failBrief();
  return (x as unknown[]).map(decode);
}
export function briefSpans(x: unknown, text: string): TripBriefEvidence[] {
  return briefList(x, 4, (v) => {
    const r = tripRecord(v, ['start', 'end']);
    const start = r['start'],
      end = r['end'];
    if (
      typeof start !== 'number' ||
      typeof end !== 'number' ||
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      end <= start ||
      end > text.length
    )
      failBrief();
    const split = (n: number) =>
      n > 0 && n < text.length && /[\ud800-\udbff]/.test(text[n - 1]) && /[\udc00-\udfff]/.test(text[n]);
    if (split(start as number) || split(end as number)) failBrief();
    return { start: start as number, end: end as number };
  });
}
function fieldValue(x: unknown, key: TripBriefSlot | 'originId'): NonNullable<TripBriefField['value']> {
  if (key === 'destinationId' || key === 'originId') return briefMember(x, tripCities);
  if (key === 'pace') return briefMember(x, tripPaces);
  if (key === 'startDate' || key === 'endDate') return tripDate(x);
  if (key === 'interests') {
    const values = briefList(x, 5, (v) => briefMember(v, tripInterests));
    if (
      new Set(values).size !== values.length ||
      values.some((v, i) => i > 0 && tripInterests.indexOf(v) <= tripInterests.indexOf(values[i - 1]))
    )
      failBrief();
    return values;
  }
  return typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= (key === 'adults' ? 9 : 14) ? x : failBrief();
}
export function decodeBriefField(raw: unknown, key: TripBriefSlot | 'originId', text: string): TripBriefField {
  const f = tripRecord(raw, ['state', 'value', 'evidence', 'alternatives']);
  const state = briefMember(f['state'], ['extracted', 'missing', 'ambiguous', 'unsupported', 'invalid']);
  const evidence = briefSpans(f['evidence'], text),
    alternatives = briefList(f['alternatives'], 4, (v) => fieldValue(v, key));
  if (
    (state !== 'extracted' && f['value'] !== null) ||
    (state !== 'missing' && evidence.length === 0) ||
    (state !== 'ambiguous' && alternatives.length > 0) ||
    (state === 'missing' && (evidence.length > 0 || alternatives.length > 0))
  )
    failBrief();
  return { state, value: state === 'extracted' ? fieldValue(f['value'], key) : null, evidence, alternatives };
}
