import type { TripBrief, TripRulesCandidate, TripRulesSlot } from '@travel/api-client';
import { tripRulesSlots } from '@travel/api-client';
import { formFields, mergeAnswer, type ReviewFields, reviewRow } from './trips-clarification';
import { type RuleRow, ruleRows } from './trips-rules-review';

const draft: TripBrief = {
  originId: null,
  destinationId: 'saint-petersburg',
  startDate: '',
  endDate: '',
  adults: 1,
  pace: 'balanced',
  interests: [],
  currency: 'RUB',
  totalBudget: null,
};
const profile = {
  profileId: 'spb-option',
  dataMode: 'fictional',
  asOfUtc: '2026-10-27T12:00:00Z',
  startDate: '2026-10-28',
  endDate: '2026-10-30',
} as const;
function answer(fields: ReviewFields, text: string, values: Partial<Pick<TripBrief, TripRulesSlot>>, asked?: RuleRow) {
  const turn = {} as TripRulesCandidate['fields'];
  for (const key of tripRulesSlots)
    turn[key] = {
      state: key in values ? 'extracted' : 'missing',
      value: values[key] ?? null,
      alternatives: [],
      evidence: key in values ? [{ start: 0, end: text.length }] : [],
    };
  return mergeAnswer(fields, draft, { requestId: 'fixture', rulesVersion: 1, fields: turn, issues: [] }, text, asked)
    .fields;
}
const next = (fields: ReviewFields) => ruleRows.find((row) => reviewRow(row, fields, draft, profile).problem);

describe('Clarifying a local rules review', () => {
  it('asks only for absent required fields and keeps offsets local to each answer', () => {
    const route = answer(formFields(draft), 'Из Москвы', { originId: 'moscow' });
    expect(next(route)).toBe('destinationId');
    const city = answer(route, 'Питер', { destinationId: 'saint-petersburg' });
    expect(next(city)).toBe('dates');
    const dates = answer(city, 'с 28 по 30 октября 2026', { startDate: profile.startDate, endDate: profile.endDate });
    expect(next(dates)).toBe('adults');
    const ready = answer(dates, 'двое взрослых', { adults: 2 });
    expect(next(ready)).toBeUndefined();
    expect(ready.originId?.evidence?.quotes).toEqual(['Из Москвы']);
    expect(ready.destinationId?.evidence?.quotes).toEqual(['Питер']);
    expect(ready.dates?.evidence?.quotes).toEqual(['с 28 по 30 октября 2026']);
    expect(answer(ready, 'не знаю', {})).toEqual(ready);
  });

  it('replaces a clear correction but exposes competing proposals for a decision', () => {
    const first = answer({}, 'двое взрослых', { adults: 2 });
    const changed = answer(first, 'Исправь: один взрослый', { adults: 1 });
    expect(reviewRow('adults', changed, draft, profile)).toMatchObject({ problem: null, patch: { adults: 1 } });
    const conflict = answer(first, 'один взрослый', { adults: 1 });
    expect(reviewRow('adults', conflict, draft, profile)).toMatchObject({
      prior: '2',
      canSelectTogether: false,
      problem: expect.stringContaining('расходятся'),
    });
  });

  it.each([1, 2])('resolves competing counts when the answer repeats %i', (adults) => {
    const first = answer({}, 'Один взрослый', { adults: 1 });
    const conflict = answer(first, 'Двое взрослых', { adults: 2 });
    const resolved = answer(conflict, String(adults), {}, 'adults');
    expect(reviewRow('adults', resolved, draft, profile)).toMatchObject({
      patch: { adults },
      prior: null,
      problem: null,
    });
  });

  it('requires a decision for competing ranges and can replace the whole pair in one correction', () => {
    const original = { startDate: '2026-10-28', endDate: '2026-10-29' };
    const replacement = { ...original, endDate: '2026-10-30' };
    const first = answer({}, 'с 28 по 29 октября 2026', original);
    const second = answer(first, 'с 28 по 30 октября 2026', replacement);
    expect(reviewRow('dates', second, draft, profile)).toMatchObject({
      prior: '2026-10-28 — 2026-10-29',
      canSelectTogether: false,
      problem: expect.any(String),
    });
    const final = answer(second, 'Точнее, с 28 по 30 октября 2026', replacement);
    expect(reviewRow('dates', final, draft, profile)).toMatchObject({
      problem: null,
      patch: replacement,
      prior: null,
      canSelectTogether: true,
    });
  });

  it('keeps an explicit form decision across a conflict and a further correction', () => {
    const first: ReviewFields = { adults: { choice: 'form' } };
    const second = answer(first, 'Двое взрослых', { adults: 2 });
    const final = answer(second, 'Поправка, двое взрослых', { adults: 2 });
    expect(reviewRow('adults', final, draft, profile)).toMatchObject({ prior: '1', canSelectTogether: false });
  });

  it('does not use a bare number as the party size before asking for adults', () => {
    expect(answer({}, '2', {})).toEqual({});
  });

  it('adds explicitly requested interests without losing earlier ones', () => {
    const first = answer({}, 'Хочу архитектуру', { interests: ['architecture'] });
    const next = answer(first, 'Добавь историю', { interests: ['history'] });
    expect(reviewRow('interests', next, draft, profile).patch.interests).toEqual(['architecture', 'history']);
  });

  it('requires a specific replacement for a previously unsupported city even if later text names the default', () => {
    const first: ReviewFields = {
      destinationId: {
        evidence: {
          row: 'destinationId',
          states: 'Вне условий примера',
          blocked: true,
          requiresChange: true,
          quotes: ['Казань'],
          alternatives: [],
          proposal: null,
        },
      },
    };
    const next = answer(first, 'Питер', { destinationId: 'saint-petersburg' });
    expect(reviewRow('destinationId', next, draft, profile)).toMatchObject({
      canSelectTogether: false,
      problem: expect.any(String),
      quotes: ['Казань', 'Питер'],
    });
  });

  it('protects accepted fields, manual corrections and exact money, including from bulk transfer', () => {
    const manual: ReviewFields = {
      ...formFields(draft, { adults: 'form' }),
      pace: { choice: 'correct', edit: { pace: 'active' } },
      budget: { choice: 'correct', edit: { totalBudget: '25000.50', currency: 'RUB' } },
    };
    const update = answer(manual, 'Поправка: двое взрослых, спокойный темп', { adults: 2, pace: 'relaxed' });
    for (const row of ['adults', 'pace'] as const) {
      expect(reviewRow(row, update, draft, profile).canSelectTogether).toBe(false);
      expect(update[row]?.previous).toEqual(manual[row]);
    }
    expect(update.budget).toEqual(manual.budget);
  });
});
