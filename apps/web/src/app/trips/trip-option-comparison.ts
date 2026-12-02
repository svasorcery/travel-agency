import { type TripCurrency, type TripOptionPreview, tripDecimal, tripMinor } from '@travel/api-client';

type Option = NonNullable<TripOptionPreview['option']>;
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
export function savings(options: Option[]) {
  if (options.length !== 2) return null;
  const [a, b] = options.map(optionCosts);
  if (
    a.incomplete ||
    b.incomplete ||
    a.totals.length !== 1 ||
    b.totals.length !== 1 ||
    a.totals[0].currency !== b.totals[0].currency
  )
    return null;
  const delta = tripMinor(a.totals[0].amount) - tripMinor(b.totals[0].amount);
  if (delta === 0n) return null;
  return {
    cheaper: delta > 0n ? 1 : 0,
    amount: displayAmount(tripDecimal(delta > 0n ? delta : -delta), a.totals[0].currency),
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
