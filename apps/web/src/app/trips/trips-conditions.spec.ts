import type { TripBrief, TripRulesCandidate } from '@travel/api-client';
import { combineConditions, conditionConflicts, conditionsInTurn } from './trips-conditions';

const brief: TripBrief = {
  originId: 'moscow',
  destinationId: 'saint-petersburg',
  startDate: '2026-10-28',
  endDate: '2026-10-30',
  adults: 2,
  interests: ['architecture'],
  pace: 'relaxed',
  totalBudget: '30000.00',
  currency: 'RUB',
};
const weekend = { startDate: '2026-10-31', endDate: '2026-11-01' };
const conflicts = (text: string, patch: Partial<TripBrief> = {}, issues: TripRulesCandidate['issues'] = []) =>
  conditionConflicts(conditionsInTurn(text, issues), { ...brief, ...patch });

describe('Conditions stated before a concrete answer', () => {
  it('checks both weekend days across a month boundary without local clock assumptions', () => {
    const [problem] = conflicts('Хочу в Питер на выходные');
    expect(problem.message).toMatch(/среда.*пятница/);
    expect(conflicts('на выходных', weekend)).toEqual([]);
    expect(conflicts('В выходные', { ...weekend, startDate: '2026-10-30' })).toEqual([]);
    expect(conflicts('на выходные', { startDate: '2026-10-30', endDate: '2026-10-31' })).toHaveLength(1);
    expect(conflicts('только в будни', weekend)).toHaveLength(1);
    expect(conflicts('на выходные', { startDate: '', endDate: '' })).toEqual([]);
  });
  it.each([
    ['с 27 по 28 октября', 'partialDates'],
    ['Только с багажом', 'unsupported'],
    ['с завтраком', 'unsupported'],
    ['на два дня', 'days'],
    ['на одну ночь', 'nights'],
    ['в декабре', 'month'],
    ['с пятницы', 'startDay'],
    ['обратно в воскресенье', 'endDay'],
    ['нас трое', 'party'],
    ['не интересует архитектура', 'excludeInterest'],
    ['не хочу спокойный темп', 'excludePace'],
    ['только прямой рейс', 'unsupported'],
    ['без пересадок', 'unsupported'],
    ['не хочу много ходить', 'unsupported'],
    ['на поезде', 'unsupported'],
    ['нужны два номера', 'unsupported'],
    ['с собакой', 'unsupported'],
  ])('retains the specific condition for %s', (text, kind) => {
    expect(conflicts(text).map((c) => c.condition.kind)).toEqual([kind]);
  });
  it('can satisfy compatible calendar, group and negative preferences independently', () => {
    expect(conflicts('В октябре, со среды по пятницу, на три дня, на две ночи, нас двое. Без истории.')).toEqual([]);
    expect(conflicts('на два дня, на одну ночь', { endDate: '2026-10-29' })).toEqual([]);
    expect(conflicts('Не интересует история, хочу архитектуру')).toEqual([]);
  });
  it('does not drop children or make a group adult-only', () => {
    const issues: TripRulesCandidate['issues'] = [{ code: 'unsupportedChildren', slots: ['adults'], evidence: [] }];
    expect(conflicts('Двое взрослых с ребёнком', {}, issues)[0].condition.label).toContain('детьми');
    expect(conflicts('двое взрослых без детей')).toEqual([]);
  });
  it('checks only explicit ceilings against manual money, with exact minor units and no currency guessing', () => {
    expect(conflicts('не дороже 50 тысяч')).toEqual([]);
    expect(conflicts('до 50 тысяч рублей', { totalBudget: '50000.01' })).toHaveLength(1);
    expect(conflicts('Бюджет до 30 000,50 RUB', { totalBudget: '30000.50' })).toEqual([]);
    expect(conflicts('Бюджет до 30 000,50 RUB', { totalBudget: '30000.51' })).toHaveLength(1);
    expect(conflicts('До 30000 ₽', { currency: 'EUR' })).toHaveLength(1);
    expect(conflicts('Не дороже 50 тысяч', { totalBudget: null })).toHaveLength(1);
    expect(conflicts('Бюджет 50 тысяч на человека')[0].condition.kind).toBe('unsupported');
    expect(conflicts('До 30 октября')).toEqual([]);
    expect(conflicts('не больше 2 км пешком').map((c) => c.condition.kind)).toEqual(['unsupported']);
    expect(conditionsInTurn('с 28 по 30 октября 2026 года', [])).toEqual([]);
  });
  it('replaces only an explicitly corrected restriction and retains unrelated conditions', () => {
    const first = conditionsInTurn('На выходные, на три дня, до 50 тысяч', []);
    const revise = 'Поправка, на два дня';
    expect(combineConditions(first, conditionsInTurn(revise, []), revise)?.map((c) => c.kind)).toEqual([
      'weekend',
      'ceiling',
      'days',
    ]);
    expect(combineConditions(first, conditionsInTurn('на два дня', []), 'на два дня')).toHaveLength(4);
    expect(combineConditions(first, [], 'Поправка, двое взрослых')).toEqual(first);
    const any = 'Можно и в будни';
    expect(combineConditions(first, conditionsInTurn(any, []), any)?.map((c) => c.kind)).toEqual(['days', 'ceiling']);
    expect(conditionsInTurn('до 2026-10-30', [])).toEqual([]);
  });

  it('keeps only normalised, bounded conditions and never evicts earlier decisions by overflow', () => {
    const a = conditionsInTurn('Маркер 123. На выходные, на две ночи, только прямой рейс', []);
    expect(JSON.stringify(a)).not.toContain('Маркер');
    expect(combineConditions(a, a)).toEqual(a);
    expect(conditionConflicts(a, brief)).toHaveLength(2);
    expect(conditionConflicts(a, { ...brief, ...weekend })).toHaveLength(2);
    const many = Array.from({ length: 25 }, (_, i) => conditionsInTurn('на ' + (i + 1) + ' дней', [])).flat();
    expect(combineConditions(a, many)).toBeNull();
    expect(a).toHaveLength(3);
  });
});
