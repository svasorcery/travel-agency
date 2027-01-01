import { hotelRateExample } from '../../../test-fixtures/trip-hotel-rate-example';
import { readTripRates } from './trip-hotel-rates';

const now = Date.parse('2027-01-01T10:00:00Z');
const stay = { startDate: '2026-10-31', endDate: '2026-11-01', adults: 2, currency: 'RUB' as const };
const sample = () => hotelRateExample(now);
const read = (example = sample()) => readTripRates(example, stay, now);
describe('Historical hotel rate evidence for one party', () => {
  it('decodes both snapshots, counts separate charges once and never promotes supplier cost', () => {
    const r = read();
    expect(r.choices.map((x) => x.price?.total)).toEqual([960000n, 950000n, undefined]);
    expect(r.choices[0]).toMatchObject({
      breakfast: 1,
      entrance: 'moika',
      price: { base: 900000n, local: 60000n },
      cancellation: 'Невозвратный тариф',
    });
    expect(r.choices[1].breakfast).toBe(2);
    expect(r.choices[1].cancellation).toContain('18:00');
    expect(r.choices[1].cancellation).toContain('+03:00');
    expect(r.choices[1].cancellation).toMatch(/1\s500/);
    expect(r.choices[2].price).toBeNull();
    expect(r.choices[2].breakfast).toBeNull();
    expect(r.choices[2].cancellation).toContain('неизвестны');
  });
  it.each([
    'missing',
    'mixed',
    'partial',
    'broken',
    'unknown',
    'net',
    'supplier',
    'scope',
    'precision',
    'overflow',
    'duplicate',
  ])('withholds price for %s data', (fault) => {
    const s = sample(),
      a = s.rates.result.items[0],
      price = a.price;
    if (!price?.travellerPrice || !price.localObligations?.[0]?.amount) throw new Error('Missing fixture amounts');
    if (fault === 'missing') price.localObligations = null;
    else if (fault === 'mixed') price.localObligations[0].amount.currency = 'EUR';
    else if (fault === 'partial') price.localObligations[0].scope = 'PerNight';
    else if (fault === 'broken') price.localObligations[0].inclusion = 'Included';
    else if (fault === 'unknown') price.localObligations[0].amount = null;
    else if (fault === 'duplicate') price.localObligations.push(price.localObligations[0]);
    if (fault === 'net') price.basis = 'SupplierNet';
    if (fault === 'supplier') price.basis = 'SupplierCost';
    if (fault === 'scope') price.scope = 'PerGuest';
    if (fault === 'precision') price.travellerPrice.amount = '9000.001';
    if (fault === 'overflow') price.travellerPrice.amount = '999999999.99';
    expect(read(s).choices[0].price).toBeNull();
  });
  it('normalizes HotelMoney decimals before converting to minor units', () => {
    const s = sample();
    const money = s.rates.result.items[0].price?.travellerPrice;
    if (!money) throw new Error('Missing fixture price');
    money.amount = '9000.5';
    expect(read(s).choices[0].price?.total).toBe(960050n);
  });
  it.each(['wrong-search', 'source', 'room', 'property', 'date', 'party', 'duplicate-key', 'broken'])(
    'rejects mismatched %s snapshots',
    (fault) => {
      const s = sample(),
        a = s.rates.result.items[0];
      if (fault === 'wrong-search') s.rates.searchId = s.rates.id;
      if (fault === 'source') a.source = { ...s.entrance.source, account: 'other' };
      if (fault === 'room') a.roomIdentity = 'other';
      if (fault === 'property') a.terms.property.id = 'other';
      if (fault === 'date') a.terms.dates.checkIn = '2026-10-30';
      if (fault === 'party') a.terms.occupancy.adults = 1;
      if (fault === 'duplicate-key') a.selectionKey = s.rates.result.items[1].selectionKey;
      if (fault === 'broken') s.rates.id = 'bad';
      expect(read(s).choices).toHaveLength(0);
    },
  );
  it('does not equate matching names, missing guest coverage or an unverified penalty with facts', () => {
    const s = sample();
    s.entrance.source.account = 'other';
    const [a, b] = s.rates.result.items;
    if (!a.conditionEvidence || !b.conditionEvidence) throw new Error('Missing fixture conditions');
    a.conditionEvidence.board[0].guests = null;
    b.conditionEvidence.cancellation[0].amountKind = 'Refund';
    const r = read(s);
    expect(r.choices[0]).toMatchObject({ entrance: null, breakfast: null, price: { total: 960000n } });
    expect(r.choices[1].cancellation).toContain('неизвестны');
  });
  it.each(['search', 'rates', 'source', 'leaf'])('expires at the earliest %s boundary', (kind) => {
    const s = sample(),
      expiresAt = new Date(now + 1000).toISOString();
    if (kind === 'search') s.search.expiresAt = expiresAt;
    if (kind === 'rates') s.rates.expiresAt = expiresAt;
    if (kind === 'source') s.search.result.items[0].sourceExpiresAt = expiresAt;
    if (kind === 'leaf') s.rates.result.items[0].sourceExpiresAt = expiresAt;
    expect(read(s).expiresAt).toBe(now + 1000);
    expect(readTripRates(s, stay, now + 1000).choices).toHaveLength(0);
  });
  it('refuses incomplete identity and a rejected provider, and labels limited results', () => {
    const example = sample();
    example.rates.result.kind = 'Limited';
    expect(read(example).message).toContain('неполные');
    expect(read(example).choices).toHaveLength(3);
    const status = example.rates.statuses?.[0];
    if (!status) throw new Error('Missing fixture status');
    status.kind = 'Failed';
    expect(read(example).choices).toHaveLength(0);
    const other = sample();
    other.searchKey = '';
    other.search.result.items[0].selectionKey = '';
    expect(read(other).choices).toHaveLength(0);
  });
  it.each([
    ['Failed', 'Ошибка'],
    ['Unsupported', 'не поддерживается'],
    ['Limited', 'неполные'],
    ['Complete', 'не найдено'],
  ] as const)('reports %s separately', (kind, label) => {
    const s = sample();
    s.rates.result = { kind, items: [], reason: 'fixture' };
    expect(read(s).message).toContain(label);
  });
});
