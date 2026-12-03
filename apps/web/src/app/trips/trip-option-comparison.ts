import {
  type TripCurrency,
  type TripOptionPreview,
  type TripSavedExpenseEstimates,
  tripDecimal,
  tripMinor,
  tripMoney,
} from '@travel/api-client';

type Option = NonNullable<TripOptionPreview['option']>;
type Expense = Option['price']['unpricedExpenses'][number];
export type TripExpenseEstimates = Partial<Record<Expense, string>>;
const expenseLabels: Record<Expense, string> = { meals: 'Питание', transfers: 'Трансфер' };

export function optionCosts(option: Option) {
  const amounts = new Map<TripCurrency, bigint>();
  const knownComponents = new Set<string>();
  let incomplete = false;
  for (const line of option.price.components) {
    if (line.kind === 'unknownMandatory') incomplete = true;
    if (line.kind !== 'travelerMandatory') continue;
    if (line.currency === null || line.amount === null) {
      incomplete = true;
      continue;
    }
    knownComponents.add(line.component);
    amounts.set(line.currency, (amounts.get(line.currency) ?? 0n) + tripMinor(line.amount));
  }
  return {
    totals: Array.from(amounts, ([currency, minor]) => ({ currency, amount: tripDecimal(minor) })),
    foreignCurrency: Array.from(amounts).some(
      ([currency, minor]) => currency !== option.price.currency && minor !== 0n,
    ),
    knownComponents,
    incomplete: incomplete || !knownComponents.has('flightBase') || !knownComponents.has('hotelBase'),
  };
}
export function displayAmount(amount: string, currency: string) {
  return new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency,
    minimumFractionDigits: Number.isInteger(Number(amount)) ? 0 : 2,
  }).format(Number(amount));
}
export function estimatedDifference(costs: Pick<ReturnType<typeof optionCosts>, 'totals' | 'incomplete'>[]) {
  if (costs.length !== 2) return null;
  const [a, b] = costs;
  if (
    a.incomplete ||
    b.incomplete ||
    a.totals.length !== 1 ||
    b.totals.length !== 1 ||
    a.totals[0].currency !== b.totals[0].currency
  )
    return null;
  const delta = tripMinor(a.totals[0].amount) - tripMinor(b.totals[0].amount);
  return {
    cheaper: delta === 0n ? null : delta > 0n ? 1 : 0,
    amount: displayAmount(tripDecimal(delta > 0n ? delta : -delta), a.totals[0].currency),
  };
}
export function savings(options: Option[]) {
  const difference = estimatedDifference(options.map(optionCosts));
  return difference?.cheaper == null ? null : { ...difference, cheaper: difference.cheaper };
}

function estimateMinor(value: string): bigint | null {
  const match = /^(\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[,.](\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const whole = match[1].replace(/[ \u00a0\u202f]/g, '').replace(/^0+(?=\d)/, '');
  try {
    return tripMinor(tripMoney(`${whole}.${(match[2] ?? '').padEnd(2, '0')}`));
  } catch {
    return null;
  }
}

export function selectedExpenseEstimates(
  option: Option,
  estimates: TripExpenseEstimates,
): TripSavedExpenseEstimates | null {
  const amounts: TripExpenseEstimates = {};
  for (const kind of option.price.unpricedExpenses) {
    const value = estimates[kind]?.trim();
    if (!value) continue;
    const minor = estimateMinor(value);
    if (minor === null) return null;
    amounts[kind] = tripDecimal(minor);
  }
  return amounts;
}

export function optionExpenseEstimate(option: Option, estimates: TripExpenseEstimates) {
  const costs = optionCosts(option);
  const totals = new Map(costs.totals.map(({ currency, amount }) => [currency, tripMinor(amount)]));
  const currency = option.price.currency;
  let hasEstimate = false;
  let incomplete = costs.incomplete || costs.foreignCurrency;
  const fields = Array.from(new Set(option.price.unpricedExpenses), (kind) => {
    const value = estimates[kind] ?? '';
    const minor = estimateMinor(value);
    if (minor === null) incomplete = true;
    else {
      hasEstimate = true;
      totals.set(currency, (totals.get(currency) ?? 0n) + minor);
    }
    return { kind, label: expenseLabels[kind], value, invalid: minor === null && value.trim() !== '' };
  });
  return {
    currency,
    fields,
    hasEstimate,
    incomplete,
    totals: Array.from(totals, ([currency, minor]) => ({
      currency,
      amount: tripDecimal(minor),
    })),
  };
}

function arrivalName(option: Option) {
  const time = option.flight.outbound.arrivesAt.slice(11, 16),
    hour = Number(time.slice(0, 2));
  const period = hour < 6 ? 'Ночной' : hour < 12 ? 'Утренний' : hour < 18 ? 'Дневной' : 'Вечерний';
  return `${period} прилёт, ${time}`;
}
export function comparisonNames(options: Option[]): string[] {
  const names = options.map(arrivalName);
  if (names.length !== 2 || names[0] !== names[1]) return names;
  const [a, b] = options;
  if (a.hotel.name !== b.hotel.name) return options.map((o) => `Гостиница «${o.hotel.name}»`);
  const schedules = options.map((o) => [
    'Вылет из Москвы в ' + o.flight.outbound.departsAt.slice(11, 16),
    'Заезд в ' + o.hotel.checkInAt.slice(11, 16),
    'Выезд из гостиницы в ' + o.hotel.checkOutAt.slice(11, 16),
    'Обратный вылет в ' + o.flight.inbound.departsAt.slice(11, 16),
    'Возвращение в Москву в ' + o.flight.inbound.arrivesAt.slice(11, 16),
  ]);
  const index = schedules[0].findIndex((label, i) => label !== schedules[1][i]);
  if (index >= 0) return schedules.map((labels) => labels[index]);
  const difference = savings(options);
  if (difference)
    return options.map((o) => {
      const [price] = optionCosts(o).totals;
      return `Перелёт и проживание за ${displayAmount(price.amount, price.currency)}`;
    });
  const stops = options.map((o) =>
    o.days.flatMap((d) => d.stops.map((s) => `${d.date.slice(8)}.${d.date.slice(5, 7)} в ${s.start} — ${s.title}`)),
  );
  const distinct = stops.map((list, i) => list.find((stop) => !stops[1 - i].includes(stop)));
  if (distinct.some(Boolean)) return distinct.map((s, i) => s ?? `Программа поездки · ${stops[i].length} остановок`);
  const charges = options.map((o) =>
    o.price.components
      .map((line) => {
        const component = { flightBase: 'Перелёт', hotelBase: 'Номер', includedTax: 'Налог', localFee: 'Местный сбор' }[
          line.component
        ];
        const amount =
          line.amount !== null && line.currency !== null
            ? displayAmount(line.amount, line.currency)
            : 'сумма неизвестна';
        switch (line.kind) {
          case 'travelerMandatory':
            return `${component} · ${amount}`;
          case 'unknownMandatory':
            return `${component} · обязательная доплата, сумма неизвестна`;
          case 'included':
            return `${component} включён в цену · ${amount}`;
        }
        return `${component} · цена поставщика, ${amount}`;
      })
      .sort(),
  );
  const differingCharges = charges.map((lines, i) =>
    lines.find((label, position) => label !== charges[1 - i][position] && !charges[1 - i].includes(label)),
  );
  return differingCharges.map((label, i) => label ?? `Вариант ${i + 1} · ${charges[i].join(', ')}`);
}
