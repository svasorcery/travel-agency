import { TripsContractError, type TripWorkspaceExpenseEstimates, tripMoney } from '@travel/api-client';

export function normalizeTripExpense(value: string | null): string | null {
  const text = value?.trim();
  if (!text) return null;
  const match = /^(\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[,.](\d{1,2}))?$/.exec(text);
  if (!match) throw new TripsContractError();
  const whole = match[1].replace(/[ \u00a0\u202f]/g, '').replace(/^0+(?=\d)/, '');
  return tripMoney(`${whole}.${(match[2] ?? '').padEnd(2, '0')}`);
}

export function normalizeTripExpenses(value: TripWorkspaceExpenseEstimates): TripWorkspaceExpenseEstimates {
  return { meals: normalizeTripExpense(value.meals), transfers: normalizeTripExpense(value.transfers) };
}
