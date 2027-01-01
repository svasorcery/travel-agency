import type { TripWorkspacePlan } from '@travel/api-client';
import { tripsExample } from '@travel/api-client/testing/trips';
import { compareHotelCost, type HotelCostDraft } from './trip-hotel-cost';
import type { WalkingOption } from './trip-walk-rebuild';

function weekend() {
  const startDate = '2026-10-31';
  const endDate = '2026-11-01';
  const plan = {
    ...structuredClone(tripsExample),
    brief: { ...tripsExample.brief, startDate, endDate, totalBudget: '30000.00' },
    expenseEstimates: { meals: '3500.00', transfers: '1500.00' },
    knownUserEstimateSubtotal: '5000.00',
    unknownEstimateCount: 3,
    days: [startDate, endDate].map((date, index) => ({
      date,
      blocks: (index ? ['call'] : ['first', 'second']).map((blockId) => ({
        ...tripsExample.days[0].blocks[0],
        blockId,
        estimate: null,
      })),
    })),
  } as TripWorkspacePlan;
  const prior = {
    flight: { id: 'RT5', adults: 2 },
    hotel: { id: 'H4', adults: 2 },
    days: [{ date: startDate }, { date: endDate }],
    price: {
      currency: 'RUB',
      knownSubtotal: '24000.00',
      flightAndStayComplete: true,
      components: [
        { component: 'hotelBase', kind: 'travelerMandatory', currency: 'RUB', amount: '6000.00' },
        { component: 'includedTax', kind: 'included', currency: null, amount: null },
        { component: 'flightBase', kind: 'travelerMandatory', currency: 'RUB', amount: '18000.00' },
      ],
      unpricedExpenses: ['meals', 'transfers'],
    },
  } as WalkingOption;
  const calculate = (patch: Partial<HotelCostDraft> = {}) =>
    compareHotelCost(prior, plan, {
      mode: 'more',
      amount: '3 000',
      meals: '3500',
      transfers: '1500',
      excludedBlockIds: [],
      ...patch,
    });
  return { plan, prior, calculate };
}

describe('Saved weekend hotel cost comparison', () => {
  it.each([
    ['more', '3 000', 3200000n, -200000n],
    ['price', '9000', 3200000n, -200000n],
    ['more', '1000', 3000000n, 0n],
    ['more', '0', 2900000n, 100000n],
    ['less', '2000', 2700000n, 300000n],
    ['more', '1 000,01', 3000001n, -1n],
    ['price', '0', 2300000n, 700000n],
  ] as const)('compares %s %s once for the whole party', (mode, amount, total, balance) => {
    const { calculate } = weekend();
    expect(calculate({ mode, amount })).toMatchObject({
      current: { total: 2900000n },
      alternative: { total, balance },
      roomDelta: total - 2900000n,
      tripDelta: total - 2900000n,
      roomLimit: 700000n,
      surchargeLimit: 100000n,
    });
  });
  it('keeps the original and the alternative expenses independent', () => {
    const { plan, prior, calculate } = weekend();
    const before = structuredClone({ plan, prior });
    expect(calculate({ transfers: '500' })).toMatchObject({
      roomDelta: 300000n,
      tripDelta: 200000n,
      roomLimit: 800000n,
      surchargeLimit: 200000n,
      alternative: { total: 3100000n },
    });
    expect(calculate({ amount: '', transfers: '9000' })).toMatchObject({
      roomLimit: -50000n,
      tripDelta: null,
      roomDelta: null,
    });
    expect({ plan, prior }).toEqual(before);
    plan.brief.totalBudget = '28000';
    expect(calculate()?.surchargeLimit).toBe(-100000n);
    plan.brief.totalBudget = '22000';
    expect(calculate()?.roomLimit).toBe(-100000n);
    plan.brief.totalBudget = null;
    expect(calculate()).toMatchObject({
      roomLimit: null,
      surchargeLimit: null,
      tripDelta: 300000n,
      alternative: { balance: null },
    });
  });
  it('distinguishes unpriced, free, counted and already covered entries across days', () => {
    const { plan, calculate } = weekend();
    expect(calculate()?.unknownBlocks).toBe(3);
    for (const day of plan.days) for (const block of day.blocks) block.estimate = { currency: 'RUB', amount: '0.00' };
    plan.unknownEstimateCount = 0;
    expect(calculate()).toMatchObject({ unknownBlocks: 0, extras: [], current: { total: 2900000n } });
    plan.days[1].blocks[0].estimate = { currency: 'RUB', amount: '500' };
    plan.knownUserEstimateSubtotal = '5500.00';
    expect(calculate()).toMatchObject({
      surchargeLimit: 50000n,
      current: { total: 2950000n },
      alternative: { total: 3250000n },
    });
    expect(calculate({ excludedBlockIds: ['call'] })).toMatchObject({
      surchargeLimit: 100000n,
      current: { total: 2900000n },
      alternative: { total: 3200000n },
    });
  });
  it('withholds incomplete comparisons but retains known amounts and explicit zero', () => {
    const { plan, calculate } = weekend();
    expect(calculate({ amount: '' })).toMatchObject({
      roomLimit: 700000n,
      tripDelta: null,
      roomDelta: null,
      room: null,
    });
    expect(calculate({ transfers: '' })).toMatchObject({
      roomLimit: null,
      tripDelta: null,
      alternative: { total: 3050000n, balance: -50000n },
    });
    expect(calculate({ transfers: '0' })).toMatchObject({ roomLimit: 850000n, tripDelta: 150000n });
    plan.expenseEstimates = { meals: null, transfers: '1500.00' };
    expect(calculate()).toMatchObject({
      current: { total: 2550000n, balance: null },
      tripDelta: null,
      roomDelta: 300000n,
    });
  });
  it.each(['-1', '1e3', '1,001', '6000.01', '1000000000'])('rejects invalid discount %s', (amount) => {
    expect(weekend().calculate({ amount, mode: 'less' })).toMatchObject({
      invalid: { amount: true },
      tripDelta: null,
      room: null,
    });
  });
  it('rejects overflow and invalid expense text without showing a stale result', () => {
    const { calculate } = weekend();
    expect(calculate({ amount: '999999999.99' })?.invalid.amount).toBe(true);
    expect(calculate({ meals: '-1' })).toMatchObject({ invalid: { meals: true }, roomLimit: null, tripDelta: null });
  });
  it.each(['fee', 'unknown', 'net', 'duplicate', 'currency', 'party', 'date', 'missing', 'other', 'unpriced', 'block'])(
    'rejects an unsupported %s basis',
    (fault) => {
      const { plan, prior, calculate } = weekend();
      const lines = prior.price.components;
      if (fault === 'fee') lines.push({ ...lines[0], component: 'localFee' });
      if (fault === 'unknown') prior.price.flightAndStayComplete = false;
      if (fault === 'net') lines[0].kind = 'supplierNet';
      if (fault === 'duplicate') lines.push({ ...lines[0] });
      if (fault === 'currency') lines[0].currency = 'USD';
      if (fault === 'party') plan.brief.adults = 1;
      if (fault === 'date') plan.brief.endDate = '2026-11-02';
      if (fault === 'missing') lines.shift();
      if (fault === 'other') prior.flight.id = 'RT6';
      if (fault === 'unpriced') prior.price.unpricedExpenses.pop();
      if (fault === 'block') plan.days[0].blocks[0].estimate = { currency: 'EUR', amount: '500.00' };
      expect(calculate()).toBeNull();
    },
  );
});
