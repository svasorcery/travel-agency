import type { HotelOffer, HotelRatesSnapshot, HotelSearchSnapshot } from '@travel/api-client';

// Only the separate inspection entry point and tests import this data.
// Lifetimes apply to viewing this example, never to hotel inventory.
export function hotelRateExample(now = Date.now()) {
  const source = { provider: 'example-stays', account: 'fictional-trips-27', environment: 'Test', profile: 'example' };
  const property = {
    id: 'example-entrance-22',
    name: 'Учебный отель у Мойки',
    address: null,
    rating: null,
    ratingSource: null,
  };
  const rub = (amount: string) => ({ currency: 'RUB', amount });
  const until = (seconds: number) => new Date(now + seconds * 1000).toISOString();
  function offer(rateId: string, amount: string | null, local: string | null, guests: 1 | 2 | null): HotelOffer {
    const supplier = rub('7800');
    const due = local ? [rub(local)] : [];
    const kind = rateId === 'А' ? 'NonRefundable' : rateId === 'Б' ? 'SourcePolicies' : 'Unknown';
    return {
      provider: source.provider,
      environment: source.environment,
      source: { ...source },
      roomIdentity: 'double-1',
      selectionKey: `fictional-rate-${rateId}`,
      sourceExpiresAt: until(300),
      purchasable: false,
      purchaseUnavailableReason: 'ExampleOnly',
      terms: {
        property: { ...property },
        room: 'Двухместный номер',
        rateId,
        dates: { checkIn: '2026-10-31', checkOut: '2026-11-01', nights: 1 },
        occupancy: { adults: 2 },
        total: supplier,
        mandatoryLocalPayments: due,
        board: [],
        conditions: [],
        eligible: false,
        paymentTiming: 'Unknown',
        cancellation: { kind, rules: [] },
      },
      price: {
        basis: amount ? 'TravellerPrice' : 'SupplierCost',
        scope: 'WholeStay',
        source: source.provider,
        supplierPayable: supplier,
        travellerPrice: amount ? rub(amount) : null,
        included: [{ inclusion: 'Included', scope: 'WholeStay', amount: rub('300') }],
        localObligations: due.map((amount) => ({ inclusion: 'Excluded', scope: 'WholeStay', amount })),
      },
      conditionEvidence: {
        kind,
        source: source.provider,
        board: guests ? [{ code: 'Breakfast', guests, nights: 1, source: source.provider }] : [],
        cancellation:
          rateId === 'Б'
            ? [
                {
                  from: '2026-10-30T18:00:00+03:00',
                  amount: rub('1500'),
                  boundary: 'From',
                  amountKind: 'Penalty',
                  scope: 'WholeStay',
                  source: source.provider,
                },
              ]
            : [],
      },
    };
  }
  const status = { provider: source.provider, kind: 'Complete' as const, reason: null, attempted: true };
  const base = { schemaVersion: 2, rankingPolicyVersion: 'hotel-cost-first-v1', groups: [], expiresAt: until(300) };
  const search: HotelSearchSnapshot = {
    ...base,
    id: 'aab27ef1-7dc1-4f75-b436-6773ec70c985',
    result: { kind: 'Complete', reason: null, items: [offer('search', null, null, null)] },
    statuses: [{ ...status, resultCount: 1 }],
  };
  const rates: HotelRatesSnapshot = {
    ...base,
    id: 'bcb27ef1-7dc1-4f75-b436-6773ec70c986',
    searchId: search.id,
    result: {
      kind: 'Complete',
      reason: null,
      items: [offer('А', '9000', '600', 1), offer('Б', '9500', null, 2), offer('В', null, null, null)],
    },
    statuses: [{ ...status, resultCount: 3 }],
  };
  return {
    search,
    rates,
    observedAt: now,
    searchKey: 'fictional-rate-search',
    entrance: { source, propertyId: property.id, key: 'moika' as const },
  };
}
