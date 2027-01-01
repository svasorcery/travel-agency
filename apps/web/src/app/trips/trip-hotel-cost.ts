import { type TripWorkspacePlan, tripMinor } from '@travel/api-client';
import { normalizeTripExpense } from './trip-expense-input';
import type { WalkingOption } from './trip-walk-rebuild';

export interface HotelCostDraft {
  mode: 'price' | 'more' | 'less';
  amount: string;
  meals: string;
  transfers: string;
  excludedBlockIds: string[];
}

function readAmount(input: string) {
  try {
    const value = normalizeTripExpense(input);
    return value === null ? null : tripMinor(value);
  } catch {
    return null;
  }
}

// In catalogue C only the hotel base changes. The flight stays fixed.
// Other fee structures cannot be attributed to an alternative entrance.
function comparablePrices(prior: WalkingOption, plan: TripWorkspacePlan) {
  const { price, flight, hotel, days } = prior;
  const { brief } = plan;
  if (
    flight.id !== 'RT5' ||
    hotel.id !== 'H4' ||
    flight.adults !== brief.adults ||
    hotel.adults !== brief.adults ||
    days[0]?.date !== brief.startDate ||
    days.at(-1)?.date !== brief.endDate ||
    !price.flightAndStayComplete ||
    price.currency !== 'RUB' ||
    brief.currency !== price.currency ||
    !price.unpricedExpenses.includes('meals') ||
    !price.unpricedExpenses.includes('transfers')
  )
    return null;

  const charges = price.components.filter((line) => line.kind !== 'included' || line.component !== 'includedTax');
  if (
    charges.length !== 2 ||
    charges.some((line) => line.kind !== 'travelerMandatory' || line.currency !== price.currency)
  )
    return null;
  const fare = charges.find((line) => line.component === 'flightBase')?.amount;
  const stay = charges.find((line) => line.component === 'hotelBase')?.amount;
  return fare && stay ? { fare: tripMinor(fare), stay: tripMinor(stay) } : null;
}

export function compareHotelCost(prior: WalkingOption, plan: TripWorkspacePlan, draft: HotelCostDraft) {
  const prices = comparablePrices(prior, plan);
  if (!prices) return null;
  const { fare, stay } = prices;
  const budget = plan.brief.totalBudget === null ? null : tripMinor(plan.brief.totalBudget);
  let calendar = 0n;
  const extras = [];
  for (const { blocks } of plan.days) {
    for (const { estimate, blockId, title } of blocks) {
      if (!estimate) continue;
      if (estimate.currency !== plan.brief.currency) return null;
      const amount = tripMinor(estimate.amount);
      if (amount === 0n) continue;
      const excluded = draft.excludedBlockIds.includes(blockId);
      extras.push({ blockId, title, amount, excluded });
      if (!excluded) calendar += amount;
    }
  }

  const entered = readAmount(draft.amount);
  const proposed =
    entered === null || draft.mode === 'price' ? entered : draft.mode === 'more' ? stay + entered : stay - entered;
  const room = proposed !== null && proposed >= 0n && proposed <= 99_999_999_999n ? proposed : null;
  const meals = readAmount(draft.meals);
  const transfers = readAmount(draft.transfers);
  const invalid = {
    amount: room === null && !!draft.amount.trim(),
    meals: meals === null && !!draft.meals.trim(),
    transfers: transfers === null && !!draft.transfers.trim(),
  };

  function estimateCost(hotel: bigint | null, food: bigint | null, transport: bigint | null) {
    const missing = [];
    if (hotel === null) missing.push('проживание');
    if (food === null) missing.push('питание');
    if (transport === null) missing.push('трансфер');
    const total = fare + calendar + (hotel ?? 0n) + (food ?? 0n) + (transport ?? 0n);
    const balance = budget === null || (missing.length && total <= budget) ? null : budget - total;
    return { total, balance, missing };
  }

  const saved = plan.expenseEstimates;
  const current = estimateCost(stay, readAmount(saved?.meals ?? ''), readAmount(saved?.transfers ?? ''));
  const alternative = estimateCost(room, meals, transfers);
  const roomLimit =
    budget === null || meals === null || transfers === null ? null : budget - fare - calendar - meals - transfers;
  return {
    fare,
    stay,
    room,
    budget,
    current,
    alternative,
    calendar,
    extras,
    invalid,
    unknownBlocks: plan.unknownEstimateCount,
    roomDelta: room === null ? null : room - stay,
    tripDelta: current.missing.length || alternative.missing.length ? null : alternative.total - current.total,
    roomLimit,
    surchargeLimit: roomLimit === null ? null : roomLimit - stay,
  };
}
