import {
  parseTripsJson,
  TripsContractError,
  tripBound,
  tripBrief,
  tripDate,
  tripDates,
  tripGuid,
  tripMinor,
  tripMoney,
  tripRecord,
  tripText,
} from './trips.decoder';
import { type TripBrief, tripCurrencies, tripInterests } from './trips.types';
import { tripItineraryReleases } from './trips-itinerary.releases';

function fail(): never {
  throw new TripsContractError();
}
function oneOf<T extends string>(value: unknown, values: readonly T[]): T {
  return typeof value === 'string' && values.includes(value as T) ? (value as T) : fail();
}
function list<T>(value: unknown, limit: number, decode: (item: unknown) => T): T[] {
  if (!Array.isArray(value) || value.length > limit) return fail();
  return value.map(decode);
}
function number(value: unknown, max: number, min = 0): number {
  return typeof value === 'number' && Number.isInteger(value) && value <= max && value >= min ? value : fail();
}
function flag(value: unknown): boolean {
  return typeof value === 'boolean' ? value : fail();
}
function instant(value: unknown, utc = false): string {
  const text = tripText(value, 40);
  if (
    !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,7})?(?:Z|[+-]\d\d:\d\d)$/.test(text) ||
    !Number.isFinite(Date.parse(text)) ||
    (utc && !/(?:Z|\+00:00)$/.test(text))
  )
    return fail();
  tripDate(text.slice(0, 10));
  return text;
}
function time(value: unknown): string {
  return typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : fail();
}
const december = {
  startDate: '2026-12-15',
  endDate: '2026-12-17',
  asOfUtc: '2026-12-02T15:38:37.137Z',
  version: '2',
  hash: '90687ca80b09bad874399c680d1a913e681156c40e83ccd2dc10806351fa15f9',
  offer: '/trips-data/saint-petersburg-outdoor/2/saint-petersburg-v2.manifest.json',
} as const;

function availabilityFacts(v: Record<string, unknown>) {
  const dates = tripDates(tripDate(v['startDate']), tripDate(v['endDate']));
  if (dates.length < 2 || dates.length > 3) return fail();
  return {
    dataMode: oneOf(v['dataMode'], ['fictional', 'captured'] as const),
    asOfUtc: instant(v['asOfUtc'], true),
    startDate: dates[0],
    endDate: dates[dates.length - 1],
  };
}
function checkedAvailability(v: Record<string, unknown>, captured: boolean) {
  const facts = availabilityFacts(v);
  if (
    facts.dataMode !== (captured ? 'captured' : 'fictional') ||
    (captured &&
      (facts.startDate !== december.startDate ||
        facts.endDate !== december.endDate ||
        historicalTicks(facts.asOfUtc) !== historicalTicks(december.asOfUtc)))
  )
    return fail();
  return facts;
}
export function decodeTripOptionAvailability(value: unknown) {
  const v = tripRecord(value, ['profileId', 'asOfUtc', 'startDate', 'endDate', 'dataMode']);
  const profileId = oneOf(v['profileId'], ['spb-option', 'spb-december-testing'] as const);
  return { ...checkedAvailability(v, profileId === 'spb-december-testing'), profileId };
}
export type TripOptionAvailability = ReturnType<typeof decodeTripOptionAvailability>;
export function decodeComparisonAvailability(value: unknown) {
  const v = tripRecord(value, ['profileId', 'catalogueVersion', 'asOfUtc', 'startDate', 'endDate', 'dataMode']);
  const profileId = oneOf(v['profileId'], ['compare-spb-options', 'compare-spb-december-2026'] as const);
  const captured = profileId === 'compare-spb-december-2026';
  const catalogueVersion = captured ? 'D' : 'C';
  if (v['catalogueVersion'] !== catalogueVersion) return fail();
  return { ...checkedAvailability(v, captured), profileId, catalogueVersion };
}
export type TripComparisonAvailability = ReturnType<typeof decodeComparisonAvailability>;
const unsupportedReasons = [
  'directionUnsupported',
  'dateRangeUnsupported',
  'groupUnsupported',
  'horizonUnsupported',
] as const;
const noMatchReasons = [
  'flightUnavailable',
  'hotelUnavailable',
  'timeIncompatible',
  'budgetExceeded',
  'noWalks',
  'calendarConflict',
] as const;
const rankedReasons = [
  'moreInterests',
  'moreStops',
  'completeFlightAndStay',
  'lowerComparablePrice',
  'equalByStableIds',
] as const;

export interface TripHotelEvent {
  date: string;
  start: string;
  end: string;
  kind: 'call' | 'meeting' | 'personal';
}

function hotelEvent(value: unknown): TripHotelEvent {
  const fields = tripRecord(value, ['date', 'start', 'end', 'kind']);
  const start = time(fields['start']),
    end = time(fields['end']);
  if (end <= start) return fail();
  return {
    date: tripDate(fields['date']),
    start,
    end,
    kind: oneOf(fields['kind'], ['call', 'meeting', 'personal'] as const),
  };
}

type OptionFormat = 'preview' | 'historicalV1';
function leg(value: unknown, format: OptionFormat) {
  const v = tripRecord(value, ['fromAirport', 'toAirport', 'departsAt', 'arrivesAt']);
  const airport = (a: unknown) => (typeof a === 'string' && /^[A-Z]{3}$/.test(a) ? a : fail());
  const departsAt = instant(v['departsAt']),
    arrivesAt = instant(v['arrivesAt']);
  if (format === 'preview' && Date.parse(departsAt) >= Date.parse(arrivesAt)) return fail();
  return { fromAirport: airport(v['fromAirport']), toAirport: airport(v['toAirport']), departsAt, arrivesAt };
}
function stop(value: unknown) {
  const v = tripRecord(value, [
    'id',
    'title',
    'start',
    'end',
    'dwellMinutes',
    'incomingEdgeId',
    'walkFromPreviousMinutes',
    'accessHoursKnown',
  ]);
  return {
    id: tripText(v['id'], 100),
    title: tripText(v['title'], 200),
    start: time(v['start']),
    end: time(v['end']),
    dwellMinutes: number(v['dwellMinutes'], 1440, 1),
    incomingEdgeId: v['incomingEdgeId'] === null ? null : tripText(v['incomingEdgeId'], 200),
    walkFromPreviousMinutes: number(v['walkFromPreviousMinutes'], 1440),
    accessHoursKnown: flag(v['accessHoursKnown']),
  };
}
function day(value: unknown) {
  const v = tripRecord(value, ['date', 'windowStart', 'windowEnd', 'stops', 'programmeMinutes', 'emptyReason']);
  const stops = list(v['stops'], 16, stop);
  const windowStart = v['windowStart'] === null ? null : time(v['windowStart']);
  const windowEnd = v['windowEnd'] === null ? null : time(v['windowEnd']);
  const emptyReason =
    v['emptyReason'] === null ? null : oneOf(v['emptyReason'], ['noWalkingWindow', 'noEligibleStops'] as const);
  if (
    (windowStart === null) !== (windowEnd === null) ||
    (stops.length === 0) !== (emptyReason !== null) ||
    (stops.length > 0 && windowStart === null)
  )
    return fail();
  return {
    date: tripDate(v['date']),
    windowStart,
    windowEnd,
    stops,
    programmeMinutes: number(v['programmeMinutes'], 1440),
    emptyReason,
  };
}
function priceLine(value: unknown, format: OptionFormat) {
  const v = tripRecord(value, ['component', 'kind', 'amount', 'currency']);
  return {
    component: oneOf(v['component'], ['flightBase', 'hotelBase', 'includedTax', 'localFee'] as const),
    kind: oneOf(v['kind'], ['travelerMandatory', 'included', 'unknownMandatory', 'supplierNet'] as const),
    amount: v['amount'] === null ? null : tripMoney(v['amount'], format === 'preview'),
    currency: v['currency'] === null ? null : oneOf(v['currency'], tripCurrencies),
  };
}
export type TripBeforeCheckIn = TripHotelWalkRequest;
export interface TripHotelWalkRequest {
  secondBlockId: string;
  bufferMinutes: number;
  baggage: 'estimate' | 'carry' | 'hotel' | 'room';
  replaceWalkAfter: true;
}

const hotelWalkReasons = ['dropOffBusy', 'pickupBusy', 'checkInBusy', 'meetingBuffer'] as const;

function readHotelWalk(value: unknown, timing: string[]) {
  const v = tripRecord(value, [
    'baggage',
    'dropEndMinute',
    'pickupMinute',
    'leaveMinute',
    'returnMinute',
    'requiredBufferMinutes',
    'bufferMinutes',
    ...timing,
  ]);
  const optional = (key: string) => (v[key] === null ? null : number(v[key], 1439));
  const walk = {
    baggage: oneOf(v['baggage'], ['estimate', 'carry', 'hotel'] as const),
    dropEndMinute: optional('dropEndMinute'),
    pickupMinute: optional('pickupMinute'),
    leaveMinute: number(v['leaveMinute'], 1079, 600),
    returnMinute: number(v['returnMinute'], 1080, 601),
    requiredBufferMinutes: number(v['requiredBufferMinutes'], 1439),
    bufferMinutes: number(v['bufferMinutes'], 1439),
  };
  return { walk, v };
}
function readEvening(value: unknown) {
  const v = tripRecord(value, ['leaveMinute', 'returnMinute', 'requiredBufferMinutes', 'bufferMinutes']);
  const leaveMinute = number(v['leaveMinute'], 1199, 600);
  const requiredBufferMinutes = number(v['requiredBufferMinutes'], 1439);
  return {
    leaveMinute,
    returnMinute: number(v['returnMinute'], 1200, leaveMinute + 1),
    requiredBufferMinutes,
    bufferMinutes: number(v['bufferMinutes'], 1439, requiredBufferMinutes),
  };
}
function readMorning(value: unknown) {
  const { walk, v } = readHotelWalk(value, ['arrivalMinute', 'checkInDoneMinute']);
  return {
    ...walk,
    arrivalMinute: number(v['arrivalMinute'], 1439),
    checkInDoneMinute: number(v['checkInDoneMinute'], 1439),
  };
}
function readCheckout(value: unknown) {
  const { walk, v } = readHotelWalk(value, ['airportMinute']);
  return { ...walk, airportMinute: number(v['airportMinute'], 1439) };
}

function tripOption(value: unknown, brief: TripBrief, format: OptionFormat, comparisonCatalogue: boolean) {
  const v = tripRecord(
    value,
    [
      'flight',
      'hotel',
      'days',
      'price',
      'coveredInterests',
      'unmetInterests',
      'selectionReason',
      'arrivalTransferMinutes',
      'departureTransferMinutes',
      'hotelToWalkMinutes',
      'walkToHotelMinutes',
    ],
    comparisonCatalogue ? ['hotelEvent', 'morning', 'afterCheckout', 'evening'] : [],
  );
  const f = tripRecord(v['flight'], ['id', 'adults', 'outbound', 'inbound']);
  const h = tripRecord(v['hotel'], ['id', 'name', 'adults', 'nights', 'checkInAt', 'checkOutAt']);
  const p = tripRecord(v['price'], [
    'currency',
    'knownSubtotal',
    'flightAndStayComplete',
    'budgetStatus',
    'components',
    'unpricedExpenses',
  ]);
  const dates = tripDates(brief.startDate, brief.endDate);
  const days = list(v['days'], 3, day);
  const event = Object.hasOwn(v, 'hotelEvent') ? hotelEvent(v['hotelEvent']) : undefined;
  if (event) {
    const schedule = days.find((d) => d.date === event.date);
    const checkIn = instant(h['checkInAt']),
      checkOut = instant(h['checkOutAt']);
    if (
      !schedule ||
      v['selectionReason'] !== 'singleDisplayedMatch' ||
      event.date + 'T' + event.start < checkIn.slice(0, 16) ||
      event.date + 'T' + event.end > checkOut.slice(0, 16) ||
      (schedule.windowStart !== null &&
        schedule.windowEnd !== null &&
        schedule.windowEnd > event.start &&
        schedule.windowStart < event.end)
    )
      return fail();
  }
  const knownSubtotal = tripMoney(p['knownSubtotal'], true);
  if (
    days.length !== dates.length ||
    days.some((d, i) => d.date !== dates[i]) ||
    h['adults'] !== brief.adults ||
    f['adults'] !== brief.adults ||
    h['nights'] !== days.length - 1 ||
    p['currency'] !== brief.currency ||
    (format === 'historicalV1' && p['knownSubtotal'] !== knownSubtotal)
  )
    return fail();
  const interests = (a: unknown) => list(a, tripInterests.length, (i) => oneOf(i, tripInterests));
  return {
    flight: {
      id: tripText(f['id'], 64),
      adults: number(f['adults'], 2, 1),
      outbound: leg(f['outbound'], format),
      inbound: leg(f['inbound'], format),
    },
    hotel: {
      id: tripText(h['id'], 64),
      name: tripText(h['name'], 200),
      adults: number(h['adults'], 2, 1),
      nights: number(h['nights'], 2, 1),
      checkInAt: instant(h['checkInAt']),
      checkOutAt: instant(h['checkOutAt']),
    },
    days,
    coveredInterests: interests(v['coveredInterests']),
    unmetInterests: interests(v['unmetInterests']),
    selectionReason: comparisonCatalogue
      ? oneOf(v['selectionReason'], [...rankedReasons, 'alternativeMatch', 'singleDisplayedMatch'] as const)
      : oneOf(v['selectionReason'], [...rankedReasons, 'onlyCompatibleOption'] as const),
    arrivalTransferMinutes: number(v['arrivalTransferMinutes'], 1440),
    departureTransferMinutes: number(v['departureTransferMinutes'], 1440),
    ...(event ? { hotelEvent: event } : {}),
    ...(Object.hasOwn(v, 'morning') ? { morning: readMorning(v['morning']) } : {}),
    ...(Object.hasOwn(v, 'evening') ? { evening: readEvening(v['evening']) } : {}),
    ...(Object.hasOwn(v, 'afterCheckout') ? { afterCheckout: readCheckout(v['afterCheckout']) } : {}),
    hotelToWalkMinutes: number(v['hotelToWalkMinutes'], 1440),
    walkToHotelMinutes: number(v['walkToHotelMinutes'], 1440),
    price: {
      currency: oneOf(p['currency'], tripCurrencies),
      knownSubtotal,
      flightAndStayComplete: flag(p['flightAndStayComplete']),
      budgetStatus: oneOf(p['budgetStatus'], ['notSpecified', 'indeterminate'] as const),
      components: list(p['components'], 32, (line) => priceLine(line, format)),
      unpricedExpenses: list(p['unpricedExpenses'], 8, (e) => oneOf(e, ['meals', 'transfers'] as const)),
    },
  };
}
function previewFacts(value: unknown, brief: TripBrief, format: OptionFormat) {
  const v = tripRecord(value, [
    'outcome',
    'reasons',
    'catalogueVersion',
    'policyVersion',
    'asOfUtc',
    'datasetId',
    'datasetVersion',
    'datasetHash',
    'attribution',
    'dataUrl',
    'option',
  ]);
  const datasetVersion = tripText(v['datasetVersion'], 32);
  const datasetId = oneOf(v['datasetId'], ['saint-petersburg-outdoor'] as const);
  const datasetHash = v['datasetHash'];
  const dataUrl = `/trips-data/${datasetId}/${datasetVersion}/saint-petersburg-v${datasetVersion}.manifest.json`;
  if (
    !/^[1-9]\d*$/.test(datasetVersion) ||
    typeof datasetHash !== 'string' ||
    !/^[0-9a-f]{64}$/.test(datasetHash) ||
    v['dataUrl'] !== dataUrl
  )
    return fail();
  const meta = {
    asOfUtc: instant(v['asOfUtc'], true),
    catalogueVersion: oneOf(v['catalogueVersion'], ['A', 'B', 'C', 'D'] as const),
    policyVersion: tripText(v['policyVersion'], 100),
    attribution: tripText(v['attribution'], 1024),
    dataUrl,
    datasetId,
    datasetVersion,
    datasetHash,
  };
  const captured = meta.catalogueVersion === 'D';
  if (
    captured &&
    (meta.datasetVersion !== december.version ||
      meta.datasetHash !== december.hash ||
      historicalTicks(meta.asOfUtc) !== historicalTicks(december.asOfUtc))
  )
    return fail();
  const outcome = oneOf(v['outcome'], ['option', 'noMatch', 'unsupported'] as const);
  if (outcome === 'option') {
    if (!Array.isArray(v['reasons']) || v['reasons'].length > 0) return fail();
    if (
      captured &&
      (brief.startDate !== december.startDate || brief.endDate !== december.endDate || brief.adults !== 2)
    )
      return fail();
    return {
      ...meta,
      outcome,
      option: tripOption(v['option'], brief, format, captured || meta.catalogueVersion === 'C'),
      reasons: [],
    };
  }
  const reasons = list(v['reasons'], 8, (r) =>
    outcome === 'unsupported' ? oneOf(r, unsupportedReasons) : oneOf(r, noMatchReasons),
  );
  if (v['option'] !== null || !reasons.length) return fail();
  return { ...meta, outcome, option: null, reasons };
}
function currentPreview(
  value: unknown,
  brief: TripBrief,
  discovery: TripOptionAvailability | TripComparisonAvailability,
  expectedEvent?: TripHotelEvent,
) {
  const preview = previewFacts(value, brief, 'preview');
  const actual = preview.option?.hotelEvent;
  if (
    actual?.date !== expectedEvent?.date ||
    actual?.start !== expectedEvent?.start ||
    actual?.end !== expectedEvent?.end ||
    actual?.kind !== expectedEvent?.kind
  )
    return fail();
  const captured =
    discovery.profileId === 'spb-december-testing' || discovery.profileId === 'compare-spb-december-2026';
  const release = captured ? december : tripItineraryReleases['saint-petersburg'];
  const allowedCatalogue = captured
    ? preview.catalogueVersion === 'D'
    : discovery.profileId === 'compare-spb-options'
      ? preview.catalogueVersion === 'C'
      : preview.catalogueVersion === 'A' || preview.catalogueVersion === 'B';
  if (
    !allowedCatalogue ||
    historicalTicks(preview.asOfUtc) !== historicalTicks(discovery.asOfUtc) ||
    preview.datasetVersion !== release.version ||
    preview.datasetHash !== release.hash ||
    preview.dataUrl !== release.offer
  )
    return fail();
  return preview;
}
export function decodeTripOptionPreview(value: unknown, brief: TripBrief, discovery: TripOptionAvailability) {
  return currentPreview(value, brief, discovery);
}
export type TripOptionPreview = ReturnType<typeof decodeTripOptionPreview>;

export interface TripOptionSelection {
  tripId: string;
  expiresAtUtc: string;
  selectionToken: string;
}
export function decodeOptionEnvelope(raw: string, brief: TripBrief, discovery: TripOptionAvailability) {
  const value = parseTripsJson(raw, 128 * 1024);
  if (!value || typeof value !== 'object' || !Object.hasOwn(value, 'preview')) {
    if (new TextEncoder().encode(raw).length > 32 * 1024) return fail();
    return { preview: decodeTripOptionPreview(value, brief, discovery), selection: null };
  }
  return optionEnvelope(value, brief, discovery);
}
function optionEnvelope(
  value: unknown,
  brief: TripBrief,
  discovery: TripOptionAvailability | TripComparisonAvailability,
  expectedEvent?: TripHotelEvent,
): { preview: TripOptionPreview; selection: TripOptionSelection | null } {
  const envelope = tripRecord(value, ['preview', 'selection']);
  tripBound(envelope['preview'], 32 * 1024);
  const preview = currentPreview(envelope['preview'], brief, discovery, expectedEvent);
  if (envelope['selection'] === null) return { preview, selection: null };
  const s = tripRecord(envelope['selection'], ['tripId', 'expiresAtUtc', 'selectionToken']);
  const token = s['selectionToken'];
  if (
    !preview.option ||
    typeof token !== 'string' ||
    !token.length ||
    token.length > 64 * 1024 ||
    /[^\x21-\x7e]/.test(token)
  )
    return fail();
  return {
    preview,
    selection: { tripId: tripGuid(s['tripId']), expiresAtUtc: instant(s['expiresAtUtc'], true), selectionToken: token },
  };
}
export interface TripMeetingFlexibility {
  blockId: string;
  maxDelayMinutes: number;
  bufferMinutes: number;
  delayMinutes?: number;
  exploreMinutes?: number;
  releasedPin?: string;
  firstStartMinute?: number;
  firstDurationMinutes?: number;
}

function readAlternative(value: unknown, flex: TripMeetingFlexibility) {
  const v = tripRecord(value, [
    'releasedPin',
    'delayMinutes',
    'bufferMinutes',
    'leaveMinute',
    'returnMinute',
    'stops',
    'shorter',
  ]);
  const releasedPin = v['releasedPin'] === null ? null : tripText(v['releasedPin'], 64);
  const delayMinutes = number(v['delayMinutes'], flex.maxDelayMinutes);
  const bufferMinutes = number(v['bufferMinutes'], 1439);
  const leaveMinute = number(v['leaveMinute'], 1079, 600);
  const returnMinute = number(v['returnMinute'], 1080, leaveMinute + 1);
  const stops = list(v['stops'], 4, stop);
  if (
    !stops.length ||
    endOfStops(stops, leaveMinute + 20, new Set()) !== returnMinute - 20 ||
    (releasedPin === null) !== (v['shorter'] !== null)
  )
    return fail();
  let shorter = null;
  if (releasedPin !== null) {
    if (!historicalId(releasedPin) || stops.length !== 1 || stops[0].id === releasedPin) return fail();
  } else {
    const s = tripRecord(v['shorter'], [
      'earliestStart',
      'latestStart',
      'startMinute',
      'durationMinutes',
      'originalStartBuffer',
    ]);
    const durationMinutes = number(s['durationMinutes'], 1439, 1);
    const earliestStart = number(s['earliestStart'], 1439);
    const latestStart = number(s['latestStart'], 1439 - durationMinutes, earliestStart);
    const startMinute = number(s['startMinute'], latestStart, earliestStart);
    const originalStartBuffer = s['originalStartBuffer'] === null ? null : number(s['originalStartBuffer'], 1439);
    if (
      durationMinutes !== flex.exploreMinutes ||
      startMinute + durationMinutes > leaveMinute ||
      latestStart + durationMinutes + 40 + stops.reduce((total, s) => total + s.dwellMinutes, 0) > 1080 ||
      bufferMinutes < flex.bufferMinutes
    )
      return fail();
    shorter = { earliestStart, latestStart, startMinute, durationMinutes, originalStartBuffer };
  }
  if (returnMinute + bufferMinutes >= 1440) return fail();
  return { releasedPin, delayMinutes, bufferMinutes, leaveMinute, returnMinute, stops, shorter };
}
export type TripWalkAlternative = ReturnType<typeof readAlternative>;

function meetingAdvice(value: unknown, flex: TripMeetingFlexibility, success: boolean) {
  const v = tripRecord(value, [
    'leaveMinute',
    'returnMinute',
    'minimumDelay',
    'quarterDelay',
    'bufferedDelay',
    'suggestedDelay',
    'selectedDelay',
    'stops',
  ]);
  const stops = list(v['stops'], 4, stop);
  const leaveMinute = number(v['leaveMinute'], 1079, 600);
  const returnMinute = number(v['returnMinute'], 1080, leaveMinute + 1);
  // Only the fictional comparison has this contract and both hotel walks take 20 minutes.
  if (!stops.length || endOfStops(stops, leaveMinute + 20, new Set()) !== returnMinute - 20) return fail();
  const minimumDelay = number(v['minimumDelay'], 1439);
  const delay = (key: string) => (v[key] === null ? null : number(v[key], 1439, minimumDelay));
  const quarterDelay = delay('quarterDelay'),
    bufferedDelay = delay('bufferedDelay'),
    suggestedDelay = delay('suggestedDelay'),
    selectedDelay = delay('selectedDelay');
  const recommended = [suggestedDelay, bufferedDelay].find((d) => d !== null && d <= flex.maxDelayMinutes) ?? null;
  if (
    success !== (selectedDelay !== null) ||
    (flex.delayMinutes === undefined && selectedDelay !== recommended) ||
    (suggestedDelay !== null && (quarterDelay === null || suggestedDelay < quarterDelay)) ||
    (suggestedDelay !== null && (bufferedDelay === null || suggestedDelay < bufferedDelay)) ||
    (flex.bufferMinutes === 0 && (bufferedDelay !== minimumDelay || suggestedDelay !== quarterDelay)) ||
    (selectedDelay !== null &&
      (bufferedDelay === null ||
        selectedDelay < bufferedDelay ||
        selectedDelay > flex.maxDelayMinutes ||
        (flex.delayMinutes !== undefined && selectedDelay !== flex.delayMinutes)))
  )
    return fail();
  if (flex.releasedPin && (stops.length !== 1 || stops[0].id === flex.releasedPin)) return fail();
  return { leaveMinute, returnMinute, minimumDelay, quarterDelay, bufferedDelay, suggestedDelay, selectedDelay, stops };
}
export type TripMeetingAdvice = ReturnType<typeof meetingAdvice>;

export function decodeTripComparison(
  raw: string,
  brief: TripBrief,
  discovery: TripComparisonAvailability,
  expectedEvent?: TripHotelEvent,
  flexibility?: TripMeetingFlexibility,
  beforeCheckIn?: TripHotelWalkRequest,
  afterCheckout?: TripHotelWalkRequest,
  evening?: TripHotelWalkRequest,
) {
  const v = tripRecord(
    parseTripsJson(raw, 128 * 1024),
    ['outcome', 'reasons', 'items'],
    flexibility?.exploreMinutes !== undefined ? ['meeting', 'alternatives'] : flexibility ? ['meeting'] : [],
  );
  const outcome = oneOf(v['outcome'], ['options', 'noMatch', 'unsupported'] as const);
  const reasons = list(v['reasons'], 8, (r) =>
    outcome === 'unsupported'
      ? oneOf(r, unsupportedReasons)
      : afterCheckout
        ? oneOf(r, [
            ...noMatchReasons,
            ...hotelWalkReasons,
            'departureOccupied',
            'departureUnavailable',
            'airportBuffer',
            'airportTravelBusy',
          ] as const)
        : evening
          ? oneOf(r, [...noMatchReasons, 'checkInBusy', 'meetingBuffer'] as const)
          : beforeCheckIn
            ? oneOf(r, [...noMatchReasons, ...hotelWalkReasons, 'morningUnavailable'] as const)
            : oneOf(r, noMatchReasons),
  );
  const items = list(v['items'], 2, (item) => optionEnvelope(item, brief, discovery, expectedEvent));
  const request = beforeCheckIn ?? afterCheckout;
  const current = items[0]?.preview.option;
  const schedule = afterCheckout ? current?.afterCheckout : current?.morning;
  if (evening) {
    if (
      request ||
      flexibility ||
      discovery.profileId !== 'compare-spb-options' ||
      !evening.replaceWalkAfter ||
      evening.baggage !== 'room' ||
      items.length > 1 ||
      (outcome === 'options' && current?.evening?.requiredBufferMinutes !== evening.bufferMinutes)
    )
      return fail();
  } else if (items.some((item) => item.preview.option?.evening)) return fail();
  if (request) {
    if (
      flexibility ||
      (beforeCheckIn && afterCheckout) ||
      request.baggage === 'room' ||
      discovery.profileId !== 'compare-spb-options' ||
      !request.replaceWalkAfter ||
      items.length > 1 ||
      (outcome === 'options' &&
        (!schedule ||
          schedule.baggage !== request.baggage ||
          schedule.requiredBufferMinutes !== request.bufferMinutes ||
          (schedule.baggage === 'estimate' && items[0].selection)))
    )
      return fail();
  } else if (items.some((item) => item.preview.option?.morning || item.preview.option?.afterCheckout)) return fail();
  if ((outcome === 'options') !== items.length > 0 || (outcome === 'options') !== (reasons.length === 0)) return fail();
  for (const [index, item] of items.entries()) {
    const option = item.preview.option;
    if (
      !option ||
      !validHistoricalOption(option, brief) ||
      item.preview.policyVersion !== items[0].preview.policyVersion
    )
      return fail();
    if (
      (option.selectionReason === 'singleDisplayedMatch') !== (items.length === 1) ||
      (option.selectionReason === 'alternativeMatch') !== (index === 1)
    )
      return fail();
  }
  const [first, second] = items;
  if (
    first?.preview.option &&
    second?.preview.option &&
    visibleJourney(first.preview.option) === visibleJourney(second.preview.option)
  )
    return fail();
  if (
    second &&
    first.preview.option?.flight.id === second.preview.option?.flight.id &&
    first.preview.option?.hotel.id === second.preview.option?.hotel.id
  )
    return fail();
  if (
    first?.selection &&
    second?.selection &&
    (first.selection.tripId === second.selection.tripId ||
      first.selection.selectionToken === second.selection.selectionToken)
  )
    return fail();
  if (
    flexibility &&
    (discovery.profileId !== 'compare-spb-options' ||
      items.length > 1 ||
      (outcome === 'options' && !v['meeting']) ||
      (v['meeting'] !== undefined &&
        outcome !== 'options' &&
        (outcome !== 'noMatch' || reasons.length !== 1 || reasons[0] !== 'calendarConflict')))
  )
    return fail();
  const meeting =
    flexibility && v['meeting'] !== undefined
      ? meetingAdvice(v['meeting'], flexibility, outcome === 'options')
      : undefined;
  const alternatives =
    !flexibility || v['alternatives'] === undefined
      ? undefined
      : list(v['alternatives'], 3, (item) => readAlternative(item, flexibility));
  if (
    alternatives &&
    (outcome !== 'noMatch' ||
      reasons.length !== 1 ||
      reasons[0] !== 'calendarConflict' ||
      new Set(alternatives.map((a) => a.releasedPin)).size !== alternatives.length ||
      alternatives.filter((a) => a.releasedPin !== null).length > 2)
  )
    return fail();
  return { outcome, reasons, items, ...(meeting ? { meeting } : {}), ...(alternatives ? { alternatives } : {}) };
}
export type TripComparison = ReturnType<typeof decodeTripComparison>;

// Technical offer, stop and path IDs do not change the traveler's schedule or costs.
function visibleJourney(option: NonNullable<TripOptionPreview['option']>): string {
  const { flight, hotel, days, price } = option;
  return JSON.stringify([
    [flight.outbound, flight.inbound].map((leg) => [
      leg.fromAirport,
      leg.toAirport,
      leg.departsAt.slice(0, 16),
      leg.arrivesAt.slice(0, 16),
    ]),
    hotel.name,
    hotel.checkInAt.slice(0, 16),
    hotel.checkOutAt.slice(0, 16),
    days.map((d) => [
      d.date,
      d.windowStart,
      d.windowEnd,
      d.programmeMinutes,
      d.emptyReason,
      d.stops.map((s) => [s.title, s.start, s.end, s.dwellMinutes, s.walkFromPreviousMinutes, s.accessHoursKnown]),
    ]),
    price.components.map((line) => JSON.stringify([line.component, line.kind, line.currency, line.amount])).sort(),
  ]);
}

export function decodeSavedTripOption(value: unknown) {
  const wrapper = tripRecord(value, ['savedOption']);
  if (wrapper['savedOption'] === null) return null;
  const s = tripRecord(
    wrapper['savedOption'],
    ['version', 'brief', 'preview', 'savedAtUtc'],
    ['decisions', 'eventBlockId', 'createdAs'],
  );
  tripBound(s, 40 * 1024);
  if (s['version'] !== 1) return fail();
  const brief = tripBrief(s['brief']);
  if (brief.originId !== 'moscow' || brief.destinationId !== 'saint-petersburg') return fail();
  const preview = previewFacts(s['preview'], brief, 'historicalV1');
  const savedAtUtc = instant(s['savedAtUtc'], true);
  if (
    historicalTicks(savedAtUtc) === firstHistoricalTick ||
    !historicalId(preview.policyVersion) ||
    !preview.option ||
    !validHistoricalOption(preview.option, brief)
  )
    return fail();
  const eventBlockId = Object.hasOwn(s, 'eventBlockId') ? tripGuid(s['eventBlockId']) : undefined;
  if (eventBlockId && !preview.option.hotelEvent) return fail();
  const createdAs = Object.hasOwn(s, 'createdAs') ? oneOf(s['createdAs'], ['copy', 'previous'] as const) : undefined;
  const decisions = Object.hasOwn(s, 'decisions') ? decodeDecisions(s['decisions'], preview.option) : undefined;
  const evening = preview.option.evening;
  if (evening) {
    const second = decisions?.hotelBlocks?.find((b) => b.walkAfter);
    const minute = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
    if (
      preview.catalogueVersion !== 'C' ||
      preview.datasetHash !== tripItineraryReleases['saint-petersburg'].hash ||
      preview.datasetVersion !== '1' ||
      !decisions?.walkDates.includes(brief.startDate) ||
      !second ||
      second.date !== brief.startDate ||
      minute(second.end) + 15 !== evening.leaveMinute ||
      !decisions.hotelBlocks?.some(
        (b) => b.date === brief.startDate && minute(b.end) + evening.bufferMinutes <= minute(second.start),
      )
    )
      return fail();
  }
  const schedule = preview.option.morning ?? preview.option.afterCheckout;
  if (
    schedule &&
    (schedule.baggage === 'estimate' ||
      !decisions?.hotelBlocks ||
      !decisions.walkDates.includes(preview.option.afterCheckout ? brief.endDate : brief.startDate) ||
      decisions.hotelBlocks.filter((b) => b.date === brief.startDate).length < 2 ||
      decisions.hotelBlocks.some((b) => b.walkAfter))
  )
    return fail();
  if (
    decisions?.hotelBlocks &&
    (preview.catalogueVersion !== 'C' || decisions.hotelBlocks.some((b) => b.blockId === eventBlockId))
  )
    return fail();
  return {
    version: 1 as const,
    brief,
    preview,
    savedAtUtc,
    ...(decisions ? { decisions } : {}),
    ...(eventBlockId ? { eventBlockId } : {}),
    ...(createdAs ? { createdAs } : {}),
  };
}

function decodeDecisions(value: unknown, option: HistoricalOption) {
  const d = tripRecord(value, ['pinned', 'excluded', 'walkDates'], ['hotelBlocks']);
  const place = (item: unknown) => {
    const p = tripRecord(item, ['id', 'title']);
    const id = tripText(p['id'], 64);
    if (!historicalId(id)) return fail();
    return { id, title: tripText(p['title'], 200) };
  };
  const pinned = list(d['pinned'], 24, place),
    excluded = list(d['excluded'], 24, place),
    walkDates = list(d['walkDates'], 3, tripDate);
  const places = [...pinned, ...excluded];
  const stops = option.days.flatMap((day) => day.stops);
  if (
    places.length > 24 ||
    new Set(places.map((p) => p.id)).size !== places.length ||
    new Set(walkDates).size !== walkDates.length ||
    walkDates.some((date) => !option.days.some((day) => day.date === date && day.stops.length)) ||
    pinned.some((p) => !stops.some((stop) => stop.id === p.id && stop.title === p.title)) ||
    excluded.some((p) => stops.some((stop) => stop.id === p.id))
  )
    return fail();
  const hotelBlocks = Object.hasOwn(d, 'hotelBlocks')
    ? list(d['hotelBlocks'], 24, (item) => {
        const b = tripRecord(item, ['blockId', 'date', 'start', 'end', 'walkAfter']);
        return {
          blockId: tripGuid(b['blockId']),
          date: tripDate(b['date']),
          start: time(b['start']),
          end: time(b['end']),
          walkAfter: flag(b['walkAfter']),
        };
      })
    : undefined;
  if (hotelBlocks && (!hotelBlocks.length || !fitsHotelBlocks(option, hotelBlocks))) return fail();
  return { pinned, excluded, walkDates, ...(hotelBlocks ? { hotelBlocks } : {}) };
}

export interface TripHotelBlock {
  blockId: string;
  date: string;
  start: string;
  end: string;
  walkAfter: boolean;
}

// Recheck the whole displayed interval, including both hotel journeys, on read and before review.
export function fitsHotelBlocks(option: HistoricalOption, blocks: TripHotelBlock[]) {
  if (!blocks.length) return true;
  if (
    option.selectionReason !== 'singleDisplayedMatch' ||
    new Set(blocks.map((b) => b.blockId)).size !== blocks.length ||
    blocks.filter((b) => b.walkAfter).length > 1 ||
    option.hotelToWalkMinutes !== 20 ||
    option.walkToHotelMinutes !== 20
  )
    return false;
  const minute = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const events = option.hotelEvent ? [...blocks, option.hotelEvent] : blocks;
  return blocks.every((b) => {
    const day = option.days.find((d) => d.date === b.date);
    if (
      !day ||
      b.start >= b.end ||
      (b.walkAfter && !day.stops.length) ||
      b.date + 'T' + b.start < option.hotel.checkInAt.slice(0, 16) ||
      b.date + 'T' + b.end > option.hotel.checkOutAt.slice(0, 16) ||
      events.some((e) => e !== b && e.date === b.date && e.start < b.end && e.end > b.start)
    )
      return false;
    return (
      !day.windowStart ||
      !day.windowEnd ||
      minute(day.windowStart) - option.hotelToWalkMinutes >= minute(b.end) ||
      (!b.walkAfter && minute(day.windowEnd) + option.walkToHotelMinutes <= minute(b.start))
    );
  });
}
export type SavedTripOption = NonNullable<ReturnType<typeof decodeSavedTripOption>> & { canRebuild?: boolean };

type HistoricalOption = NonNullable<TripOptionPreview['option']>;
const historicalId = (value: string) => /^[A-Za-z0-9_-]+$/.test(value);
const firstHistoricalTick = BigInt(Date.parse('0001-01-01T00:00:00Z')) * 10000n;
const lastHistoricalTick = BigInt(Date.parse('9999-12-31T23:59:59.999Z')) * 10000n + 9999n;

// DateTimeOffset preserves seven fractional digits and allows offsets through ±14:00.
function historicalTicks(iso: string): bigint {
  if (!iso.endsWith('Z') && iso.slice(-5) > '14:00') return fail();
  const fraction = iso.match(/\.(\d+)/)?.[1] ?? '';
  const ticks = BigInt(Date.parse(iso)) * 10000n + BigInt(fraction.padEnd(7, '0').slice(3));
  return ticks >= firstHistoricalTick && ticks <= lastHistoricalTick ? ticks : fail();
}

function validHotelWalk(option: HistoricalOption, brief: TripBrief): boolean {
  const { morning, afterCheckout, evening } = option;
  const weekend = brief.startDate === '2026-10-31' && brief.endDate === '2026-11-01';
  if (!weekend) return !morning && !afterCheckout && !evening;
  const minute = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
  const checkIn = minute(option.hotel.checkInAt.slice(11, 16));
  const checkOut = minute(option.hotel.checkOutAt.slice(11, 16));
  const first = option.days[0],
    sunday = option.days[1],
    finalStop = sunday.stops.at(-1);
  if (!afterCheckout && finalStop && minute(finalStop.end) + option.walkToHotelMinutes > checkOut) return false;
  if (
    !morning &&
    first.stops.length &&
    (!first.windowStart || minute(first.windowStart) - option.hotelToWalkMinutes < checkIn)
  )
    return false;
  if (evening) {
    const [arch, bridge] = first.stops;
    return (
      !morning &&
      !afterCheckout &&
      option.selectionReason === 'singleDisplayedMatch' &&
      option.flight.id === 'RT5' &&
      option.hotel.id === 'H4' &&
      first.stops.length === 2 &&
      arch.id === 'spb-general-staff' &&
      bridge.id === 'spb-pevchesky-bridge' &&
      bridge.incomingEdgeId === 'walk-spb-general-staff-spb-pevchesky-bridge' &&
      !arch.accessHoursKnown &&
      !bridge.accessHoursKnown &&
      first.windowStart === arch.start &&
      first.windowEnd === bridge.end &&
      minute(arch.start) - option.hotelToWalkMinutes === evening.leaveMinute &&
      minute(bridge.end) + option.walkToHotelMinutes === evening.returnMinute
    );
  }
  const lastSaturday = first.stops.at(-1);
  if (lastSaturday && minute(lastSaturday.end) + option.walkToHotelMinutes > 1080) return false;
  const schedule = morning ?? afterCheckout;
  if (!schedule) return true;
  if ((morning && afterCheckout) || option.selectionReason !== 'singleDisplayedMatch') return false;
  const day = afterCheckout ? sunday : first,
    last = day.stops.at(-1);
  const storage = schedule.baggage !== 'carry';
  const start = morning?.arrivalMinute ?? checkOut;
  const deadline = afterCheckout ? afterCheckout.airportMinute - 15 : checkIn;
  if (
    afterCheckout &&
    (first.stops.length ||
      option.departureTransferMinutes !== 180 ||
      afterCheckout.airportMinute !==
        minute(option.flight.inbound.departsAt.slice(11, 16)) - option.departureTransferMinutes)
  )
    return false;
  if (
    morning &&
    (morning.arrivalMinute !== minute(option.flight.outbound.arrivesAt.slice(11, 16)) + option.arrivalTransferMinutes ||
      morning.checkInDoneMinute !== checkIn + 15)
  )
    return false;
  return (
    !!day.windowStart &&
    !!day.windowEnd &&
    !!last &&
    schedule.dropEndMinute === (storage ? start + 15 : null) &&
    schedule.pickupMinute === (storage ? deadline - 10 : null) &&
    schedule.leaveMinute === minute(day.windowStart) - option.hotelToWalkMinutes &&
    schedule.returnMinute === minute(last.end) + option.walkToHotelMinutes &&
    schedule.leaveMinute >= (schedule.dropEndMinute ?? start) &&
    minute(day.windowEnd) + option.walkToHotelMinutes <= (schedule.pickupMinute ?? deadline) &&
    schedule.bufferMinutes >= schedule.requiredBufferMinutes
  );
}

function validHistoricalOption(option: HistoricalOption, brief: TripBrief): boolean {
  const { flight, hotel } = option;
  const { outbound, inbound } = flight;
  const displayed = [...option.coveredInterests, ...option.unmetInterests];
  return (
    historicalId(flight.id) &&
    historicalId(hotel.id) &&
    outbound.fromAirport === 'SVO' &&
    outbound.toAirport === 'LED' &&
    inbound.fromAirport === 'LED' &&
    inbound.toAirport === 'SVO' &&
    [outbound.departsAt, outbound.arrivesAt, hotel.checkInAt].every((iso) => iso.slice(0, 10) === brief.startDate) &&
    [inbound.departsAt, inbound.arrivesAt, hotel.checkOutAt].every((iso) => iso.slice(0, 10) === brief.endDate) &&
    historicalTicks(outbound.departsAt) < historicalTicks(outbound.arrivesAt) &&
    historicalTicks(outbound.arrivesAt) <= historicalTicks(hotel.checkInAt) &&
    historicalTicks(hotel.checkInAt) < historicalTicks(hotel.checkOutAt) &&
    historicalTicks(hotel.checkOutAt) <= historicalTicks(inbound.departsAt) &&
    historicalTicks(inbound.departsAt) < historicalTicks(inbound.arrivesAt) &&
    displayed.length === brief.interests.length &&
    brief.interests.every((interest) => displayed.includes(interest)) &&
    validHistoricalPrice(option.price, brief) &&
    validHistoricalDays(option.days) &&
    validHotelWalk(option, brief)
  );
}

function validHistoricalPrice(price: HistoricalOption['price'], brief: TripBrief): boolean {
  let subtotal = 0n;
  const comparableBases = new Set<string>();
  let missingMandatory = false;
  for (const line of price.components) {
    if (
      (line.currency === null) !== (line.amount === null) ||
      (line.kind === 'unknownMandatory' && line.amount !== null)
    )
      return false;
    if (line.kind === 'travelerMandatory' && line.currency === brief.currency && line.amount !== null) {
      subtotal += tripMinor(line.amount);
      comparableBases.add(line.component);
    } else if (line.kind === 'travelerMandatory' || line.kind === 'unknownMandatory') {
      missingMandatory = true;
    }
  }
  const complete = !missingMandatory && comparableBases.has('flightBase') && comparableBases.has('hotelBase');
  return (
    price.components.length > 0 &&
    price.flightAndStayComplete === complete &&
    subtotal === tripMinor(price.knownSubtotal) &&
    price.budgetStatus === (brief.totalBudget === null ? 'notSpecified' : 'indeterminate') &&
    new Set(price.unpricedExpenses).size === price.unpricedExpenses.length
  );
}

function validHistoricalDays(days: HistoricalOption['days']): boolean {
  const visited = new Set<string>();
  const minute = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  for (const day of days) {
    if (
      day.stops.length > 4 ||
      (day.windowStart !== null && day.windowEnd !== null && day.windowStart >= day.windowEnd)
    )
      return false;
    if (!day.stops.length) {
      if (
        day.programmeMinutes !== 0 ||
        day.emptyReason !== (day.windowStart === null ? 'noWalkingWindow' : 'noEligibleStops')
      )
        return false;
      continue;
    }
    if (!day.windowStart || !day.windowEnd) return false;
    const end = endOfStops(day.stops, minute(day.windowStart), visited);
    if (end === null || end > minute(day.windowEnd) || day.programmeMinutes !== end - minute(day.windowStart))
      return false;
  }
  return visited.size > 0;
}

function endOfStops(stops: ReturnType<typeof stop>[], cursor: number, visited: Set<string>): number | null {
  const minute = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  for (const [index, stop] of stops.entries()) {
    const start = minute(stop.start),
      end = minute(stop.end);
    if (
      !historicalId(stop.id) ||
      visited.has(stop.id) ||
      (stop.incomingEdgeId !== null && !historicalId(stop.incomingEdgeId)) ||
      (index === 0) !== (stop.incomingEdgeId === null) ||
      (index === 0 && stop.walkFromPreviousMinutes !== 0) ||
      start < cursor + stop.walkFromPreviousMinutes ||
      end - start !== stop.dwellMinutes
    )
      return null;
    visited.add(stop.id);
    cursor = end;
  }
  return cursor;
}
