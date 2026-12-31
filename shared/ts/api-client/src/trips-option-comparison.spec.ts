import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { TripsContractError } from './trips.decoder';
import { tripItineraryReleases } from './trips-itinerary.releases';
import {
  decodeComparisonAvailability,
  decodeSavedTripOption,
  decodeTripComparison,
  decodeTripOptionPreview,
} from './trips-option.decoder';

const historical = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../../../../tests/fixtures/trips-saved-option-v1.json'), 'utf8'),
).history;
const brief = historical.brief;
const release = tripItineraryReleases['saint-petersburg'];
const discovery = decodeComparisonAvailability({
  profileId: 'compare-spb-options',
  catalogueVersion: 'C',
  asOfUtc: historical.preview.asOfUtc,
  startDate: brief.startDate,
  endDate: brief.endDate,
  dataMode: 'fictional',
});
function sample() {
  const first = {
    ...structuredClone(historical.preview),
    datasetVersion: release.version,
    datasetHash: release.hash,
    dataUrl: release.offer,
    catalogueVersion: 'C',
  };
  first.option.selectionReason = 'lowerComparablePrice';
  const second = structuredClone(first);
  second.option.hotel.id = 'H2';
  second.option.hotel.name = 'Вторая гостиница';
  second.option.selectionReason = 'alternativeMatch';
  const selection = {
    tripId: '80000000-0000-4000-8000-000000000001',
    expiresAtUtc: '2026-12-01T12:15:00Z',
    selectionToken: 'first',
  };
  return {
    outcome: 'options',
    reasons: [],
    items: [
      { preview: first, selection },
      {
        preview: second,
        selection: { ...selection, tripId: '80000000-0000-4000-8000-000000000002', selectionToken: 'second' },
      },
    ],
  };
}
const decode = (body: unknown) => decodeTripComparison(JSON.stringify(body), brief, discovery);
function weekendSample() {
  const { preview, selection } = sample().items[0];
  const weekend = { ...brief, startDate: '2026-10-31', endDate: '2026-11-01' };
  const option = JSON.parse(
    JSON.stringify(preview.option)
      .replaceAll(brief.startDate, weekend.startDate)
      .replaceAll(brief.endDate, weekend.endDate),
  );
  preview.option = option;
  option.selectionReason = 'singleDisplayedMatch';
  return { preview, selection, weekend, option };
}
it('binds the morning to the selected baggage mode and rejects a writable estimate or contradictory history', () => {
  const { preview, selection, weekend, option } = weekendSample();
  const day = option.days[0];
  Object.assign(day, { windowStart: '11:05', windowEnd: '13:30' });
  Object.assign(day.stops[0], { start: '11:05', end: '11:15' });
  Object.assign(day.stops[1], { start: '11:20', end: '11:30' });
  option.morning = {
    baggage: 'estimate',
    arrivalMinute: 630,
    dropEndMinute: 645,
    pickupMinute: 830,
    checkInDoneMinute: 855,
    leaveMinute: 645,
    returnMinute: 710,
    requiredBufferMinutes: 15,
    bufferMinutes: 30,
  };
  const secondBlockId = '80000000-0000-4000-8000-000000000003';
  const check = (baggage: 'estimate' | 'hotel' | 'carry', save = false) =>
    decodeTripComparison(
      JSON.stringify({ outcome: 'options', reasons: [], items: [{ preview, selection: save ? selection : null }] }),
      weekend,
      discovery,
      undefined,
      undefined,
      { secondBlockId, baggage, bufferMinutes: 15, replaceWalkAfter: true },
    );
  expect(check('estimate').items[0].selection).toBeNull();
  expect(() => check('estimate', true)).toThrow(TripsContractError);
  expect(() => check('hotel')).toThrow(TripsContractError);
  const mark = { date: weekend.startDate, walkAfter: false };
  const hotelBlocks = [
    { ...mark, blockId: selection.tripId, start: '14:30', end: '15:30' },
    { ...mark, blockId: secondBlockId, start: '16:00', end: '18:00' },
  ];
  const saved = () =>
    decodeSavedTripOption({
      savedOption: {
        ...historical,
        brief: weekend,
        preview,
        decisions: { pinned: [], excluded: [], walkDates: [weekend.startDate], hotelBlocks },
      },
    });
  expect(saved).toThrow(TripsContractError);
  option.morning.baggage = 'hotel';
  expect(check('hotel', true).items[0].preview.option?.morning).toEqual(option.morning);
  expect(saved()?.preview.option?.morning).toEqual(option.morning);
  const confirmed = option.morning;
  delete option.morning;
  expect(saved).toThrow(TripsContractError);
  option.morning = confirmed;
  option.morning.returnMinute++;
  expect(saved).toThrow(TripsContractError);
  option.morning.returnMinute--;
  option.morning.baggage = 'carry';
  expect(() => check('carry')).toThrow(TripsContractError);
  Object.assign(option.morning, { dropEndMinute: null, pickupMinute: null });
  expect(check('carry', true).items[0].preview.option?.morning).toEqual(option.morning);
  hotelBlocks[0].walkAfter = true;
  expect(saved).toThrow(TripsContractError);
});
it('binds evening saving to the reviewed route, the second meeting and a return by 20:00', () => {
  const { preview, selection, weekend, option } = weekendSample();
  option.flight.id = 'RT5';
  option.hotel.id = 'H4';
  const day = option.days[0];
  Object.assign(day, { windowStart: '18:35', windowEnd: '19:19', programmeMinutes: 44 });
  Object.assign(day.stops[0], { id: 'spb-general-staff', start: '18:35', end: '18:55', dwellMinutes: 20 });
  Object.assign(day.stops[1], {
    id: 'spb-pevchesky-bridge',
    incomingEdgeId: 'walk-spb-general-staff-spb-pevchesky-bridge',
    start: '19:04',
    end: '19:19',
    dwellMinutes: 15,
    walkFromPreviousMinutes: 9,
  });
  const evening = { leaveMinute: 1095, returnMinute: 1179, requiredBufferMinutes: 15, bufferMinutes: 30 };
  option.evening = evening;
  const secondBlockId = '80000000-0000-4000-8000-000000000003';
  const request = { secondBlockId, baggage: 'room', bufferMinutes: 15, replaceWalkAfter: true } as const;
  const check = (explicit = true) =>
    decodeTripComparison(
      JSON.stringify({ outcome: 'options', reasons: [], items: [{ preview, selection }] }),
      weekend,
      discovery,
      undefined,
      undefined,
      undefined,
      undefined,
      explicit ? request : undefined,
    );
  const hotelBlocks = [
    { date: weekend.startDate, blockId: selection.tripId, walkAfter: false, start: '14:30', end: '15:30' },
    { date: weekend.startDate, blockId: secondBlockId, walkAfter: true, start: '16:00', end: '18:00' },
  ];
  const saved = () =>
    decodeSavedTripOption({
      savedOption: {
        ...historical,
        brief: weekend,
        preview,
        decisions: { pinned: [], excluded: [], walkDates: [weekend.startDate], hotelBlocks },
      },
    });
  expect(check().items[0].preview.option?.evening).toEqual(evening);
  expect(saved()?.preview.option?.evening).toEqual(evening);
  expect(() => check(false)).toThrow(TripsContractError);
  hotelBlocks[1].end = '18:01';
  expect(saved).toThrow(TripsContractError);
  hotelBlocks[1].end = '18:00';
  option.evening = { ...evening, returnMinute: 1201 };
  expect(check).toThrow(TripsContractError);
  delete option.evening;
  expect(saved).toThrow(TripsContractError);
  option.evening = evening;
  day.stops[1].id = 'other';
  expect(check).toThrow(TripsContractError);
});
it('requires a separate checkout choice, both travel legs, pickup and the full airport reserve', () => {
  const { preview, selection, weekend, option } = weekendSample();
  const [sat, sun] = option.days;
  option.hotel.checkOutAt = weekend.endDate + 'T12:00:00+03:00';
  Object.assign(option.flight.inbound, {
    departsAt: weekend.endDate + 'T18:00:00+03:00',
    arrivesAt: weekend.endDate + 'T19:30:00+03:00',
  });
  Object.assign(sun, {
    windowStart: '12:35',
    windowEnd: '14:15',
    stops: sat.stops,
    programmeMinutes: 25,
    emptyReason: null,
  });
  Object.assign(sat, {
    windowStart: null,
    windowEnd: null,
    stops: [],
    programmeMinutes: 0,
    emptyReason: 'noWalkingWindow',
  });
  Object.assign(sun.stops[0], { start: '12:35', end: '12:45' });
  Object.assign(sun.stops[1], { start: '12:50', end: '13:00' });
  const secondBlockId = '80000000-0000-4000-8000-000000000003';
  const request = { secondBlockId, baggage: 'hotel', bufferMinutes: 15, replaceWalkAfter: true } as const;
  const check = (move = true) =>
    decodeTripComparison(
      JSON.stringify({ outcome: 'options', reasons: [], items: [{ preview, selection }] }),
      weekend,
      discovery,
      undefined,
      undefined,
      move ? undefined : request,
      move ? request : undefined,
    );
  const blocked = JSON.stringify({ outcome: 'noMatch', reasons: ['airportTravelBusy'], items: [] });
  expect(decodeTripComparison(blocked, weekend, discovery, undefined, undefined, undefined, request).reasons).toEqual([
    'airportTravelBusy',
  ]);
  expect(() => decodeTripComparison(blocked, weekend, discovery, undefined, undefined, request)).toThrow(
    TripsContractError,
  );
  const mark = { date: weekend.startDate, walkAfter: false };
  const hotelBlocks = [
    { ...mark, blockId: selection.tripId, start: '14:30', end: '15:30' },
    { ...mark, blockId: secondBlockId, start: '16:00', end: '18:00' },
  ];
  const saved = () =>
    decodeSavedTripOption({
      savedOption: {
        ...historical,
        brief: weekend,
        preview,
        decisions: { walkDates: [weekend.endDate], hotelBlocks, pinned: [], excluded: [] },
      },
    });
  expect(saved).toThrow(TripsContractError);
  const timing = {
    baggage: 'hotel',
    dropEndMinute: 735,
    pickupMinute: 875,
    airportMinute: 900,
    leaveMinute: 735,
    returnMinute: 800,
    requiredBufferMinutes: 15,
    bufferMinutes: 30,
  };
  option.afterCheckout = timing;
  expect(check().items[0].preview.option?.afterCheckout).toEqual(timing);
  expect(saved()?.preview.option?.afterCheckout).toEqual(timing);
  expect(() => check(false)).toThrow(TripsContractError);
  for (const patch of [
    { baggage: 'estimate' },
    { airportMinute: 901 },
    { pickupMinute: 876 },
    { dropEndMinute: 730 },
    { returnMinute: 799 },
    { leaveMinute: 734 },
    { bufferMinutes: 14 },
  ]) {
    option.afterCheckout = { ...timing, ...patch };
    expect(() => check()).toThrow(TripsContractError);
    expect(saved).toThrow(TripsContractError);
  }
  option.afterCheckout = { ...timing, baggage: 'carry', dropEndMinute: null, pickupMinute: null };
  expect(saved()?.preview.option?.afterCheckout?.baggage).toBe('carry');
  option.departureTransferMinutes = 170;
  expect(saved).toThrow(TripsContractError);
});
it('accepts timing advice only for the matching bounded flexible request and rejects contradictory choices', () => {
  const flex = { blockId: '80000000-0000-4000-8000-000000000003', maxDelayMinutes: 30, bufferMinutes: 15 };
  const meeting = {
    leaveMinute: 930,
    returnMinute: 1014,
    minimumDelay: 54,
    quarterDelay: 60,
    bufferedDelay: 69,
    suggestedDelay: 75,
    selectedDelay: null,
    stops: [
      {
        id: 'p0',
        title: 'Площадь',
        start: '15:50',
        end: '16:34',
        dwellMinutes: 44,
        incomingEdgeId: null,
        walkFromPreviousMinutes: 0,
        accessHoursKnown: false,
      },
    ],
  };
  const body = { outcome: 'noMatch', reasons: ['calendarConflict'], items: [], meeting };
  const check = (patch: object) =>
    decodeTripComparison(
      JSON.stringify({ ...body, meeting: { ...meeting, ...patch } }),
      brief,
      discovery,
      undefined,
      flex,
    );
  expect(check({}).meeting).toEqual(meeting);
  const single = {
    releasedPin: 'p1',
    delayMinutes: 30,
    bufferMinutes: 5,
    leaveMinute: 930,
    returnMinute: 985,
    shorter: null,
    stops: [{ ...meeting.stops[0], end: '16:05', dwellMinutes: 15 }],
  };
  const explore = (alternatives: object[]) =>
    decodeTripComparison(
      JSON.stringify({ outcome: 'noMatch', reasons: ['calendarConflict'], items: [], alternatives }),
      brief,
      discovery,
      undefined,
      { ...flex, exploreMinutes: 30 },
    );
  expect(explore([single]).alternatives).toEqual([single]);
  expect(explore([single]).meeting).toBeUndefined();
  expect(() => explore([{ ...single, bufferMinutes: 500 }])).toThrow(TripsContractError);
  const shorter = {
    startMinute: 855,
    durationMinutes: 30,
    earliestStart: 840,
    latestStart: 861,
    originalStartBuffer: 6,
  };
  const pair = {
    ...single,
    bufferMinutes: 21,
    leaveMinute: 885,
    returnMinute: 969,
    releasedPin: null,
    shorter,
    stops: [{ ...meeting.stops[0], start: '15:05', end: '15:49' }],
  };
  expect(explore([single, pair]).alternatives).toEqual([single, pair]);
  expect(() => explore([{ ...pair, shorter: { ...shorter, latestStart: 1000 } }])).toThrow(TripsContractError);
  expect(() => explore([single, single])).toThrow(TripsContractError);
  for (const patch of [
    { releasedPin: null },
    { delayMinutes: 31 },
    { releasedPin: 'p0' },
    { bufferMinutes: -1 },
    { returnMinute: 986 },
    { extra: 1 },
    {
      releasedPin: null,
      shorter: { startMinute: 855, durationMinutes: 30, earliestStart: 840, latestStart: 854, originalStartBuffer: 6 },
    },
  ])
    expect(() => explore([{ ...single, ...patch }])).toThrow(TripsContractError);
  expect(() =>
    decodeTripComparison(JSON.stringify(body), brief, discovery, undefined, { ...flex, maxDelayMinutes: 90 }),
  ).toThrow(TripsContractError);
  expect(() =>
    decodeTripComparison(JSON.stringify({ ...body, reasons: ['budgetExceeded'] }), brief, discovery, undefined, flex),
  ).toThrow(TripsContractError);
  expect(() => decode(body)).toThrow(TripsContractError);
  for (const patch of [
    { unknown: 0 },
    { returnMinute: 929 },
    { leaveMinute: 0 },
    { selectedDelay: 75 },
    { minimumDelay: 54.1 },
    { stops: [] },
    { stops: [...meeting.stops, ...meeting.stops] },
    { stops: [{ ...meeting.stops[0], start: '15:49' }] },
    { returnMinute: 1015 },
    { quarterDelay: null },
    { bufferedDelay: 60, suggestedDelay: 55 },
    { bufferedDelay: 50 },
    { suggestedDelay: 61 },
    { quarterDelay: 1440 },
  ])
    expect(() => check(patch)).toThrow(TripsContractError);
  const item = sample().items[0];
  item.preview.option.selectionReason = 'singleDisplayedMatch';
  const success = { outcome: 'options', reasons: [], items: [item] };
  for (const extra of [{}, { meeting }, { meeting: { ...meeting, selectedDelay: 75 } }])
    expect(() =>
      decodeTripComparison(JSON.stringify({ ...success, ...extra }), brief, discovery, undefined, flex),
    ).toThrow(TripsContractError);
});
it('binds captured December discovery to its own profile, dates and catalogue', () => {
  const december = {
    profileId: 'compare-spb-december-2026',
    catalogueVersion: 'D',
    asOfUtc: '2026-12-02T15:38:37.137Z',
    startDate: '2026-12-15',
    endDate: '2026-12-17',
    dataMode: 'captured',
  };
  expect(decodeComparisonAvailability(december)).toEqual(december);
  expect(() => decodeComparisonAvailability({ ...december, catalogueVersion: 'C' })).toThrow(TripsContractError);
  expect(() => decodeComparisonAvailability({ ...december, startDate: '2026-12-16' })).toThrow(TripsContractError);
  expect(() => decodeComparisonAvailability({ ...december, dataMode: 'fictional' })).toThrow(TripsContractError);
});
it('keeps the selection and historical option tied to the correct comparison item', () => {
  const body = sample();
  const response = decode(body);
  expect(response.items.map((i) => i.selection?.tripId)).toEqual(body.items.map((i) => i.selection.tripId));
  const saved = { ...historical, preview: body.items[1].preview };
  const invalidHistory = structuredClone(saved);
  invalidHistory.preview.option.selectionReason = 'onlyCompatibleOption';
  expect(() => decodeSavedTripOption({ savedOption: invalidHistory })).toThrow(TripsContractError);
  expect(decodeSavedTripOption({ savedOption: saved })?.preview.option?.hotel.id).toBe('H2');
  expect(() => decodeTripOptionPreview(saved.preview, brief, { ...discovery, profileId: 'spb-option' })).toThrow(
    TripsContractError,
  );
  expect(() =>
    decodeSavedTripOption({ savedOption: { ...saved, preview: { ...saved.preview, catalogueVersion: 'A' } } }),
  ).toThrow(TripsContractError);
});
it('accepts a hotel event only when requested or read from saved history', () => {
  const item = sample().items[0];
  const event = { date: '2026-10-29', start: '06:00', end: '06:30', kind: 'call' } as const;
  const preview = item.preview;
  preview.option.selectionReason = 'singleDisplayedMatch';
  preview.option.hotelEvent = event;
  const body = { outcome: 'options', reasons: [], items: [item] };
  const raw = JSON.stringify(body);
  expect(() => decode(body)).toThrow(TripsContractError);
  expect(() => decodeTripComparison(raw, brief, discovery, { ...event, kind: 'meeting' })).toThrow(TripsContractError);
  expect(decodeTripComparison(raw, brief, discovery, event).items[0].preview.option?.hotelEvent).toEqual(event);
  const read = () => decodeSavedTripOption({ savedOption: { ...historical, preview } });
  expect(read()?.preview.option?.hotelEvent).toEqual(event);
  preview.option.hotelEvent = { ...event, start: '07:10', end: '07:45' };
  expect(read).toThrow(TripsContractError);
  expect(() => decodeTripComparison(JSON.stringify(body), brief, discovery, preview.option.hotelEvent)).toThrow(
    TripsContractError,
  );
  Object.assign(preview.option.days[1], { windowStart: null, windowEnd: null, emptyReason: 'noWalkingWindow' });
  expect(read()?.preview.option?.hotelEvent).toEqual(preview.option.hotelEvent);
});

it('rejects saved hotel entries that collide with either journey or reuse a block', () => {
  const preview = sample().items[0].preview;
  preview.option.selectionReason = 'singleDisplayedMatch';
  const block = {
    blockId: 'ab000000-0000-4000-8000-000000000022',
    date: brief.startDate,
    start: '15:20',
    end: '16:00',
    walkAfter: false,
  };
  const read = (...hotelBlocks: (typeof block)[]) =>
    decodeSavedTripOption({
      savedOption: { ...historical, preview, decisions: { pinned: [], excluded: [], walkDates: [], hotelBlocks } },
    });
  expect(read(block)?.decisions?.hotelBlocks).toEqual([block]);
  expect(() => read({ ...block, start: '15:19' })).toThrow(TripsContractError);
  expect(() => read({ ...block, walkAfter: true })).toThrow(TripsContractError);
  expect(() => read(block, { ...block, start: '16:00', end: '17:00' })).toThrow(TripsContractError);
  const early = { ...block, date: brief.endDate, start: '06:00', end: '06:40' };
  expect(read(early)?.decisions?.hotelBlocks).toEqual([early]);
  expect(() => read({ ...early, end: '06:41' })).toThrow(TripsContractError);
});

it('accepts one distinct option without saving and explicit empty outcomes', () => {
  const first = sample().items[0].preview;
  first.option.selectionReason = 'singleDisplayedMatch';
  expect(
    decode({ outcome: 'options', reasons: [], items: [{ preview: first, selection: null }] }).items[0].selection,
  ).toBeNull();
  for (const [outcome, reason] of [
    ['noMatch', 'budgetExceeded'],
    ['unsupported', 'groupUnsupported'],
  ]) {
    expect(decode({ outcome, reasons: [reason], items: [] }).reasons).toEqual([reason]);
  }
});
it.each([
  'duplicate ID',
  'same token',
  'wrong catalogue',
  'wrong time',
  'different tick',
  'invisible duplicate',
  'wrong package',
  'wrong reason',
  'empty',
  'three',
  'large preview',
  'large response',
  'different policy',
  'same pair',
  'reasons on success',
  'missing reasons',
])('rejects %s', (invalid) => {
  const body = sample(),
    [a, b] = body.items;
  switch (invalid) {
    case 'duplicate ID':
      b.selection.tripId = a.selection.tripId;
      break;
    case 'same token':
      b.selection.selectionToken = a.selection.selectionToken;
      break;
    case 'wrong catalogue':
      b.preview.catalogueVersion = 'A';
      break;
    case 'wrong time':
      b.preview.asOfUtc = '2026-10-28T12:00:00Z';
      break;
    case 'different tick':
      b.preview.asOfUtc = '2026-10-27T12:00:00.0000001Z';
      break;
    case 'invisible duplicate':
      b.preview.option.hotel.name = a.preview.option.hotel.name;
      b.preview.option.hotel.checkInAt = a.preview.option.hotel.checkInAt.replace('+03:00', '.000+03:00');
      b.preview.option.flight.inbound.departsAt = a.preview.option.flight.inbound.departsAt.replace(
        '+03:00',
        '.000+03:00',
      );
      b.preview.option.price.components.reverse();
      break;
    case 'wrong package':
      b.preview.datasetHash = 'f'.repeat(64);
      break;
    case 'wrong reason':
      b.preview.option.selectionReason = 'moreStops';
      break;
    case 'empty':
      body.items = [];
      break;
    case 'three':
      body.items.push(b);
      break;
    case 'large preview':
      b.preview.attribution = 'ж'.repeat(17000);
      break;
    case 'large response':
      a.selection.selectionToken = 'a'.repeat(65000);
      b.selection.selectionToken = 'b'.repeat(65000);
      break;
    case 'different policy':
      b.preview.policyVersion = 'other';
      break;
    case 'same pair':
      b.preview.option.hotel.id = a.preview.option.hotel.id;
      break;
    case 'reasons on success':
      return expect(() => decode({ ...body, reasons: ['budgetExceeded'] })).toThrow(TripsContractError);
    case 'missing reasons':
      body.outcome = 'noMatch';
      body.items = [];
      break;
  }
  expect(() => decode(body)).toThrow(TripsContractError);
});
