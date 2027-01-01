import { InjectionToken } from '@angular/core';
import {
  decodeHotelRates,
  decodeHotelSearch,
  type HotelExecution,
  type HotelMoney,
  type HotelOffer,
  type HotelSourceIdentity,
  type TripBrief,
  tripDecimal,
  tripMinor,
} from '@travel/api-client';
import { normalizeTripExpense } from './trip-expense-input';
import { displayAmount } from './trip-option-comparison';
import type { EntranceKey } from './trip-walk-locations';

interface Example {
  search: unknown;
  searchKey: string;
  rates: unknown;
  observedAt: number;
  entrance: { source: HotelSourceIdentity; propertyId: string; key: EntranceKey } | null;
}

// Only the dedicated inspection build supplies this token.
export const TRIP_RATE_EXAMPLE = new InjectionToken<() => Example>('Trips historical rate example');
type Stay = Pick<TripBrief, 'startDate' | 'endDate' | 'adults' | 'currency'>;

function matches(offer: HotelOffer, source: HotelSourceIdentity, propertyId: string) {
  const identity = offer.source;
  return (
    offer.provider === source.provider &&
    offer.environment === source.environment &&
    identity?.provider === source.provider &&
    identity.account === source.account &&
    identity.environment === source.environment &&
    identity.profile === source.profile &&
    offer.terms.property.id === propertyId
  );
}

function amount(money: HotelMoney | null) {
  if (money?.currency !== 'RUB') return null;
  try {
    const value = normalizeTripExpense(money.amount);
    return value === null ? null : tripMinor(value);
  } catch {
    return null;
  }
}

function stayPrice(offer: HotelOffer) {
  const p = offer.price;
  if (p?.basis !== 'TravellerPrice' || p.scope !== 'WholeStay' || p.source !== offer.provider || !p.localObligations)
    return null;
  const base = amount(p.travellerPrice);
  const localTerms = offer.terms.mandatoryLocalPayments;
  if (base === null || !localTerms || localTerms.length !== p.localObligations.length) return null;
  // Both views describe the same payments. Reconcile them, never add both.
  const remaining = localTerms.map(amount);
  let local = 0n;
  for (const charge of p.localObligations) {
    const value = amount(charge.amount);
    if (charge.scope !== 'WholeStay' || charge.inclusion !== 'Excluded' || value === null) return null;
    const index = remaining.indexOf(value);
    if (index < 0) return null;
    remaining.splice(index, 1);
    local += value;
  }
  const total = base + local;
  return total <= 99_999_999_999n ? { base, local, total } : null;
}

function cancellation(offer: HotelOffer) {
  const evidence = offer.conditionEvidence;
  const unknown = 'Условия отмены неизвестны';
  if (evidence?.source !== offer.provider || evidence.kind !== offer.terms.cancellation.kind) return unknown;
  if (evidence.kind === 'NonRefundable' && !evidence.cancellation.length) return 'Невозвратный тариф';
  if (evidence.kind !== 'SourcePolicies' || evidence.cancellation.length !== 1) return unknown;
  const rule = evidence.cancellation[0];
  const fee = amount(rule.amount);
  if (
    rule.source !== offer.provider ||
    rule.boundary !== 'From' ||
    rule.amountKind !== 'Penalty' ||
    rule.scope !== 'WholeStay' ||
    fee === null ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:Z|[+-]\d\d:\d\d)$/.test(rule.from)
  )
    return unknown;
  const [day, local] = rule.from.split('T');
  const offset = local.slice(8);
  const deadline = `${day.split('-').reverse().join('.')} в ${local.slice(0, 8)} UTC${offset === 'Z' ? '' : offset}`;
  return `При отмене с ${deadline} — штраф ${displayAmount(tripDecimal(fee), 'RUB')} за всё проживание. В бюджет поездки штраф не включён`;
}

function describe(offer: HotelOffer, example: Example, ratesId: string) {
  const evidence = offer.conditionEvidence;
  const board = evidence?.board.length === 1 ? evidence.board[0] : null;
  const breakfast =
    evidence?.source === offer.provider &&
    board?.code === 'Breakfast' &&
    board.source === offer.provider &&
    board.nights === offer.terms.dates.nights &&
    board.guests !== null &&
    board.guests <= offer.terms.occupancy.adults
      ? board.guests
      : null;
  const entrance = example.entrance;
  return {
    key: `${ratesId}/${offer.selectionKey}`,
    rate: offer.terms.rateId,
    room: offer.terms.room,
    price: stayPrice(offer),
    supplierOnly: offer.price?.basis === 'SupplierCost' || offer.price?.basis === 'SupplierNet',
    breakfast,
    cancellation: cancellation(offer),
    entrance: entrance && matches(offer, entrance.source, entrance.propertyId) ? entrance.key : null,
  };
}
export type TripRate = ReturnType<typeof describe>;
export interface TripRates {
  choices: TripRate[];
  message: string;
  expiresAt: number;
}

function problem(result: HotelExecution) {
  if (result.kind === 'Failed') return 'Ошибка источника тарифов.';
  if (result.kind === 'Unsupported') return 'Такой запрос не поддерживается.';
  if (!result.items.length)
    return result.kind === 'Limited' ? 'Получены неполные данные без тарифов.' : 'Тарифов не найдено.';
  return null;
}

export function readTripRates(example: Example, stay: Stay, now: number): TripRates {
  const refuse = (message: string) => ({ message, choices: [], expiresAt: 0 });
  try {
    const search = decodeHotelSearch(example.search);
    const rates = decodeHotelRates(example.rates);
    const unavailable = problem(search.result) ?? problem(rates.result);
    if (unavailable) return refuse(unavailable);
    const matchesKey = search.result.items.filter((o) => o.selectionKey === example.searchKey);
    const original = matchesKey[0],
      items = rates.result.items;
    const compatible = (o: HotelOffer) =>
      o.terms.dates.checkIn === stay.startDate &&
      o.terms.dates.checkOut === stay.endDate &&
      o.terms.dates.nights === 1 &&
      o.terms.occupancy.adults === stay.adults;
    const invalid = 'Тарифы не соответствуют поиску или поездке.';
    if (
      !example.searchKey.trim() ||
      matchesKey.length !== 1 ||
      !original.source ||
      !original.source.account.trim() ||
      !original.source.profile.trim() ||
      original.environment !== 'Test' ||
      !original.provider.trim() ||
      !original.roomIdentity?.trim() ||
      !original.terms.property.id.trim() ||
      rates.searchId !== search.id ||
      stay.currency !== 'RUB' ||
      !compatible(original) ||
      !matches(original, original.source, original.terms.property.id)
    )
      return refuse(invalid);
    const source = original.source;
    for (const statuses of [search.statuses, rates.statuses]) {
      const status = statuses?.find((s) => s.provider === source.provider);
      if (status?.attempted !== true || status.kind === 'Failed' || status.kind === 'Unsupported')
        return refuse(invalid);
    }
    if (
      items.some(
        (o) =>
          !matches(o, source, original.terms.property.id) ||
          o.roomIdentity !== original.roomIdentity ||
          !compatible(o) ||
          !o.terms.rateId.trim() ||
          !o.selectionKey.trim(),
      ) ||
      new Set(items.map((o) => o.selectionKey)).size !== items.length
    )
      return refuse(invalid);
    const expiresAt = Math.min(
      Date.parse(search.expiresAt),
      Date.parse(rates.expiresAt),
      ...[original, ...items].flatMap((o) => (o.sourceExpiresAt === null ? [] : [Date.parse(o.sourceExpiresAt)])),
    );
    if (!Number.isFinite(example.observedAt) || example.observedAt > now || now >= expiresAt)
      return refuse('Срок примера истёк. Запросите новый расчёт.');
    const limited = [search.result, rates.result, ...search.statuses, ...(rates.statuses ?? [])].some(
      (r) => r.kind !== 'Complete',
    );
    return {
      message: limited ? 'Получены неполные данные. Показана часть тарифов.' : '',
      expiresAt,
      choices: items.map((o) => describe(o, example, rates.id)),
    };
  } catch {
    return refuse('Не удалось проверить данные тарифа.');
  }
}
