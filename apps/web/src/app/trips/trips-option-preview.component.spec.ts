import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import {
  decodeOptionEnvelope,
  decodeSavedTripOption,
  type TripBrief,
  TripsApiService,
  TripsFlightLinksApiService,
  TripsHotelLinkApiService,
  TripsRulesApiService,
  tripItineraryReleases,
  tripRulesSlots,
} from '@travel/api-client';
import { tripsExample } from '@travel/api-client/testing/trips';
import { BehaviorSubject, of } from 'rxjs';
import { hotelRateExample } from '../../../test-fixtures/trip-hotel-rate-example';
import type { TravelAuthStatus } from '../auth/keycloak-session';
import { TRIP_RATE_EXAMPLE } from './trip-hotel-rates';
import { TripHotelWalkComponent } from './trip-hotel-walk.component';
import { alternativeRequest, describeMeeting, eveningWalk, meetingIntent, meetingReview } from './trip-meeting';
import { TripMeetingComponent } from './trip-meeting.component';
import { TripOptionCardComponent } from './trip-option-card.component';
import { calendarConflict, laterWalk } from './trip-walk-calendar';
import { TripWalkComparisonComponent } from './trip-walk-comparison.component';
import { TripsAuthService } from './trips-auth.service';
import { TripsAvailabilityService } from './trips-availability.service';
import { TripsOptionSaveState } from './trips-option-save-state.service';
import { TripsPageComponent } from './trips-page.component';
import { TripsSavedRebuildComponent } from './trips-saved-rebuild.component';
import { TripsStateService } from './trips-state.service';

const url = '/api/trips/option-preview';
const discovery = {
  profileId: 'spb-option',
  dataMode: 'fictional',
  asOfUtc: '2026-10-27T12:00:00Z',
  startDate: '2026-10-28',
  endDate: '2026-10-30',
} as const;
const brief: TripBrief = {
  originId: 'moscow',
  destinationId: 'saint-petersburg',
  startDate: discovery.startDate,
  endDate: discovery.endDate,
  adults: 2,
  interests: ['architecture'],
  pace: 'relaxed',
  totalBudget: null,
  currency: 'RUB',
};
const release = tripItineraryReleases['saint-petersburg'];
const common = {
  asOfUtc: '2026-10-27T12:00:00+00:00',
  catalogueVersion: 'A',
  policyVersion: 'v1',
  datasetId: release.datasetId,
  datasetVersion: release.version,
  datasetHash: release.hash,
  dataUrl: release.offer,
  attribution: '© OpenStreetMap contributors',
};
const stop = {
  id: 'spb-general-staff',
  title: 'Генеральный штаб',
  start: '14:20',
  end: '14:50',
  dwellMinutes: 30,
  incomingEdgeId: null as string | null,
  walkFromPreviousMinutes: 0,
  accessHoursKnown: false,
};
const option = {
  flight: {
    id: 'RT1',
    adults: 2,
    outbound: {
      fromAirport: 'SVO',
      toAirport: 'LED',
      departsAt: '2026-10-28T07:30:00+03:00',
      arrivesAt: '2026-10-28T09:00:00+03:00',
    },
    inbound: {
      fromAirport: 'LED',
      toAirport: 'SVO',
      departsAt: '2026-10-30T11:00:00+03:00',
      arrivesAt: '2026-10-30T12:30:00+03:00',
    },
  },
  hotel: {
    id: 'H1',
    name: 'Невский двор',
    adults: 2,
    nights: 2,
    checkInAt: '2026-10-28T14:00:00+03:00',
    checkOutAt: '2026-10-30T08:00:00+03:00',
  },
  days: [
    {
      date: brief.startDate,
      windowStart: '14:20',
      windowEnd: '17:40',
      programmeMinutes: 30,
      stops: [stop],
      emptyReason: null,
    },
    {
      date: '2026-10-29',
      windowStart: '10:20',
      windowEnd: '17:40',
      programmeMinutes: 0,
      stops: [],
      emptyReason: 'noEligibleStops',
    },
    {
      date: brief.endDate,
      windowStart: null,
      windowEnd: null,
      programmeMinutes: 0,
      stops: [],
      emptyReason: 'noWalkingWindow',
    },
  ],
  price: {
    currency: 'RUB',
    knownSubtotal: '30000.00',
    flightAndStayComplete: false,
    budgetStatus: 'notSpecified',
    components: [
      { kind: 'travelerMandatory', component: 'flightBase', amount: '18000.00', currency: 'RUB' },
      { kind: 'travelerMandatory', component: 'hotelBase', amount: '12000.00', currency: 'RUB' },
      { kind: 'unknownMandatory', component: 'localFee', amount: null, currency: null },
    ],
    unpricedExpenses: ['meals', 'transfers'],
  },
  coveredInterests: ['architecture'],
  unmetInterests: [],
  selectionReason: 'lowerComparablePrice',
  arrivalTransferMinutes: 90,
  departureTransferMinutes: 180,
  hotelToWalkMinutes: 20,
  walkToHotelMinutes: 20,
};
const success = { ...common, outcome: 'option', reasons: [], option };
const selection = {
  tripId: tripsExample.tripId,
  selectionToken: 'demo+/bounded==',
  expiresAtUtc: '2099-01-01T12:15:00Z',
};
const history = { savedOption: { version: 1, brief, preview: success, savedAtUtc: '2026-11-27T09:15:00Z' } };
const createUrl = '/api/trips/saved-options';
const historyUrl = `/api/trips/${selection.tripId}/saved-option`;

async function setup() {
  const auth = {
    status: signal<TravelAuthStatus>({ kind: 'authenticated', userId: 'owner-a' }),
    identityEpoch: signal(0),
    hotelReadAccess: signal({ allowed: false }),
    accessToken: vi.fn().mockResolvedValue('access'),
    hasOidcCallback: () => false,
    deny: vi.fn(() => {
      auth.identityEpoch.update((n) => n + 1);
      auth.status.set({ kind: 'anonymous' });
    }),
    logout: vi.fn(async () => {
      auth.identityEpoch.update((n) => n + 1);
      auth.status.set({ kind: 'anonymous' });
    }),
  };
  const api = {
    list: vi.fn(() => of({ items: [], nextCursor: null })),
    detail: vi.fn(() => of(tripsExample)),
    create: vi.fn(),
    replace: vi.fn(),
  };
  const params = new BehaviorSubject(convertToParamMap({}));
  TestBed.configureTestingModule({
    imports: [TripsPageComponent],
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: ActivatedRoute, useValue: { paramMap: params, snapshot: { paramMap: params.value } } },
      { provide: TripsAuthService, useValue: auth },
      { provide: TripsApiService, useValue: api },
      { provide: TripsFlightLinksApiService, useValue: { availability: () => of(false) } },
      { provide: TripsHotelLinkApiService, useValue: { availability: () => of({ enabled: false, canAttach: false }) } },
      {
        provide: TripsAvailabilityService,
        useValue: {
          status: signal('ready'),
          enabled: () => true,
          catalogue: signal({
            catalogueVersion: '1',
            items: [
              tripsExample.destination,
              { ...tripsExample.destination, destinationId: 'moscow', displayName: 'Москва' },
            ],
          }),
          initialize: vi.fn().mockResolvedValue(undefined),
          clearPrivate: vi.fn(),
        },
      },
    ],
  });
  const fixture = TestBed.createComponent(TripsPageComponent),
    page = fixture.componentInstance,
    http = TestBed.inject(HttpTestingController),
    root = fixture.nativeElement as HTMLElement;
  async function render() {
    for (let n = 0; n < 3; n++) {
      fixture.detectChanges();
      for (let i = 0; i < 12; i++) await Promise.resolve();
    }
    fixture.detectChanges();
  }
  await render();
  const availability = http.expectOne(url + '/availability');
  expect(availability.request.method).toBe('GET');
  expect(availability.request.headers.get('Authorization')).toBe('Bearer access');
  const action = () => root.querySelector<HTMLButtonElement>('#trip-option-preview');
  const result = () => root.querySelector<HTMLElement>('#trip-option-result');
  async function enable(
    rules = false,
    compare = false,
    comparisonDates: Partial<Record<'startDate' | 'endDate' | 'asOfUtc', string>> = {},
  ) {
    availability.flush(JSON.stringify(discovery));
    await render();
    const local = http.expectOne('/api/trips/rule-based-brief/availability');
    const comparisons = http.expectOne('/api/trips/option-comparison/availability');
    if (compare)
      comparisons.flush(
        JSON.stringify({ ...discovery, ...comparisonDates, profileId: 'compare-spb-options', catalogueVersion: 'C' }),
      );
    else comparisons.flush('', { status: 404, statusText: 'Not Found' });
    if (rules) local.flush(JSON.stringify({ mode: 'rules', rulesVersion: 1, profileId: 'spb-option' }));
    else local.flush('', { status: 404, statusText: 'Not Found' });
    await render();
  }
  async function fill() {
    page.patchBrief('originId', brief.originId);
    page.patchBrief('adults', brief.adults);
    page.patchBrief('pace', brief.pace);
    page.toggleInterest('architecture', true);
    for (const [id, value] of [
      ['trip-start', brief.startDate],
      ['trip-end', brief.endDate],
    ]) {
      const field = root.querySelector<HTMLInputElement>('#' + id)!;
      field.value = value;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    await render();
  }
  const send = async () => {
    action()!.click();
    await render();
    return http.expectOne(url);
  };
  return { auth, api, params, page, http, root, render, availability, enable, fill, action, result, send };
}
function comparisonExample() {
  const early = structuredClone(success);
  early.catalogueVersion = 'C';
  early.option.price.components = early.option.price.components.slice(0, 2);
  early.option.price.flightAndStayComplete = true;
  early.option.selectionReason = 'moreStops';
  const late = structuredClone(early);
  late.option.flight.id = 'RT2';
  late.option.flight.outbound.arrivesAt = '2026-10-28T20:00:00+03:00';
  late.option.hotel.checkInAt = '2026-10-28T21:30:00+03:00';
  late.option.days[1] = { ...structuredClone(late.option.days[0]), date: '2026-10-29' };
  late.option.days[0] = { ...structuredClone(late.option.days[2]), date: brief.startDate };
  late.option.selectionReason = 'alternativeMatch';
  late.option.price.components[0].amount = '12000.00';
  late.option.price.knownSubtotal = '24000.00';
  const evening = { ...selection, tripId: 'aa000000-0000-4000-8000-000000000002', selectionToken: 'evening-ticket' };
  return {
    outcome: 'options',
    reasons: [],
    items: [
      { preview: early, selection },
      { preview: late, selection: evening },
    ],
  };
}
const comparisonUrl = '/api/trips/option-comparison';
async function requestComparison(s: Scene) {
  button(s, 'trip-option-compare').click();
  await s.render();
  return s.http.expectOne(comparisonUrl);
}
describe('Rebuilding a saved journey', () => {
  const blockId = 'bbbbbbbb-0000-4000-8000-000000000001';
  const date = '2026-10-29';
  const previous = { kind: 'call', date, start: '13:30', end: '14:00' };
  const moved = { ...previous, start: '13:00', end: '13:45' };
  const prompt = 'Созвон перенесли на 13:00–13:45. Перестрой поездку, но сохрани Арку Главного штаба.';
  const manualId = 'cccccccc-0000-4000-8000-000000000002';
  async function scene(
    legacy = false,
    change?: 'other-flight' | 'party' | 'calendar' | 'weekend' | 'evening' | 'weekend-party',
    stored?: 'moved' | 'removed' | 'untimed' | 'same',
  ) {
    const comparison = comparisonExample();
    const card = structuredClone(comparison.items[1]);
    card.preview.option.selectionReason = 'singleDisplayedMatch';
    const place = card.preview.option.days[1].stops[0];
    place.title = 'Арка Главного штаба';
    Object.assign(card.preview.option, { hotelEvent: previous });
    let saved = decodeSavedTripOption({
      savedOption: {
        ...history.savedOption,
        preview: card.preview,
        ...(legacy
          ? {}
          : {
              eventBlockId: blockId,
              decisions: {
                pinned: [{ id: place.id, title: place.title }],
                excluded: [{ id: 'spb-green-bridge', title: 'Зелёный мост' }],
                walkDates: [date],
                ...(stored
                  ? { hotelBlocks: [{ blockId: manualId, date, start: '12:00', end: '13:00', walkAfter: true }] }
                  : {}),
              },
            }),
      },
    });
    if (change === 'other-flight') {
      if (!saved?.preview.option) throw new Error('Missing option');
      saved.preview.option.flight.id = 'RT1';
      saved.preview.option.flight.outbound.arrivesAt = comparison.items[0].preview.option.flight.outbound.arrivesAt;
      comparison.items = comparison.items.slice(1);
      comparison.items[0].preview.option.selectionReason = 'singleDisplayedMatch';
    }
    if (change === 'party') {
      for (const row of [...comparison.items, card]) {
        const o = row.preview.option;
        o.flight.adults = 1;
        o.hotel.adults = 1;
        o.price.components[0].amount = '6000.00';
        o.price.knownSubtotal = '18000.00';
      }
    }
    const plan = {
      ...tripsExample,
      brief: change === 'party' ? { ...brief, adults: 1 } : brief,
      revision: '3',
      days: option.days.map((day) => ({
        date: day.date,
        blocks:
          day.date === date
            ? [
                {
                  blockId,
                  title: 'Созвон в гостинице',
                  startTime: '13:35' as string | null,
                  endTime: '14:00' as string | null,
                  note: change === 'calendar' ? null : 'Заметка',
                  estimate: null,
                },
              ]
            : [],
      })),
    };
    if (change === 'weekend' || change === 'evening' || change === 'weekend-party') {
      const startDate = '2026-10-31',
        endDate = '2026-11-01';
      plan.brief = { ...brief, startDate, endDate };
      const entry = { title: 'Встреча', note: null, estimate: null };
      plan.days = [
        {
          date: startDate,
          blocks: [
            { ...entry, blockId, startTime: '14:30', endTime: '15:30' },
            { ...entry, blockId: manualId, startTime: '16:00', endTime: '18:00' },
          ],
        },
        { date: endDate, blocks: [] },
      ];
      const first = comparison.items[0];
      comparison.items = [first];
      const journey = first.preview.option;
      journey.selectionReason = 'singleDisplayedMatch';
      Object.assign(journey.flight.outbound, {
        departsAt: '2026-10-31T07:30:00+03:00',
        arrivesAt: '2026-10-31T09:00:00+03:00',
      });
      Object.assign(journey.flight.inbound, {
        departsAt: '2026-11-01T18:00:00+03:00',
        arrivesAt: '2026-11-01T19:30:00+03:00',
      });
      Object.assign(journey.hotel, {
        nights: 1,
        checkInAt: '2026-10-31T14:00:00+03:00',
        checkOutAt: '2026-11-01T12:00:00+03:00',
      });
      journey.days = [
        { ...journey.days[0], date: startDate },
        { ...journey.days[1], date: endDate, windowStart: '10:20', windowEnd: '11:40' },
      ];
      if (change === 'weekend-party') {
        journey.price.components[1].amount = '6000.00';
        journey.price.knownSubtotal = '24000.00';
      }
      const preview = structuredClone(first.preview);
      const evening = change === 'evening';
      if (evening) {
        preview.option.flight.id = journey.flight.id = 'RT5';
        preview.option.hotel.id = journey.hotel.id = 'H4';
        Object.assign(preview.option.days[0], {
          windowStart: '18:35',
          windowEnd: '19:19',
          programmeMinutes: 44,
          stops: [
            { ...stop, start: '18:35', end: '18:55', dwellMinutes: 20 },
            {
              ...stop,
              id: 'spb-pevchesky-bridge',
              title: 'Певческий мост',
              start: '19:04',
              end: '19:19',
              dwellMinutes: 15,
              walkFromPreviousMinutes: 9,
              incomingEdgeId: 'walk-spb-general-staff-spb-pevchesky-bridge',
            },
          ],
        });
        Object.assign(preview.option, {
          evening: { leaveMinute: 1095, returnMinute: 1179, requiredBufferMinutes: 15, bufferMinutes: 30 },
        });
      }
      saved = decodeSavedTripOption({
        savedOption: {
          ...history.savedOption,
          brief: plan.brief,
          preview,
          decisions: {
            pinned: [],
            excluded: [],
            walkDates: evening ? [startDate] : [],
            ...(evening
              ? {
                  hotelBlocks: [
                    { date: startDate, blockId, start: '14:30', end: '15:30', walkAfter: false },
                    { date: startDate, blockId: manualId, start: '16:00', end: '18:00', walkAfter: true },
                  ],
                }
              : {}),
          },
        },
      });
      if (change === 'weekend-party') {
        plan.brief = { ...plan.brief, adults: 1 };
        journey.flight.adults = journey.hotel.adults = 1;
        journey.price.components[0].amount = '9000.00';
        journey.price.knownSubtotal = '15000.00';
      }
    }
    if (change === 'calendar' && stored !== 'removed') {
      plan.days[1].blocks.push({
        blockId: manualId,
        title: 'Встреча в гостинице',
        note: 'Личное',
        estimate: null,
        startTime: stored === 'untimed' ? null : stored === 'same' ? '12:00' : '14:30',
        endTime: stored === 'untimed' ? null : stored === 'same' ? '13:00' : '15:30',
      });
    }
    const current = signal(true),
      dirty = signal(false);
    const editor = {
      baseline: signal(plan),
      dirty,
      pending: signal(null),
      mutationBlocked: signal(false),
      stayInput: signal(null),
      revisionWriting: signal(false),
      revisionUncertain: signal(false),
      captureBriefTicket: () => ({}),
      isBriefTicketCurrent: () => current(),
      auth: { accessToken: async () => 'test', identityEpoch: signal(7), deny: vi.fn() },
    };
    TestBed.configureTestingModule({
      imports: [TripsSavedRebuildComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: TripsStateService, useValue: editor }],
    });
    const fixture = TestBed.createComponent(TripsSavedRebuildComponent);
    fixture.componentRef.setInput('saved', saved);
    const root = fixture.nativeElement as HTMLElement;
    const http = TestBed.inject(HttpTestingController);
    async function render() {
      for (let i = 0; i < 5; i++) {
        fixture.detectChanges();
        await Promise.resolve();
      }
      fixture.detectChanges();
    }
    const click = async (selector: string) => {
      const el = root.querySelector<HTMLButtonElement>(selector);
      if (!el) throw new Error('Missing button ' + selector);
      el.click();
      await render();
    };
    await render();
    http.expectNone(comparisonUrl);
    await click('#trip-saved-rebuild');
    http
      .expectOne(comparisonUrl + '/availability')
      .flush(JSON.stringify({ ...discovery, profileId: 'compare-spb-options', catalogueVersion: 'C' }));
    await render();
    http.expectOne(comparisonUrl).flush(JSON.stringify(comparison));
    await render();
    const ask = async () => {
      const field = root.querySelector<HTMLInputElement>('#revision-request');
      if (!field) throw new Error('Missing saved request');
      field.value = prompt;
      field.dispatchEvent(new Event('input', { bubbles: true }));
      await render();
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      await render();
    };
    return { root, click, ask, render, http, current, dirty, plan, card, fixture, editor };
  }
  it.each(['copy', 'apply'])('restores decisions and writes just the explicitly confirmed action %s', async (mode) => {
    const { root, click, ask, render, http, plan, card, fixture, current } = await scene();
    expect(root.querySelector<HTMLInputElement>('#trip-event-start')?.value).toBe('13:35');
    expect(root.querySelectorAll('.marks [aria-pressed=true]')).toHaveLength(2);
    await ask();
    expect(root.querySelector<HTMLInputElement>('#trip-event-start')?.value).toBe('13:00');
    http.expectNone(comparisonUrl + '/rebuild');
    await click('#trip-walk-submit');
    const [early, late] = http.match(comparisonUrl + '/rebuild');
    expect(late.request.body.walk).toEqual({
      flightId: 'RT2',
      hotelId: 'H1',
      pinned: ['spb-general-staff'],
      excluded: ['spb-green-bridge'],
      walkDates: [date],
      hotelEvent: moved,
      source: { tripId: plan.tripId, revision: '3', eventBlockId: blockId },
    });
    early.flush(JSON.stringify({ outcome: 'noMatch', reasons: ['noWalks'], items: [] }));
    Object.assign(card.preview.option, { hotelEvent: moved });
    card.selection = { ...selection, tripId: 'aa000000-0000-4000-8000-000000000008', selectionToken: 'revised-ticket' };
    late.flush(JSON.stringify({ outcome: 'options', reasons: [], items: [card] }));
    await render();
    await click('#revision-' + mode);
    http.expectNone(createUrl);
    const result = vi.fn();
    fixture.componentInstance.completed.subscribe(result);
    await click('#revision-confirm');
    const write = http.expectOne(createUrl);
    expect(write.request.body).toEqual({ selectionToken: 'revised-ticket', revisionAction: mode });
    current.set(false);
    await render();
    write.error(new ProgressEvent('error'));
    await render();
    http.expectNone(createUrl);
    expect(root.querySelector('#revision-message')?.textContent).toContain('неизвестен');
    await click('#revision-confirm');
    const retry = http.expectOne(createUrl);
    expect(retry.request.body).toEqual(write.request.body);
    const id = mode === 'apply' ? plan.tripId : card.selection.tripId;
    retry.flush(JSON.stringify({ tripId: id }));
    await render();
    expect(result).toHaveBeenCalledWith({
      id,
      other: mode === 'apply' ? card.selection.tripId : plan.tripId,
      action: mode,
    });
  });
  it.each(['moved', 'removed', 'untimed'] as const)(
    'requires review of a %s hotel interval before sending a request',
    async (stored) => {
      const { root, click, http } = await scene(false, 'calendar', stored);
      expect(root.querySelector('[data-calendar-review]')?.textContent).toContain('12:00–13:00');
      expect(root.querySelector('[data-calendar-review]')?.textContent).toContain('после');
      expect(root.querySelector('[data-hotel-entry]:checked,#revision-after')).toBeNull();
      await click('#trip-walk-submit');
      http.expectNone(comparisonUrl + '/rebuild');
      await click('#revision-calendar-review');
      if (stored === 'moved') {
        await click('[data-hotel-entry]');
        expect(root.querySelector<HTMLInputElement>('#revision-calendar-review')?.checked).toBe(false);
        await click('#trip-walk-submit');
        http.expectNone(comparisonUrl + '/rebuild');
        await click('#revision-calendar-review');
      }
      await click('#trip-walk-submit');
      const requests = http.match(comparisonUrl + '/rebuild');
      expect(requests).toHaveLength(2);
      for (const request of requests) {
        const source = request.request.body.walk.source;
        expect(source.hotelBlockIds).toEqual(stored === 'moved' ? [manualId] : undefined);
        expect(source.walkAfterBlockId).toBeUndefined();
        request.flush(JSON.stringify({ outcome: 'noMatch', reasons: ['noWalks'], items: [] }));
      }
      http.expectNone(createUrl);
    },
  );
  it('restores a matching interval without an extra confirmation and focuses the saved editor on return', async () => {
    const { root, click, http, render } = await scene(false, 'calendar', 'same');
    expect(root.ownerDocument.activeElement?.id).toBe('revision-heading');
    expect(root.querySelector('#revision-calendar-review')).toBeNull();
    expect(root.querySelector<HTMLInputElement>('[data-hotel-entry]')?.checked).toBe(true);
    expect(root.querySelector<HTMLSelectElement>('#revision-after')?.value).toBe(manualId);
    await click('#trip-walk-submit');
    for (const request of http.match(comparisonUrl + '/rebuild')) {
      expect(request.request.body.walk.source.walkAfterBlockId).toBe(manualId);
      request.flush(JSON.stringify({ outcome: 'noMatch', reasons: ['noWalks'], items: [] }));
    }
    await render();
    expect(root.ownerDocument.activeElement?.id).toBe('walk-heading');
    await click('#trip-walk-edit');
    expect(root.ownerDocument.activeElement?.id).toBe('revision-heading');
    http.expectNone(createUrl);
  });
  it.each(['change', 'remove', 'keep'])('compares the call with the current saved calendar on %s', async (action) => {
    const { root, click, http, card, render } = await scene(false, 'calendar', 'same');
    if (action === 'change') {
      const input = root.querySelector<HTMLInputElement>('#trip-event-start');
      if (!input) throw new Error('Missing start');
      input.value = previous.start;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await render();
    }
    if (action === 'remove') await click('#trip-event-remove');
    await click('#trip-walk-submit');
    const [early, late] = http.match(comparisonUrl + '/rebuild');
    early.flush(JSON.stringify({ outcome: 'noMatch', reasons: ['noWalks'], items: [] }));
    Object.assign(card.preview.option, { hotelEvent: late.request.body.walk.hotelEvent });
    card.selection = {
      ...selection,
      tripId: 'aa000000-0000-4000-8000-000000000008',
      selectionToken: 'calendar-ticket',
    };
    late.flush(JSON.stringify({ outcome: 'options', reasons: [], items: [card] }));
    await render();
    const review = root.querySelector('[data-calendar-summary]')?.textContent;
    expect(review).toContain('13:35–14:00');
    if (action === 'keep') expect(review).toContain('без изменений');
    else {
      expect(review).not.toContain('без изменений');
      expect(review).toContain(action === 'remove' ? 'этой записи не будет' : '13:30–14:00');
    }
    expect(root.querySelector('#revision-apply')).not.toBeNull();
    http.expectNone(createUrl);
  });
  it('only sends marked IDs and refuses an overlapping calendar response before any write', async () => {
    const { root, click, render, http, card, plan } = await scene(false, 'calendar');
    const selector = '[data-hotel-entry]';
    expect(root.querySelector<HTMLInputElement>(selector)?.checked).toBe(false);
    await click(selector);
    const after = root.querySelector<HTMLSelectElement>('#revision-after');
    if (!after) throw new Error('Missing calendar choice');
    after.selectedIndex = 1;
    after.dispatchEvent(new Event('change'));
    await render();
    http.expectNone(comparisonUrl + '/rebuild');
    await click('#trip-walk-submit');
    const checks = http.match(comparisonUrl + '/rebuild');
    expect(checks).toHaveLength(2);
    const id = plan.days[1].blocks[1].blockId;
    for (const check of checks) {
      expect(check.request.body.walk.source).toEqual({
        tripId: plan.tripId,
        revision: '3',
        eventBlockId: blockId,
        hotelBlockIds: [id],
        walkAfterBlockId: id,
      });
      expect(JSON.stringify(check.request.body)).not.toContain('Личное');
    }
    checks[0].flush(JSON.stringify({ outcome: 'noMatch', reasons: ['noWalks'], items: [] }));
    Object.assign(card.preview.option, { hotelEvent: { ...previous, start: '13:35' } });
    card.selection = { ...selection, tripId: 'aa000000-0000-4000-8000-000000000008', selectionToken: 'invalid' };
    checks[1].flush(JSON.stringify({ outcome: 'options', reasons: [], items: [card] }));
    await render();
    expect(root.querySelector('#revision-message')?.textContent).toContain('Не удалось проверить');
    expect(root.querySelector('#revision-copy,#revision-apply')).toBeNull();
    http.expectNone(createUrl);
  });
  it('matches the complete later-walk request locally without replacing the call or guessing from notes', () => {
    const request =
      'В субботу с 14:30 до 15:30 у меня встреча в гостинице. Перенеси прогулку на попозже. Арку Главного штаба и Певческий мост оставь. Воскресный созвон не трогай.';
    const candidate = decodeSavedTripOption(history)?.preview.option;
    if (!candidate) throw new Error('Missing walking option');
    candidate.days[0].date = '2026-10-31';
    candidate.days[0].stops[0].title = 'Арка Главного штаба';
    candidate.days[0].stops.push({
      ...candidate.days[0].stops[0],
      id: 'spb-pevchesky-bridge',
      title: 'Певческий мост',
    });
    const draft = {
      target: 0,
      hotelEvent: { ...previous, kind: 'call' as const, date: '2026-11-01', start: '10:30', end: '11:30' },
      pinned: ['spb-general-staff'],
      excluded: ['spb-green-bridge'],
    };
    const meeting = {
      title: 'Личное',
      blockId: 'manual',
      date: '2026-10-31',
      start: '14:30',
      end: '15:30',
      walkAfter: false,
      selected: false,
    };
    candidate.days[0].stops.push({ ...candidate.days[0].stops[0], id: 'spb-green-bridge', title: 'Зелёный мост' });
    const match = laterWalk(request, draft, [candidate], [meeting]);
    expect(match?.entries).toEqual([{ ...meeting, walkAfter: true, selected: true }]);
    expect(match?.pinned).toEqual(['spb-general-staff', 'spb-pevchesky-bridge']);
    expect(draft.hotelEvent.start).toBe('10:30');
    const conflicting = request.replace('гостинице.', 'гостинице, оставь Зелёный мост.');
    expect(laterWalk(conflicting, draft, [candidate], [meeting])).toBeNull();
    const combined = laterWalk(conflicting, { ...draft, excluded: [] }, [candidate], [meeting]);
    expect(combined?.pinned).toContain('spb-green-bridge');
    for (const start of ['', '11:45']) {
      expect(
        laterWalk(request, { ...draft, hotelEvent: { ...draft.hotelEvent, start } }, [candidate], [meeting]),
      ).toBeNull();
    }
    expect(meeting.selected).toBe(false);
    expect(laterWalk(request, draft, [candidate], [meeting, { ...meeting, blockId: 'other' }])).toBeNull();
    expect(laterWalk(request, draft, [candidate], [])).toBeNull();
    expect(laterWalk(request + ' Убери созвон.', draft, [candidate], [meeting])).toBeNull();
    expect(laterWalk(request, { ...draft, excluded: ['spb-general-staff'] }, [candidate], [meeting])).toBeNull();
  });
  it('binds a complete compromise request to one later meeting and leaves a shortfall unselectable', () => {
    const prior = decodeSavedTripOption(history)?.preview.option;
    if (!prior) throw new Error('Missing option');
    prior.hotel.checkOutAt = '2026-11-01T12:00:00+03:00';
    prior.days[0].date = '2026-10-31';
    prior.days[1].date = '2026-11-01';
    const first = prior.days[0].stops[0];
    first.title = 'Арка Главного штаба';
    prior.days[0].stops.push({ ...first, id: 'bridge', title: 'Певческий мост' });
    const draft = { pinned: [first.id, 'bridge'], excluded: [], target: 0, phase: 'review' as const, places: [] };
    const before = {
      blockId: 'first',
      title: 'Первая',
      date: '2026-10-31',
      start: '14:30',
      end: '15:30',
      walkAfter: true,
      selected: true,
    };
    const later = { ...before, blockId: 'next', start: '16:00', end: '18:00', walkAfter: false };
    const entries = [before, later];
    const request =
      'Вторую встречу я могу немного передвинуть. На сколько нужно её перенести, чтобы мы успели погулять? Арку Главного штаба и Певческий мост хочу сохранить. Воскресенье не трогай.';
    expect(meetingIntent(request, entries, prior, draft, '')).toEqual({ blockId: 'next' });
    expect(meetingIntent(request, entries, prior, { ...draft, pinned: [] }, '')).toBeNull();
    expect(meetingIntent(request + ' Убери созвон.', entries, prior, draft, '')).toBeNull();
    expect(meetingIntent(request, [...entries, later], prior, draft, '')).toBeNull();
    expect(
      meetingIntent('Встречу могу перенести максимум на полчаса. Какие ещё есть варианты?', entries, prior, draft, ''),
    ).toEqual({ blockId: 'next', limit: 30 });
    const flex = { blockId: 'next', maxDelayMinutes: 30, bufferMinutes: 15 };
    const meeting = {
      leaveMinute: 930,
      returnMinute: 1014,
      minimumDelay: 54,
      quarterDelay: 60,
      bufferedDelay: 69,
      suggestedDelay: 75,
      selectedDelay: null,
      stops: [
        { ...prior.days[0].stops[1], start: '15:50', end: '16:10', dwellMinutes: 20 },
        {
          ...first,
          start: '16:14',
          end: '16:34',
          dwellMinutes: 20,
          incomingEdgeId: 'edge',
          walkFromPreviousMinutes: 4,
        },
      ],
    };
    const response = { outcome: 'noMatch' as const, reasons: ['calendarConflict' as const], items: [], meeting };
    const conflicting = { date: before.date, start: '18:10', end: '18:40', kind: 'call' as const };
    expect(() => meetingReview(flex, response, entries, prior, conflicting)).toThrow();
    prior.hotelEvent = conflicting;
    const result = meetingReview(flex, response, entries, prior, {
      ...conflicting,
      date: '2026-11-01',
      start: '11:00',
      end: '11:45',
    });
    expect(describeMeeting(result, prior)).toMatchObject({
      available: 60,
      total: 84,
      short: 24,
      extra: 39,
      minimum: '16:54',
      buffered: '17:09',
      places: 'Певческий мост → Арка Главного штаба',
      offers: [],
    });
    const one = {
      releasedPin: first.id,
      delayMinutes: 30,
      leaveMinute: 930,
      returnMinute: 985,
      bufferMinutes: 5,
      stops: [{ ...meeting.stops[0], end: '16:05', dwellMinutes: 15 }],
      shorter: null,
    };
    const both = {
      releasedPin: null,
      delayMinutes: 30,
      leaveMinute: 885,
      returnMinute: 969,
      bufferMinutes: 21,
      stops: [
        { ...meeting.stops[0], start: '15:05', end: '15:25' },
        { ...meeting.stops[1], start: '15:29', end: '15:49' },
      ],
      shorter: { earliestStart: 840, latestStart: 861, startMinute: 855, durationMinutes: 30, originalStartBuffer: 6 },
    };
    const review = meetingReview(
      { ...flex, exploreMinutes: 30 },
      { ...response, alternatives: [one, both] },
      entries,
      prior,
      undefined,
    );
    expect(alternativeRequest(review, one)).toEqual({
      ...flex,
      delayMinutes: 30,
      bufferMinutes: 5,
      releasedPin: first.id,
    });
    expect(alternativeRequest(review, both)).toEqual({
      ...flex,
      delayMinutes: 30,
      firstStartMinute: 855,
      firstDurationMinutes: 30,
    });
    expect(() => alternativeRequest(review, { ...one, bufferMinutes: 0 })).toThrow();
    for (const patch of [{ latestStart: 870 }, { originalStartBuffer: 15 }, { durationMinutes: 29 }]) {
      expect(() =>
        meetingReview(
          { ...flex, exploreMinutes: 30 },
          { ...response, alternatives: [{ ...both, shorter: { ...both.shorter, ...patch } }] },
          entries,
          prior,
          undefined,
        ),
      ).toThrow();
    }
    expect(() =>
      meetingReview(
        { ...flex, exploreMinutes: 30 },
        { ...response, alternatives: [{ ...one, bufferMinutes: 6 }] },
        entries,
        prior,
        undefined,
      ),
    ).toThrow();
    expect(() =>
      meetingReview(
        { ...flex, exploreMinutes: 30 },
        { ...response, alternatives: [both] },
        [...entries, { ...later, selected: false, blockId: 'third', start: '14:20', end: '14:25' }],
        prior,
        undefined,
      ),
    ).toThrow();
    const extra = { ...later, blockId: 'third', selected: false, start: '16:54', end: '17:06' };
    expect(() => meetingReview(flex, response, [...entries, extra], prior, undefined)).toThrow();
    const occupied = {
      ...response,
      meeting: { ...meeting, minimumDelay: 66, quarterDelay: 75, bufferedDelay: 81, suggestedDelay: 90 },
    };
    const checked = meetingReview(flex, occupied, [...entries, extra], prior, undefined);
    expect(checked.unmarked).toEqual([extra]);
    expect(result.unmarked).toEqual([]);
    expect(describeMeeting(checked, prior)).toMatchObject({ quarter: '17:15', quarterBuffer: 9, buffered: '17:21' });
    expect(() => meetingReview(flex, response, [...entries, { ...extra, start: '16:30' }], prior, undefined)).toThrow();
    for (const patch of [
      { suggestedDelay: 74 },
      { minimumDelay: 53 },
      { bufferedDelay: 68 },
      { minimumDelay: 55 },
      { quarterDelay: 75 },
      { bufferedDelay: 70 },
    ])
      expect(() =>
        meetingReview(flex, { ...response, meeting: { ...meeting, ...patch } }, entries, prior, undefined),
      ).toThrow();
  });
  it('estimates one evening walk from the current meetings without accepting or moving anything', () => {
    const prior = decodeSavedTripOption(history)?.preview.option;
    if (!prior) throw new Error('Missing saved programme');
    const date = '2026-10-31';
    const sunday = '2026-11-01';
    prior.flight.id = 'RT5';
    prior.hotel.id = 'H4';
    prior.hotel.checkInAt = date + 'T14:00:00+03:00';
    prior.hotel.checkOutAt = sunday + 'T12:00:00+03:00';
    prior.flight.inbound.departsAt = sunday + 'T18:00:00+03:00';
    prior.flight.inbound.arrivesAt = sunday + 'T19:30:00+03:00';
    const arch = { ...stop, title: 'Арка Главного штаба', end: '14:40', dwellMinutes: 20 };
    const bridge = {
      ...stop,
      id: 'spb-pevchesky-bridge',
      title: 'Певческий мост',
      start: '14:49',
      end: '15:04',
      dwellMinutes: 15,
      walkFromPreviousMinutes: 9,
      incomingEdgeId: 'walk-spb-general-staff-spb-pevchesky-bridge',
    };
    prior.days = [
      { ...prior.days[0], date, stops: [arch, bridge], programmeMinutes: 44 },
      { ...prior.days[1], date: sunday, stops: [], programmeMinutes: 0 },
    ];
    const first = { blockId, date, title: 'Первая', start: '14:30', end: '15:30', selected: true, walkAfter: true };
    const second = { ...first, blockId: manualId, title: 'Вторая', start: '16:00', end: '18:00', walkAfter: false };
    const draft = {
      target: 0,
      places: [],
      phase: 'review' as const,
      pinned: [arch.id, bridge.id],
      excluded: ['spb-green-bridge'],
      hotelEvent: { kind: 'call' as const, date: sunday, start: '10:30', end: '11:30' },
    };
    const review = (end: string, extra?: Pick<typeof first, 'date' | 'start' | 'end'>) =>
      meetingReview(
        { blockId: manualId, maxDelayMinutes: 30, bufferMinutes: 15, exploreMinutes: 30 },
        { outcome: 'noMatch', reasons: ['calendarConflict'], items: [] },
        [first, { ...second, end }, ...(extra ? [{ ...second, ...extra, blockId: 'extra', selected: false }] : [])],
        prior,
        draft.hotelEvent,
      );
    const original = structuredClone({ prior, first, second, draft });
    const check = (end: string, extra?: Parameters<typeof review>[1]) =>
      eveningWalk(review(end, extra), prior, draft, false);
    expect(check('18:00')?.schedule).toEqual({
      leave: 1095,
      back: 1179,
      margin: 21,
      stops: [
        { name: arch.title, start: '18:35', end: '18:55' },
        { name: bridge.title, start: '19:04', end: '19:19' },
      ],
    });
    expect(check('18:21')?.schedule?.margin).toBe(0);
    expect(check('18:22')?.schedule?.margin).toBe(-1);
    expect(check('18:30')?.schedule).toMatchObject({ leave: 1125, back: 1209, margin: -9 });
    expect(check('18:00', { date, start: '19:39', end: '20:00' })?.schedule?.margin).toBe(21);
    for (const [day, start, end] of [
      [date, '18:05', '18:10'],
      [date, '19:38', '19:45'],
      [date, '15:40', '15:55'],
      [date, '14:45', '14:50'],
      [sunday, '11:00', '11:30'],
      [sunday, '15:00', '15:30'],
    ])
      expect(check('18:00', { date: day, start, end })?.issue).toBeTruthy();
    expect(eveningWalk(review('18:00'), prior, draft, true)?.issue).toContain('воскресенье');
    expect(eveningWalk(review('18:00'), prior, { ...draft, excluded: [arch.id] }, false)?.issue).toBeTruthy();
    expect({ prior, first, second, draft }).toEqual(original);

    TestBed.configureTestingModule({ imports: [TripMeetingComponent] });
    const fixture = TestBed.createComponent(TripMeetingComponent);
    const root = fixture.nativeElement as HTMLElement;
    const submit = vi.fn();
    fixture.componentInstance.check.subscribe(submit);
    for (const [key, value] of Object.entries({
      prior,
      draft,
      brief: { ...brief, startDate: date, endDate: sunday },
      review: review('18:30'),
      entries: [first, { ...second, end: '18:30' }],
    }))
      fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
    expect(root.querySelector('#evening-review')).toBeNull();
    fixture.componentInstance.text.set(
      'Хочу сохранить обе встречи, Арку Главного штаба и Певческий мост. Можно погулять после второй встречи и вернуться в гостиницу к 20:00? Воскресенье не трогай.',
    );
    fixture.componentInstance.parse();
    fixture.detectChanges();
    expect(root.querySelector('#evening-heading')?.textContent).toContain('не хватает 9 мин');
    expect(root.textContent).toContain('20:09');
    expect(root.textContent).toContain('не подтверждены');
    expect(root.querySelectorAll('button').length).toBe(2);
    root.querySelector<HTMLButtonElement>('#evening-back')?.click();
    fixture.detectChanges();
    expect(root.querySelector('#compare-walks')).not.toBeNull();
    fixture.componentRef.setInput('saturdayRequired', true);
    fixture.detectChanges();
    expect(root.querySelector('#compare-walks')).not.toBeNull();
    expect(root.querySelector('#checkout-start')).toBeNull();
    expect(submit).not.toHaveBeenCalled();
    fixture.componentRef.setInput('review', review('18:00'));
    fixture.componentRef.setInput('entries', [first, second]);
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('#evening-start')?.click();
    fixture.detectChanges();
    expect(root.textContent).toContain('19:39');
    expect(submit).not.toHaveBeenCalled();
    root.querySelector<HTMLButtonElement>('#evening-choose')?.click();
    expect(submit).toHaveBeenCalledExactlyOnceWith({
      secondBlockId: manualId,
      bufferMinutes: 15,
      replaceWalkAfter: true,
      baggage: 'room',
    });
  });
  it('rechecks the saved evening against the same meetings and lets the owner reconsider the first', async () => {
    const { root, click, render, http, fixture } = await scene(false, 'evening');
    const endpoint = comparisonUrl + '/rebuild';
    const after = root.querySelector<HTMLSelectElement>('#revision-after');
    if (!after) throw new Error('Missing calendar choice');
    expect(after.value).toBe(manualId);
    await click('#trip-walk-submit');
    const request = http.expectOne(endpoint);
    expect(request.request.body.walk.source).toMatchObject({
      revision: '3',
      walkAfterBlockId: blockId,
      evening: { secondBlockId: manualId, bufferMinutes: 15, baggage: 'room', replaceWalkAfter: true },
    });
    const preview = fixture.componentInstance.saved().preview;
    request.flush(
      JSON.stringify({
        outcome: 'options',
        reasons: [],
        items: [
          {
            preview,
            selection: {
              ...selection,
              tripId: 'aa000000-0000-4000-8000-000000000008',
              selectionToken: 'evening-recheck',
            },
          },
        ],
      }),
    );
    await render();
    expect(root.querySelector('[data-event-option="0"]')?.textContent).toContain('19:39');
    expect(root.querySelector('#revision-apply')).not.toBeNull();
    await click('#trip-walk-edit');
    const select = root.querySelector<HTMLSelectElement>('#revision-after');
    if (!select) throw new Error('Missing calendar choice');
    select.value = blockId;
    select.dispatchEvent(new Event('change'));
    await render();
    await click('#trip-walk-submit');
    const ordinary = http.expectOne(endpoint);
    expect(ordinary.request.body.walk.source.evening).toBeUndefined();
    ordinary.flush(JSON.stringify({ outcome: 'noMatch', reasons: ['noWalks'], items: [] }));
    await render();
    expect(root.querySelector('#meeting-check')).not.toBeNull();
    expect(root.querySelector('#revision-apply')).toBeNull();
    http.verify();
  });
  it('shows the current price without offering fixed-price changes after the party shrinks', async () => {
    const { root, click, render, http } = await scene(false, 'weekend-party');
    await click('[data-hotel-entry="14:30"]');
    await click('[data-hotel-entry="16:00"]');
    await click('#trip-walk-submit');
    http
      .expectOne(comparisonUrl + '/rebuild')
      .flush(JSON.stringify({ outcome: 'noMatch', reasons: ['noWalks'], items: [] }));
    await render();
    expect(root.querySelector('#meeting-check')).toBeNull();
    expect(root.textContent).toContain('Состав группы или валюта изменились');
    expect(root.querySelector('[data-event-option="0"]')?.textContent).toMatch(/15\s000/u);
    http.verify();
  });
  async function weekendConflict(keepSaturday = false) {
    const { root, click, render, http } = await scene(false, 'weekend');
    const endpoint = `${comparisonUrl}/rebuild`;
    const refuse = (reason: string) => JSON.stringify({ outcome: 'noMatch', reasons: [reason], items: [] });
    if (keepSaturday) await click('[data-keep-date="2026-10-31"]');
    await click('[data-hotel-entry="14:30"]');
    await click('[data-hotel-entry="16:00"]');
    const after = root.querySelector<HTMLSelectElement>('#revision-after');
    if (!after) throw new Error('Missing calendar choice');
    after.value = blockId;
    after.dispatchEvent(new Event('change'));
    await render();
    await click('#trip-walk-submit');
    http.expectOne(endpoint).flush(refuse('noWalks'));
    await render();
    const field = root.querySelector<HTMLSelectElement>('#meeting-block');
    if (!field) throw new Error('Missing meeting');
    field.value = manualId;
    field.dispatchEvent(new Event('change'));
    await render();
    await click('#meeting-check');
    http.expectOne(endpoint).flush(refuse('calendarConflict'));
    await render();
    http.expectNone(endpoint);
    return { root, click, render, http, endpoint, refuse };
  }
  it('still compares Saturday when a required day rules out requesting checkout', async () => {
    const { root, click, render, http, endpoint, refuse } = await weekendConflict(true);
    expect(root.querySelector('#checkout-start')).toBeNull();
    await click('#compare-walks');
    const morning = http.expectOne(endpoint);
    expect(morning.request.body.walk.source.beforeCheckIn.baggage).toBe('estimate');
    morning.flush(refuse('dropOffBusy'));
    await render();
    http.expectNone(endpoint);
    expect(root.querySelector('#compare-morning')?.textContent).toContain('сдачи багажа');
    expect(root.querySelector('#compare-evening')?.textContent).toContain('35 мин');
    expect(root.querySelector('#compare-checkout')?.textContent).toContain('субботу обязательна');
    expect(root.querySelector('#choose-checkout,#confirm-checkout')).toBeNull();
    await click('#compare-back');
    expect(root.querySelector('#evening-start')).not.toBeNull();
    http.verify();
  });
  it('checks one revision in order, never combines partial results and discards a stale comparison', async () => {
    const { root, click, render, http, endpoint, refuse } = await weekendConflict();
    await click('#evening-start');
    expect(root.querySelector('#evening-heading')?.textContent).toContain('запас 35 мин');
    expect(root.querySelector('#evening-choose')).toBeNull();
    expect(root.querySelector('#revision-apply,#revision-copy,#revision-confirm')).toBeNull();
    await click('#evening-back');
    http.expectNone(endpoint);
    await click('#compare-walks');
    const first = http.expectOne(endpoint);
    const { beforeCheckIn, ...source } = first.request.body.walk.source;
    expect(beforeCheckIn).toEqual({
      secondBlockId: manualId,
      baggage: 'estimate',
      bufferMinutes: 15,
      replaceWalkAfter: true,
    });
    first.flush(refuse('dropOffBusy'));
    await render();
    expect(root.querySelector('#walk-compare')).toBeNull();
    const second = http.expectOne(endpoint);
    expect(second.request.body.walk.source).toEqual({ ...source, afterCheckout: beforeCheckIn });
    second.flush(refuse('airportBuffer'));
    await render();
    expect(root.querySelector('#compare-morning')?.textContent).toContain('сдачи багажа');
    expect(root.querySelector('#compare-checkout')?.textContent).toContain('15 свободных минут');
    expect(root.querySelector('#compare-evening')?.textContent).toContain('35 мин');
    expect(root.querySelector('#choose-evening')).toBeNull();
    expect(root.querySelector('#choose-morning,#choose-checkout,#revision-copy,#revision-apply')).toBeNull();
    expect(root.querySelector('#walk-compare')?.textContent).not.toContain('Подтвердите бесплатное хранение');
    await click('#compare-carry');
    const interrupted = http.expectOne(endpoint);
    expect(interrupted.request.body.walk.source.beforeCheckIn.baggage).toBe('carry');
    interrupted.flush(refuse('noWalks'));
    await render();
    http.expectOne(endpoint).error(new ProgressEvent('error'));
    await render();
    expect(root.querySelector('#walk-compare #revision-message')?.textContent).toContain('предыдущий расчёт');
    expect(root.querySelector('#compare-storage')?.getAttribute('aria-pressed')).toBe('true');
    expect(root.querySelector('#compare-morning')?.textContent).toContain('сдачи багажа');
    expect(root.querySelector('#compare-checkout')?.textContent).toContain('15 свободных минут');
    expect(root.querySelector('#revision-apply,#revision-copy')).toBeNull();
    http.expectNone(endpoint);
    await click('#compare-carry');
    const next = http.expectOne(endpoint);
    expect(next.request.body.walk.source.beforeCheckIn.baggage).toBe('carry');
    next.flush(refuse('noWalks'));
    await render();
    http.expectOne(endpoint).flush('', { status: 412, statusText: 'Stale' });
    await render();
    expect(root.querySelector('#walk-compare,#trip-revision')).toBeNull();
    expect(root.querySelector('#revision-message')?.textContent).toContain('другой вкладке');
    http.expectNone(createUrl);
    http.verify();
  });
  it('compares the evening independently of baggage and keeps a late departure for reference entrances', () => {
    TestBed.configureTestingModule({ imports: [TripWalkComparisonComponent] });
    const fixture = TestBed.createComponent(TripWalkComparisonComponent);
    const root = fixture.nativeElement as HTMLElement;
    const selected = vi.fn();
    fixture.componentInstance.chooseDay.subscribe(selected);
    const stops = [
      { ...stop, dwellMinutes: 20 },
      {
        ...stop,
        id: 'spb-pevchesky-bridge',
        dwellMinutes: 15,
        walkFromPreviousMinutes: 9,
        incomingEdgeId: 'walk-spb-general-staff-spb-pevchesky-bridge',
      },
    ];
    const date = '2026-10-31';
    const prior = {
      ...option,
      flight: { ...option.flight, id: 'RT5' },
      hotel: { ...option.hotel, id: 'H4', name: 'Невский двор' },
      hotelToWalkMinutes: 20,
      walkToHotelMinutes: 20,
      days: [
        { ...option.days[0], date, programmeMinutes: 44, stops },
        { ...option.days[1], date: '2026-11-01', stops: [] },
      ],
    };
    const input = (leave: number, baggage = 'estimate') => {
      fixture.componentRef.setInput('comparison', {
        request: { baggage, secondBlockId: manualId, replaceWalkAfter: true, bufferMinutes: 15 },
        days: [{ issue: 'Занято утро' }, { issue: 'Обязательна суббота' }],
        evening: { schedule: { leave, back: leave + 84, margin: 1200 - leave - 84, stops: [] } },
      });
      fixture.detectChanges();
    };
    const click = (id: string) => {
      const el = root.querySelector<HTMLButtonElement>(id);
      if (!el) throw new Error(id);
      el.click();
      fixture.detectChanges();
    };
    fixture.componentRef.setInput('prior', prior);
    fixture.componentRef.setInput('entries', []);
    input(1095);
    expect(root.querySelector('#compare-evening')?.textContent).toContain('18:15–19:39');
    expect(root.querySelector('#compare-evening')?.textContent).toContain('без освещения');
    expect(root.querySelector('#choose-checkout,#confirm-evening')).toBeNull();
    click('#compare-locations');
    const cards = () => [...root.querySelectorAll('#walk-locations article')].map((c) => c.textContent);
    expect(cards()[0]).toContain('18:15–19:08');
    expect(cards()[1]).toContain('Не хватает 47 мин');
    expect(cards()[2]).toContain('Запас 21 мин');
    expect(cards()[2]).toContain('49 мин пешком');
    fixture.componentInstance.chooseEvening();
    expect(selected).not.toHaveBeenCalled();
    input(1125, 'carry');
    expect(cards()[0]).toContain('18:45–19:38');
    expect(cards()[0]).toContain('Запас 22 мин');
    expect(cards()[2]).toContain('Не хватает 9 мин');
    click('#locations-back');
    expect(root.querySelector('#choose-evening')).toBeNull();
    input(1117);
    expect(root.querySelector('#choose-evening')).toBeNull();
    input(1116);
    expect(root.querySelector('#choose-evening')).not.toBeNull();
    fixture.componentRef.setInput('entries', [{ date, start: '19:39', end: '19:45', title: 'Звонок' }]);
    input(1095, 'carry');
    expect(root.querySelector('#compare-evening')?.textContent).toContain('0 мин');
    click('#compare-locations');
    expect(cards()[0]).toContain('Запас 31 мин');
    expect(cards()[1]).toContain('Не хватает 68 мин');
    click('#locations-back');
    click('#choose-evening');
    expect(selected).toHaveBeenCalledExactlyOnceWith({
      baggage: 'room',
      secondBlockId: manualId,
      replaceWalkAfter: true,
      bufferMinutes: 15,
    });
  });
  function hotelCostScene(example?: () => ReturnType<typeof hotelRateExample>) {
    TestBed.configureTestingModule({
      imports: [TripWalkComparisonComponent],
      providers: example ? [{ provide: TRIP_RATE_EXAMPLE, useValue: example }] : [],
    });
    const fixture = TestBed.createComponent(TripWalkComparisonComponent);
    const root = fixture.nativeElement as HTMLElement;
    const selected = vi.fn();
    fixture.componentInstance.chooseDay.subscribe(selected);
    const date = '2026-10-31';
    const endDate = '2026-11-01';
    const stops = [
      { ...stop, dwellMinutes: 20 },
      {
        ...stop,
        id: 'spb-pevchesky-bridge',
        dwellMinutes: 15,
        walkFromPreviousMinutes: 9,
        incomingEdgeId: 'walk-spb-general-staff-spb-pevchesky-bridge',
      },
    ];
    const sat = { ...option.days[0], date, programmeMinutes: 44, stops };
    const sun = { ...sat, date: endDate };
    const prior = {
      ...option,
      flight: { ...option.flight, id: 'RT5' },
      hotel: { ...option.hotel, id: 'H4', nights: 1 },
      days: [sat, { ...sun, stops: [] }],
      price: {
        ...option.price,
        flightAndStayComplete: true,
        knownSubtotal: '24000.00',
        components: [option.price.components[0], { ...option.price.components[1], amount: '6000.00' }],
      },
    };
    const plan = {
      ...tripsExample,
      brief: { ...brief, startDate: date, endDate, totalBudget: '30000.00' },
      expenseEstimates: { meals: '3500.00', transfers: '1500.00' },
      days: [
        { date, blocks: [] },
        { date: endDate, blocks: [] },
      ],
      unknownEstimateCount: 0,
    };
    const set = (name: string, value: unknown) => fixture.componentRef.setInput(name, value);
    set('prior', prior);
    set('costPlan', plan);
    function render(leave = 1095, next?: string, baggage = 'estimate', blocked = false) {
      set('entries', [
        { date, start: '16:00', end: '18:00', blockId: manualId, title: 'Встреча' },
        ...(next ? [{ date, start: next, end: '20:15', blockId: 'third', title: 'Звонок' }] : []),
      ]);
      set('comparison', {
        request: { baggage, secondBlockId: manualId },
        days: [
          {
            option: {
              ...prior,
              morning: {
                leaveMinute: 645,
                returnMinute: 729,
                arrivalMinute: 630,
                pickupMinute: 830,
                dropEndMinute: 645,
              },
            },
          },
          blocked
            ? { issue: 'Обязательная суббота' }
            : {
                option: {
                  ...prior,
                  days: [{ ...sat, stops: [] }, sun],
                  afterCheckout: {
                    leaveMinute: 735,
                    returnMinute: 819,
                    pickupMinute: 875,
                    airportMinute: 900,
                    dropEndMinute: 735,
                  },
                },
              },
        ],
        evening: { schedule: { leave, back: leave + 84, margin: 1200 - leave - 84, stops: [] } },
      });
      fixture.detectChanges();
    }
    const get = (id: string) => {
      const el = root.querySelector<HTMLInputElement>(id);
      if (!el) throw new Error(id);
      return el;
    };
    const click = (id: string) => {
      get(id).click();
      fixture.detectChanges();
    };
    const fill = (id: string, value: string) => {
      const el = get(id);
      el.value = value;
      el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input'));
      fixture.detectChanges();
    };
    const summary = () => get('#hotel-cost').textContent?.replace(/\s+/gu, ' ');
    render();
    click('#compare-locations');
    return { get, click, fill, summary, render, root, plan, prior, selected, set, fixture };
  }
  function fixedMeetingScene(
    start = '15:00',
    end = '18:30',
    next?: string,
    example?: () => ReturnType<typeof hotelRateExample>,
  ) {
    const scene = hotelCostScene(example);
    const { set, fixture, click, fill } = scene;
    const prior = decodeSavedTripOption(history)?.preview.option;
    if (!prior) throw new Error('Missing saved programme');
    const date = '2026-10-31';
    Object.assign(prior, structuredClone(scene.prior));
    prior.hotel.checkInAt = date + 'T14:00:00+03:00';
    prior.hotel.checkOutAt = '2026-11-01T12:00:00+03:00';
    prior.flight.outbound.departsAt = date + 'T07:00:00+03:00';
    prior.flight.outbound.arrivesAt = date + 'T09:00:00+03:00';
    prior.flight.inbound.departsAt = '2026-11-01T18:00:00+03:00';
    prior.flight.inbound.arrivesAt = '2026-11-01T19:30:00+03:00';
    const first = { date, blockId, title: 'Первая', start, end: '15:30', selected: true, walkAfter: true };
    const second = { ...first, blockId: manualId, title: 'Вторая', start: '16:00', end, walkAfter: false };
    const calendar = [
      first,
      second,
      ...(next ? [{ ...second, blockId: 'third', start: next, end: '20:15', selected: false }] : []),
    ];
    const hotelEvent = { date: '2026-11-01', kind: 'call' as const, start: '10:30', end: '11:30' };
    const evening = eveningWalk(
      { entry: second, calendar, request: { bufferMinutes: 15 } },
      prior,
      {
        phase: 'review',
        target: 0,
        places: [],
        hotelEvent,
        pinned: prior.days[0].stops.map((s) => s.id),
        excluded: ['spb-green-bridge'],
      },
      false,
    );
    set('prior', prior);
    set('entries', calendar);
    set('calendarEvent', hotelEvent);
    const comparison = { ...fixture.componentInstance.comparison(), evening };
    set('comparison', comparison);
    fixture.detectChanges();
    click('[data-cost-for="moika"]');
    fill('#cost-amount', '3000');
    fill('#cost-meetings', 'fixed');
    return { ...scene, comparison };
  }
  it('keeps a late first arrival separate from an otherwise possible evening', () => {
    const { fill, summary, root } = fixedMeetingScene('14:30', '18:00');
    expect(root.querySelector('#show-hotel-rates')).toBeNull();
    fill('#ride-out', '20');
    fill('#ride-back', '20');
    expect(summary()).toContain('13:55');
    expect(summary()).toContain('не хватает 20 мин');
    expect(summary()).toContain('18:35–19:28');
    expect(summary()).toContain('Только если успеете на первую встречу');
    expect(root.querySelector('#rides-fit')).toBeNull();
  });
  function rateScene(start = '15:00', example: () => ReturnType<typeof hotelRateExample> = hotelRateExample) {
    const scene = fixedMeetingScene(start, '18:30', undefined, example);
    scene.fill('#ride-out', '20');
    scene.fill('#ride-back', '20');
    scene.fill('#cost-transfers', '2300');
    scene.click('#show-hotel-rates');
    return scene;
  }
  it('compares one rate at a time for the same stay and restores the manual comparison', () => {
    const { click, fill, summary, get, root, selected, plan } = rateScene();
    const original = structuredClone(plan);
    click('[data-trip-rate="А"]');
    expect(summary()).toContain('9 600');
    expect(summary()).toContain('33 400');
    expect(summary()).toContain('4 400');
    expect(summary()).toContain('3 400');
    expect(summary()).toContain('Завтрак для 1 из 2');
    expect(summary()).toContain('Невозвратный');
    expect(root.querySelector('#rides-fit,#cost-amount')).toBeNull();
    fill('#rate-check-in', '15:00');
    expect(summary()).toContain('не хватает 50 мин');
    expect(summary()).toContain('19:05–19:58');
    expect(root.querySelector('#rides-fit')).toBeNull();
    click('[data-trip-rate="Б"]');
    expect(get('#rate-check-in').value).toBe('');
    expect(root.querySelector('#rides-fit')).toBeNull();
    expect(summary()).toContain('33 300');
    expect(summary()).toContain('4 300');
    expect(summary()).toContain('3 300');
    expect(summary()).toContain('Завтрак для 2 из 2');
    expect(summary()).toContain('штраф 1 500');
    expect(summary()).toContain('6 200');
    fill('#rate-check-in', '14:00');
    expect(summary()).toContain('останется 10 мин');
    expect(get('#rides-fit').textContent).toContain('останется 2 мин');
    fill('#rate-check-in', '10:00');
    expect(root.querySelector('#rides-fit')).toBeNull();
    fill('#rate-check-in', '23:59');
    expect(summary()).toContain('Оформление не закончится');
    fill('#rate-check-in', '');
    expect(root.querySelector('#rides-fit')).toBeNull();
    click('[data-trip-rate="В"]');
    expect(summary()).toContain('цена для путешественника неизвестна');
    expect(summary()).not.toContain('Поездка на');
    expect(summary()).not.toContain('33 300');
    expect(summary()).not.toContain('7 800');
    click('#rate-manual');
    expect(get('#cost-amount').value).toBe('3000');
    expect(summary()).toContain('32 800');
    expect(selected).not.toHaveBeenCalled();
    expect(plan).toEqual(original);
  });
  it('rechecks conflicts at a new assumed check-in and keeps the existing blocked evening', () => {
    const { fixture, click, fill, summary, root, set } = rateScene();
    const entries = fixture.componentInstance.entries();
    set('entries', [
      ...entries,
      {
        ...entries[0],
        blockId: 'third',
        selected: false,
        walkAfter: false,
        start: '13:10',
        end: '13:20',
        title: 'Прочая запись',
      },
    ]);
    fixture.detectChanges();
    click('[data-trip-rate="Б"]');
    fill('#rate-check-in', '13:00');
    expect(summary()).toContain('13:10–13:20');
    expect(root.querySelector('#rides-fit')).toBeNull();
    fill('#rate-check-in', '14:00');
    expect(root.querySelector('#rides-fit')).not.toBeNull();
    set('comparison', { ...fixture.componentInstance.comparison(), evening: { issue: 'Время занято' } });
    fixture.detectChanges();
    expect(summary()).toContain('Время занято');
    expect(root.querySelector('#rides-fit')).toBeNull();
  });
  it('checks both rates against the original 14:30 meeting and uses the new address for the moved meetings', () => {
    const { click, fill, summary, root } = rateScene('14:30');
    click('[data-trip-rate="А"]');
    fill('#rate-check-in', '15:00');
    expect(summary()).toContain('не хватает 80 мин');
    click('[data-trip-rate="Б"]');
    fill('#rate-check-in', '14:00');
    expect(summary()).toContain('не хватает 20 мин');
    fill('#cost-meetings', 'move');
    expect(summary()).toContain('19:38');
    expect(root.querySelector('#rides-fit')).not.toBeNull();
    expect(summary()).not.toContain('после выезда уже не поместится');
    click('[data-cost-for="forum"]');
    expect(root.querySelector('#show-hotel-rates,#rate-check-in')).toBeNull();
  });
  it('retains the financial comparison without attributing another property to the entrance', () => {
    const { click, summary, root } = rateScene('15:00', () => {
      const sample = hotelRateExample();
      sample.entrance.propertyId = 'other';
      return sample;
    });
    click('[data-trip-rate="Б"]');
    expect(summary()).toContain('33 300');
    expect(summary()).toContain('Вход не подтверждён');
    expect(root.querySelector('#rides-fit,#rate-check-in')).toBeNull();
    expect(summary()).not.toContain('Пешком на');
  });
  it('drops the selected rate at expiry and when a new saved revision arrives', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
      const { click, fill, summary, fixture, root, plan, set } = rateScene('15:00', () => {
        const sample = hotelRateExample();
        sample.rates.expiresAt = new Date(Date.now() + 1000).toISOString();
        return sample;
      });
      click('[data-trip-rate="Б"]');
      fill('#rate-check-in', '14:00');
      expect(summary()).toContain('33 300');
      vi.advanceTimersByTime(1000);
      fixture.detectChanges();
      expect(summary()).toContain('истёк');
      expect(summary()).not.toContain('33 300');
      expect(root.querySelector('#rate-check-in,#rides-fit')).toBeNull();
      click('#show-hotel-rates');
      click('[data-trip-rate="Б"]');
      set('costPlan', { ...plan, revision: '4' });
      fixture.detectChanges();
      expect(root.querySelector('#hotel-cost')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
  it('uses the checked earlier appointment and never invents a departure for a blocked walk', () => {
    const { summary, fill } = fixedMeetingScene('15:00', '18:00', '19:50');
    fill('#ride-out', '20');
    fill('#ride-back', '50');
    expect(summary()).toContain('19:50');
    expect(summary()).toContain('не хватает 8 мин');
  });
  it('carries the original H4 conflict into the alternative hotel comparison', () => {
    const { summary, fill, root } = fixedMeetingScene('15:00', '18:30', '19:50');
    fill('#ride-out', '20');
    fill('#ride-back', '20');
    expect(summary()).toContain('19:50–20:15');
    expect(summary()).not.toContain('19:58');
    expect(root.querySelector('#rides-fit')).toBeNull();
  });
  it('requires fresh all-trip transport and scopes both rides to this entrance and revision', () => {
    const { get, click, fill, summary, set, fixture, comparison, root, plan, selected } = fixedMeetingScene();
    expect(get('#cost-transfers').value).toBe('');
    expect(summary()).not.toContain('Поездка на');
    expect(summary()).not.toContain('Можно доплатить');
    expect(summary()).toContain('минимум на 500');
    fill('#ride-out', '20');
    expect(root.querySelector('#rides-fit')).toBeNull();
    fill('#ride-back', '20');
    fill('#cost-transfers', '2 300');
    expect(summary()).toContain('32 800');
    expect(summary()).toContain('3 800');
    expect(summary()).toContain('2 800');
    expect(summary()).toContain('14:35');
    expect(summary()).toContain('19:05–19:58');
    expect(summary()).toContain('На два переезда уйдёт 40 мин');
    expect(summary()).toContain('18:32');
    expect(root.querySelector('#rides-fit')).not.toBeNull();
    fill('#ride-out', '-1');
    expect(summary()).not.toContain('На два переезда');
    expect(get('#ride-out').getAttribute('aria-invalid')).toBe('true');
    expect(root.querySelector('#rides-fit')).toBeNull();
    fill('#ride-out', '0');
    fill('#cost-transfers', '0');
    expect(summary()).toContain('30 500');
    click('#compare-carry');
    set('comparison', { ...comparison, request: { ...comparison.request, baggage: 'carry' } });
    fixture.detectChanges();
    expect(get('#ride-back').value).toBe('20');
    expect(get('#cost-transfers').value).toBe('0');
    fill('#cost-meetings', 'move');
    expect(get('#cost-transfers').value).toBe('');
    expect(root.querySelector('#ride-back')).toBeNull();
    expect(summary()).toContain('19:38');
    fill('#cost-meetings', 'fixed');
    expect(get('#ride-out').value).toBe('');
    fill('#ride-out', '20');
    click('[data-cost-for="forum"]');
    expect(get('#cost-meetings').value).toBe('unknown');
    fill('#cost-meetings', 'fixed');
    expect(get('#ride-out').value).toBe('');
    set('costPlan', { ...plan, revision: '3' });
    fixture.detectChanges();
    expect(root.querySelector('#hotel-cost')).toBeNull();
    expect(selected).not.toHaveBeenCalled();
  });
  it('does not imply a feasible evening when both hotels miss the only checked deadline', () => {
    const { click, fill, summary, set, fixture } = hotelCostScene();
    set('comparison', {
      request: { baggage: 'estimate', secondBlockId: manualId },
      days: [{ issue: 'Нет утра' }, { issue: 'Воскресенье недоступно' }],
      evening: { schedule: { leave: 1125, back: 1209, margin: -9, stops: [] } },
    });
    fixture.detectChanges();
    click('[data-cost-for="forum"]');
    fill('#cost-meetings', 'move');
    expect(summary()).toContain('Ни один из сравнимых периодов не подходит');
    expect(summary()).not.toContain('можно погулять утром');
  });
  it('handles calendar expenses, missing categories and unsupported prices without taking a selection', () => {
    const { click, fill, summary, plan, prior, root, selected, set, render } = hotelCostScene();
    set('costPlan', { ...plan, days: tripsExample.days, unknownEstimateCount: 3 });
    render();
    click('[data-cost-for="moika"]');
    fill('#cost-amount', '3000');
    expect(summary()).toContain('32 500');
    expect(summary()).toContain('без оценки в календаре — 3');
    click('#hotel-cost input[type="checkbox"]');
    expect(summary()).toContain('32 000');
    expect(summary()).toContain('минимум на 2 000');
    fill('#cost-transfers', '');
    expect(summary()).toContain('30 500');
    expect(summary()).not.toContain('Можно доплатить');
    fill('#cost-transfers', '0');
    expect(summary()).toContain('8 500');
    fill('#cost-transfers', '9000');
    expect(summary()).toContain('не хватает 500');
    set('prior', { ...prior, price: { ...prior.price, flightAndStayComplete: false } });
    render();
    click('[data-cost-for="moika"]');
    expect(summary()).toContain('Для сравнения нужны');
    expect(root.querySelector('#cost-amount')).toBeNull();
    expect(selected).not.toHaveBeenCalled();
  });
  it('ties the programme to one entrance and the actual meeting deadline', () => {
    const { click, fill, summary, render, root } = hotelCostScene();
    expect(root.querySelectorAll('[data-cost-for]')).toHaveLength(2);
    click('[data-cost-for="moika"]');
    expect(summary()).toContain('31 мин меньше');
    expect(summary()).not.toContain('18:52');
    fill('#cost-meetings', 'fixed');
    expect(summary()).toContain('между гостиницами');
    expect(summary()).not.toContain('18:52');
    fill('#cost-meetings', 'move');
    expect(summary()).toContain('18:52');
    expect(summary()).toContain('18:21');
    render(1095, '19:39');
    expect(summary()).toContain('18:31');
    expect(summary()).toContain('18:00');
    render(1125);
    expect(summary()).toContain('19:38');
    expect(summary()).toContain('останется 22 мин');
    expect(summary()).toContain('20:09');
    expect(summary()).toContain('10:45–12:09');
    click('[data-cost-for="forum"]');
    expect(summary()).toContain('68 мин больше');
    expect(summary()).not.toContain('17:13');
    fill('#cost-meetings', 'move');
    render();
    expect(summary()).toContain('17:13');
    expect(summary()).toContain('после выезда');
    render(1005, '18:09', 'estimate', true);
    expect(summary()).toContain('При прежнем начале встречи вечер не помещается');
    expect(summary()).not.toContain('15:22');
    expect(summary()).not.toContain('после выезда');
  });
  it('keeps cost edits outside the parent form, baggage, selection and other addresses', () => {
    const { click, get, fill, summary, render, plan, prior, root, selected, set } = hotelCostScene();
    const before = structuredClone({ plan, prior });
    click('[data-cost-for="moika"]');
    expect(summary()).toContain('7 000');
    fill('#cost-amount', '3 000');
    expect(summary()).toContain('32 000');
    fill('#cost-transfers', '500');
    expect(summary()).toContain('31 000');
    expect(summary()).toContain('8 000');
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    get('#cost-amount').dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    click('[data-cost-for="moika"]');
    click('#compare-carry');
    render(1095, undefined, 'carry');
    expect(get('#cost-amount').value).toBe('3 000');
    expect(get('#cost-transfers').value).toBe('500');
    set('busy', true);
    render();
    expect(root.querySelector('#cost-result')).toBeNull();
    set('busy', false);
    set('notice', 'Ошибка пересчёта');
    render();
    expect(root.querySelector('#cost-result')).toBeNull();
    set('notice', '');
    render();
    fill('#cost-amount', '-5');
    expect(get('#cost-amount').getAttribute('aria-invalid')).toBe('true');
    expect(summary()).not.toContain('31 000');
    fill('#cost-amount', '');
    expect(summary()).not.toContain('31 000');
    fill('#cost-mode', 'price');
    fill('#cost-amount', '9000');
    expect(summary()).toContain('31 000');
    fill('#cost-mode', 'less');
    expect(get('#cost-amount').value).toBe('');
    fill('#cost-amount', '2000');
    expect(summary()).toContain('26 000');
    click('[data-cost-for="forum"]');
    expect(get('#cost-amount').value).toBe('');
    expect(get('#cost-transfers').value).toBe('1500.00');
    click('#cost-close');
    expect(root.querySelector('#hotel-cost')).toBeNull();
    click('[data-cost-for="moika"]');
    fill('#cost-amount', '3000');
    click('#locations-back');
    click('#compare-locations');
    expect(root.querySelector('#hotel-cost')).toBeNull();
    click('[data-cost-for="moika"]');
    set('costPlan', { ...plan, revision: '3', expenseEstimates: { meals: '1000', transfers: '0' } });
    render();
    expect(root.querySelector('#hotel-cost')).toBeNull();
    click('[data-cost-for="moika"]');
    expect(summary()).toContain('25 000');
    expect(selected).not.toHaveBeenCalled();
    expect({ plan, prior }).toEqual(before);
  });
  it('compares only the prepared entrances and preserves the original choices on return', () => {
    TestBed.configureTestingModule({ imports: [TripWalkComparisonComponent] });
    const fixture = TestBed.createComponent(TripWalkComparisonComponent);
    const root = fixture.nativeElement as HTMLElement;
    const selected = vi.fn();
    const switched = vi.fn();
    fixture.componentInstance.chooseDay.subscribe(selected);
    fixture.componentInstance.switchMode.subscribe(switched);
    const stops = [
      { ...stop, dwellMinutes: 20 },
      { ...stop, id: 'spb-pevchesky-bridge', dwellMinutes: 15, walkFromPreviousMinutes: 9 },
    ];
    const sat = { ...option.days[0], date: '2026-10-31', programmeMinutes: 44, stops };
    const sun = { ...sat, date: '2026-11-01' };
    const prior = { ...option, days: [sat, { ...sun, stops: [] }] };
    const morning = { arrivalMinute: 630, leaveMinute: 645, returnMinute: 729, pickupMinute: 830, dropEndMinute: 645 };
    const departure = {
      airportMinute: 900,
      leaveMinute: 735,
      returnMinute: 819,
      pickupMinute: 875,
      dropEndMinute: 735,
    };
    const saturday = { option: { ...prior, morning } };
    const sunday = { option: { ...prior, days: [{ ...sat, stops: [] }, sun], afterCheckout: departure } };
    const input = (baggage: string, days: unknown[]) => {
      fixture.componentRef.setInput('comparison', { request: { baggage }, days });
      fixture.detectChanges();
    };
    const click = (id: string) => {
      const button = root.querySelector<HTMLButtonElement>(id);
      if (!button) throw new Error(id);
      button.click();
      fixture.detectChanges();
    };
    fixture.componentRef.setInput('entries', []);
    fixture.componentRef.setInput('prior', prior);
    input('estimate', [saturday, sunday]);
    click('#compare-locations');
    expect(root.querySelector('[data-cost-for]')).toBeNull();
    const cards = () => [...root.querySelectorAll('#walk-locations article')].map((card) => card.textContent);
    for (const text of ['Мойка 22', '53 мин', '18 мин пешком', '35 мин', '10:45–11:38', '12:15–13:08', 'Запас 87 мин'])
      expect(cards()[0]).toContain(text);
    for (const text of [
      'Невский Форум',
      '152 мин',
      '117 мин пешком',
      '10:45–13:17',
      '12:15–14:47',
      'Не хватает 12 мин',
    ])
      expect(cards()[1]).toContain(text);
    expect(root.querySelector('#choose-morning,#choose-checkout,#confirm-morning,#confirm-checkout')).toBeNull();
    click('#compare-carry');
    expect(switched).toHaveBeenCalledExactlyOnceWith('carry');
    input('carry', [
      { issue: 'Занято заселение' },
      {
        option: {
          ...sunday.option,
          afterCheckout: { ...departure, leaveMinute: 720, returnMinute: 804, pickupMinute: null, dropEndMinute: null },
        },
      },
    ]);
    expect(cards()[0]).toContain('Занято заселение');
    expect(cards()[1]).toContain('12:00–14:32');
    expect(cards()[1]).toContain('Запас 13 мин');
    fixture.componentRef.setInput('entries', [
      { date: sun.date, start: '14:32', end: '14:40', blockId: 'third', title: 'Обед' },
    ]);
    fixture.detectChanges();
    expect(cards()[1]).toContain('Без запаса');
    expect(cards()[1]).toContain('до записи в 14:32');
    click('#locations-back');
    expect(selected).not.toHaveBeenCalled();
    expect(root.querySelector('#choose-morning')).toBeNull();
    expect(root.querySelector('#compare-checkout')?.textContent).toContain('12:00–13:24');

    click('#compare-locations');
    click('#compare-storage');
    input('estimate', [{ issue: 'Получение до заселения занято' }, { issue: 'Получение после выезда занято' }]);
    expect(root.querySelector('#walk-compare-heading')?.textContent).toContain('Откуда удобнее гулять?');
    expect(root.textContent).toContain('Получение до заселения занято');
    expect(root.textContent).toContain('Получение после выезда занято');
    expect(root.querySelector('.timing,.choose,#compare-back')).toBeNull();
    click('#locations-back');
    expect(root.querySelector('#compare-back')).not.toBeNull();
    expect(selected).not.toHaveBeenCalled();
    input('estimate', [
      { option: { ...saturday.option, days: [{ ...sat, stops: [...stops].reverse() }, sun] } },
      sunday,
    ]);
    expect(root.querySelector('#compare-locations')).toBeNull();
  });
  it('compares the two deadlines, resets consent by day and never selects a blocked walk', () => {
    TestBed.configureTestingModule({ imports: [TripWalkComparisonComponent] });
    const fixture = TestBed.createComponent(TripWalkComparisonComponent);
    const root = fixture.nativeElement as HTMLElement;
    const selected = vi.fn();
    fixture.componentInstance.chooseDay.subscribe(selected);
    const request = { baggage: 'estimate', secondBlockId: manualId, bufferMinutes: 15, replaceWalkAfter: true };
    const morning = { arrivalMinute: 630, dropEndMinute: 645, leaveMinute: 645, returnMinute: 729, pickupMinute: 830 };
    const afterCheckout = {
      airportMinute: 900,
      dropEndMinute: 735,
      leaveMinute: 735,
      returnMinute: 819,
      pickupMinute: 875,
    };
    const prior = {
      ...option,
      days: [
        { ...option.days[0], date: '2026-10-31' },
        { ...option.days[1], date: '2026-11-01' },
      ],
    };
    const saturday = { option: { ...prior, morning } };
    const sunday = { option: { ...prior, afterCheckout } };
    fixture.componentRef.setInput('entries', []);
    fixture.componentRef.setInput('prior', prior);
    fixture.componentRef.setInput('comparison', { request, days: [saturday, sunday] });
    fixture.detectChanges();
    const pick = (key: string) => root.querySelector<HTMLButtonElement>(`#choose-${key}`);
    expect(root.querySelector('#compare-morning')?.textContent).toContain('101 мин');
    expect(root.querySelector('#compare-checkout')?.textContent).toContain('56 мин');
    expect(root.textContent).toContain('на 45 мин больше');
    expect(pick('checkout')?.disabled).toBe(true);
    root.querySelector<HTMLInputElement>('#confirm-checkout')?.click();
    fixture.detectChanges();
    expect(pick('morning')?.disabled).toBe(true);
    expect(selected).not.toHaveBeenCalled();
    pick('checkout')?.click();
    expect(selected).toHaveBeenCalledExactlyOnceWith({ ...request, baggage: 'hotel', afterCheckout: true });
    const switched = vi.fn();
    fixture.componentInstance.switchMode.subscribe(switched);
    root.querySelector<HTMLButtonElement>('#compare-carry')?.click();
    fixture.detectChanges();
    expect(switched).toHaveBeenCalledExactlyOnceWith('carry');
    expect(pick('checkout')?.disabled).toBe(true);
    expect(root.querySelector<HTMLInputElement>('#confirm-checkout')?.checked).toBe(false);
    fixture.componentRef.setInput('entries', [
      { blockId: 'third', date: '2026-10-31', start: '12:20', end: '13:10', title: 'Обед' },
    ]);
    fixture.detectChanges();
    expect(root.querySelector('#compare-morning')?.textContent).toContain('11 мин');
    expect(root.querySelector('.summary')?.textContent).toContain('В воскресенье');
    fixture.componentRef.setInput('entries', [
      { blockId: 'third', date: '2026-10-31', start: '12:20', end: '13:10', title: 'Обед' },
      { blockId: 'fourth', date: '2026-10-31', start: '12:09', end: '12:15', title: 'Документы' },
    ]);
    fixture.detectChanges();
    expect(root.querySelector('#compare-morning .gap')?.textContent).toContain('0 мин до записи в 12:09');
    fixture.componentRef.setInput('comparison', { request, days: [{ issue: 'Не хватает времени' }, sunday] });
    fixture.detectChanges();
    expect(pick('checkout')?.disabled).toBe(true);
    expect(pick('morning')).toBeNull();
    expect(root.querySelector('.summary')).toBeNull();
    expect(root.textContent).toContain('Не хватает времени');
    fixture.componentRef.setInput('comparison', {
      request: { ...request, baggage: 'carry' },
      days: [
        {
          option: {
            ...prior,
            morning: { ...morning, leaveMinute: 630, returnMinute: 714, pickupMinute: null, dropEndMinute: null },
          },
        },
        { issue: 'Заняты сборы' },
      ],
    });
    fixture.detectChanges();
    expect(root.querySelector('input')).toBeNull();
    expect(pick('checkout')).toBeNull();
    pick('morning')?.click();
    expect(selected).toHaveBeenLastCalledWith({ ...request, baggage: 'carry' });
  });

  it.each([
    ['hotel', 735, 819, 875, '21 мин'],
    ['carry', 720, 804, null, '36 мин'],
  ] as const)(
    'shows the next calendar entry in the chosen %s walk as in the comparison',
    (baggage, leaveMinute, returnMinute, pickupMinute, gap) => {
      TestBed.configureTestingModule({ imports: [TripHotelWalkComponent] });
      const fixture = TestBed.createComponent(TripHotelWalkComponent);
      const sunday = { ...option.days[1], date: '2026-11-01' };
      const trip = {
        ...option,
        days: [{ ...option.days[0], date: '2026-10-31' }, sunday],
        afterCheckout: {
          baggage,
          leaveMinute,
          returnMinute,
          pickupMinute,
          airportMinute: 900,
          dropEndMinute: pickupMinute === null ? null : 735,
          requiredBufferMinutes: 15,
          bufferMinutes: 30,
        },
      };
      fixture.componentRef.setInput('entries', [
        {
          blockId: 'first',
          date: trip.days[0].date,
          start: '14:30',
          end: '15:30',
          title: 'Первая встреча',
          selected: true,
        },
        {
          blockId: 'second',
          date: trip.days[0].date,
          start: '16:00',
          end: '18:00',
          title: 'Вторая встреча',
          selected: true,
        },
        { blockId: 'third', date: sunday.date, start: '14:00', end: '14:10', title: 'Документы' },
      ]);
      fixture.componentRef.setInput('review', {
        request: { baggage, afterCheckout: true },
        response: { items: [{ preview: { option: trip } }] },
      });
      fixture.detectChanges();
      const root = fixture.nativeElement as HTMLElement;
      expect(root.querySelector('[data-return-gap]')?.textContent).toContain(`${gap} до записи в 14:00`);
      expect(root.textContent).toContain('14:45–15:00');
    },
  );
  it('explains unavailable pickup without offering storage and requires a new calculation to carry bags', () => {
    TestBed.configureTestingModule({ imports: [TripHotelWalkComponent] });
    const fixture = TestBed.createComponent(TripHotelWalkComponent);
    const request = { baggage: 'estimate', bufferMinutes: 15, replaceWalkAfter: true, secondBlockId: 'second' };
    fixture.componentRef.setInput('entries', []);
    fixture.componentRef.setInput('review', {
      request,
      response: { outcome: 'noMatch', reasons: ['pickupBusy'], items: [] },
    });
    const choose = vi.fn();
    fixture.componentInstance.chooseBaggage.subscribe(choose);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.textContent).toContain('Получение багажа');
    expect(root.querySelector('#morning-hotel')).toBeNull();
    expect(choose).not.toHaveBeenCalled();
    root.querySelector<HTMLButtonElement>('#morning-carry')?.click();
    expect(choose).toHaveBeenCalledExactlyOnceWith({ ...request, baggage: 'carry' });
    for (const reason of ['calendarConflict', 'meetingBuffer', 'checkInBusy']) {
      fixture.componentRef.setInput('review', {
        request,
        response: { outcome: 'noMatch', reasons: [reason], items: [] },
      });
      fixture.detectChanges();
      expect(root.querySelector('#morning-carry,#morning-hotel')).toBeNull();
      expect(root.querySelector('#morning-back')).not.toBeNull();
    }
  });
  it('shows an explicit move instead of an unavailable walk on the original date', () => {
    TestBed.configureTestingModule({ imports: [TripOptionCardComponent] });
    const fixture = TestBed.createComponent(TripOptionCardComponent);
    const saturday = { ...option.days[2], date: '2026-10-31' };
    const sunday = { ...option.days[0], date: '2026-11-01' };
    const afterCheckout = {
      baggage: 'carry',
      leaveMinute: 840,
      returnMinute: 910,
      dropEndMinute: null,
      pickupMinute: null,
      airportMinute: 990,
    };
    fixture.componentRef.setInput('brief', { ...brief, startDate: saturday.date, endDate: sunday.date });
    fixture.componentRef.setInput('historical', true);
    fixture.componentRef.setInput('result', {
      ...success,
      option: { ...option, days: [saturday, sunday], afterCheckout },
    });
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[data-option-day="2026-10-31"]')?.textContent).toContain('перенесена на воскресенье');
    expect(root.querySelector('[data-empty-reason]')).toBeNull();
    expect(root.querySelector('[data-saved-checkout]')?.textContent).toContain('Без сдачи багажа');
  });
  it('keeps the Sunday decision when retrying without baggage storage and protects airport preparation', () => {
    TestBed.configureTestingModule({ imports: [TripHotelWalkComponent] });
    const fixture = TestBed.createComponent(TripHotelWalkComponent);
    fixture.componentRef.setInput('entries', []);
    const request = {
      baggage: 'estimate',
      bufferMinutes: 15,
      replaceWalkAfter: true,
      secondBlockId: 'second',
      afterCheckout: true,
    };
    const show = (reason: string) => {
      fixture.componentRef.setInput('review', {
        request,
        response: { outcome: 'noMatch', reasons: [reason], items: [] },
      });
      fixture.detectChanges();
    };
    const choose = vi.fn();
    fixture.componentInstance.chooseBaggage.subscribe(choose);
    const root = fixture.nativeElement as HTMLElement;
    show('pickupBusy');
    expect(root.textContent).toContain('перед отъездом в аэропорт');
    expect(root.querySelector('#checkout-hotel')).toBeNull();
    root.querySelector<HTMLButtonElement>('#checkout-carry')?.click();
    expect(choose).toHaveBeenCalledExactlyOnceWith({ ...request, baggage: 'carry' });
    show('airportBuffer');
    expect(root.querySelector('#checkout-carry,#checkout-hotel')).toBeNull();
    expect(root.textContent).toContain('15 свободных минут');
    show('airportTravelBusy');
    expect(root.querySelector('#checkout-carry,#checkout-hotel')).toBeNull();
    expect(root.textContent).toContain('дорогу в аэропорт');
  });
  it('displays the actual stop count, free preparation time and consent before moving an earlier meeting', () => {
    const prior = decodeSavedTripOption(history)?.preview.option;
    if (!prior) throw new Error('Missing option');
    const first = {
      blockId: 'a',
      title: 'Первая встреча',
      date: brief.startDate,
      start: '14:30',
      end: '15:30',
      selected: true,
      walkAfter: true,
    };
    const second = { ...first, blockId: 'b', title: 'Вторая встреча', start: '16:16', end: '18:16', walkAfter: false };
    const other = { ...second, blockId: 'c', start: '14:10', end: '14:21', selected: false };
    const request = { blockId: 'b', maxDelayMinutes: 0, bufferMinutes: 15, exploreMinutes: 30 };
    const choice = {
      delayMinutes: 0,
      bufferMinutes: 15,
      leaveMinute: 891,
      returnMinute: 961,
      releasedPin: null,
      stops: [{ ...prior.days[0].stops[0], start: '15:11', end: '15:41' }],
      shorter: { earliestStart: 861, latestStart: 861, startMinute: 861, durationMinutes: 30, originalStartBuffer: 6 },
    };
    const review = meetingReview(
      request,
      { outcome: 'noMatch', reasons: ['calendarConflict'], items: [], alternatives: [choice] },
      [first, second, other],
      prior,
      undefined,
    );
    TestBed.configureTestingModule({ imports: [TripMeetingComponent] });
    const fixture = TestBed.createComponent(TripMeetingComponent);
    for (const [key, value] of Object.entries({
      entries: [first, second],
      draft: { places: [], excluded: [] },
      brief,
      prior,
      review,
    }))
      fixture.componentRef.setInput(key, value);
    const accept = vi.fn();
    fixture.componentInstance.acceptAlternative.subscribe(accept);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const card = root.querySelector('[data-compromise="shorter"]');
    expect(card?.textContent).not.toContain('обе точки');
    expect(card?.textContent).toContain('Подходящее начало');
    expect(card?.textContent).toContain('Свободного времени перед встречей нет');
    expect(card?.textContent).toContain('без изменений');
    const button = card?.querySelector('button');
    if (!button) throw new Error('Missing choice');
    expect(button.disabled).toBe(true);
    fixture.componentInstance.text.set('Первую встречу могу сократить до получаса.');
    fixture.componentInstance.parse();
    fixture.detectChanges();
    expect(accept).not.toHaveBeenCalled();
    expect(button.disabled).toBe(false);
    button.click();
    expect(accept).toHaveBeenCalledExactlyOnceWith(choice);
    const sameStart = {
      ...choice,
      leaveMinute: 900,
      returnMinute: 970,
      bufferMinutes: 20,
      shorter: { ...choice.shorter, latestStart: 870, startMinute: 870, originalStartBuffer: 20 },
      stops: [{ ...choice.stops[0], start: '15:20', end: '15:50' }],
    };
    const unchanged = { ...second, start: '16:30', end: '18:30' };
    fixture.componentRef.setInput('entries', [first, unchanged]);
    fixture.componentRef.setInput(
      'review',
      meetingReview(
        request,
        { outcome: 'noMatch', reasons: ['calendarConflict'], items: [], alternatives: [sameStart] },
        [first, unchanged, other],
        prior,
        undefined,
      ),
    );
    fixture.detectChanges();
    expect(root.textContent).toContain('Начало первой встречи можно оставить');
    expect(root.textContent).not.toContain('нужно закончить не позднее');
    root.querySelector<HTMLButtonElement>('#meeting-edit')?.click();
    expect(fixture.componentInstance.block()).toBe(request.blockId);
    expect(fixture.componentInstance.limit()).toBe(request.maxDelayMinutes);
    expect(fixture.componentInstance.buffer()).toBe(request.bufferMinutes);
  });
  it.each(['check', 'save'])(
    'discards all flexible choices on a stale %s and waits for a new baseline',
    async (stage) => {
      const { root, click, render, http, card, editor, plan } = await scene(false, 'calendar');
      await click('[data-hotel-entry]');
      await click('#trip-walk-submit');
      for (const check of http.match(comparisonUrl + '/rebuild'))
        check.flush(JSON.stringify({ outcome: 'noMatch', reasons: ['noWalks'], items: [] }));
      await render();
      const input = root.querySelector<HTMLSelectElement>('#meeting-block');
      if (!input) throw new Error('Missing meeting');
      input.value = manualId;
      input.dispatchEvent(new Event('change'));
      await render();
      await click('#meeting-check');
      const req = http.expectOne(comparisonUrl + '/rebuild');
      expect(req.request.body.walk.source.flexibility).toEqual({
        blockId: manualId,
        maxDelayMinutes: 90,
        bufferMinutes: 15,
      });
      const day = card.preview.option.days[1];
      day.windowEnd = '15:10';
      Object.assign(card.preview.option, { hotelEvent: req.request.body.walk.hotelEvent });
      card.selection = { ...selection, tripId: 'aa000000-0000-4000-8000-000000000008', selectionToken: 'moved' };
      const meeting = {
        leaveMinute: 840,
        returnMinute: 910,
        minimumDelay: 40,
        quarterDelay: 45,
        bufferedDelay: 55,
        suggestedDelay: 60,
        selectedDelay: 60,
        stops: day.stops,
      };
      req.flush(JSON.stringify({ outcome: 'options', reasons: [], items: [card], meeting }));
      await render();
      expect(root.querySelector('#meeting-heading')?.textContent).toContain('15:30');
      expect(root.querySelector('#revision-apply')).toBeNull();
      if (stage === 'check') await click('[data-meeting-choice="15:25"]');
      else {
        await click('[data-meeting-choice="15:30"]');
        await click('#revision-apply');
        await click('#revision-confirm');
      }
      const pending = http.expectOne(stage === 'check' ? comparisonUrl + '/rebuild' : createUrl);
      pending.flush(JSON.stringify({ code: 'Trips.RevisionMismatch' }), {
        status: 412,
        statusText: 'Precondition Failed',
      });
      await render();
      expect(root.querySelector('#revision-message')?.textContent).toContain('другой вкладке');
      expect(root.querySelector('#revision-copy,#revision-apply,[data-meeting-choice]')).toBeNull();
      expect(root.querySelector<HTMLButtonElement>('#trip-saved-rebuild')?.disabled).toBe(true);
      editor.baseline.set({ ...plan, revision: '4' });
      await render();
      expect(root.querySelector<HTMLButtonElement>('#trip-saved-rebuild')?.disabled).toBe(false);
      http.verify();
    },
  );
  it('explains a blocked mandatory Sunday despite a Saturday meeting', () => {
    const candidate = decodeSavedTripOption(history)?.preview.option;
    if (!candidate) throw new Error('Missing walking option');
    candidate.hotel.checkInAt = '2026-10-31T14:00:00+03:00';
    candidate.hotel.checkOutAt = '2026-11-01T12:00:00+03:00';
    const saturday = '2026-10-31',
      sunday = '2026-11-01';
    const meeting = {
      title: 'Встреча',
      blockId: manualId,
      date: saturday,
      start: '14:30',
      end: '15:30',
      walkAfter: true,
      selected: true,
    };
    const walk = {
      flightId: 'RT5',
      hotelId: 'H4',
      pinned: [],
      excluded: [],
      walkDates: [sunday],
      hotelEvent: { date: sunday, kind: 'call' as const, start: '10:30', end: '11:30' },
    };
    const message = calendarConflict(candidate, walk, [meeting], ['noWalks']);
    expect(message).toContain('воскресенье');
    expect(message).toContain('30 мин');
    expect(message).toContain('40 мин');
    expect(message).toContain('12:00');
    expect(
      calendarConflict(
        candidate,
        { ...walk, walkDates: [] },
        [meeting, { ...meeting, blockId: 'second', start: '16:00', end: '18:00', walkAfter: false }],
        ['noWalks'],
      ),
    ).toContain('30 мин');
  });
  it.each(['18:00', '22:30'])('explains the walking deadline for an event ending at %s', (end) => {
    const candidate = decodeSavedTripOption(history)?.preview.option;
    if (!candidate) throw new Error('Missing walking option');
    const meeting = {
      title: 'Встреча',
      blockId: manualId,
      date: brief.startDate,
      start: '17:00',
      end,
      walkAfter: true,
      selected: true,
    };
    const message = calendarConflict(
      candidate,
      { flightId: 'RT1', hotelId: 'H1', pinned: [], excluded: [], walkDates: [] },
      [meeting],
      ['noWalks'],
    );
    expect(message).toContain('18:00');
    expect(message).toContain(end);
    expect(message).not.toContain('промежуток');
    expect(message).not.toContain('После ' + end + ' до');
  });
  it('requires an explicit flight choice when only the other flight fits the budget', async () => {
    const { root, click, ask, render, http, card } = await scene(false, 'other-flight');
    await ask();
    await click('#trip-walk-submit');
    Object.assign(card.preview.option, { hotelEvent: moved });
    card.selection = {
      ...selection,
      tripId: 'aa000000-0000-4000-8000-000000000008',
      selectionToken: 'explicit-flight',
    };
    http
      .expectOne(comparisonUrl + '/rebuild')
      .flush(JSON.stringify({ outcome: 'options', reasons: [], items: [card] }));
    await render();
    expect(root.querySelector('#revision-apply,#revision-copy,#walk-comparison')).toBeNull();
    expect(root.querySelector('[data-event-view="0"]')?.getAttribute('aria-pressed')).toBe('false');
    await click('[data-event-view="0"]');
    expect(root.querySelector('#revision-apply')).not.toBeNull();
    http.expectNone(createUrl);
  });
  it('labels both party sizes and does not report savings for fewer adults', async () => {
    const { root, click, ask, render, http, card } = await scene(false, 'party');
    await ask();
    await click('#trip-walk-submit');
    Object.assign(card.preview.option, { hotelEvent: moved });
    card.selection = { ...selection, tripId: 'aa000000-0000-4000-8000-000000000008', selectionToken: 'smaller-party' };
    const [early, late] = http.match(comparisonUrl + '/rebuild');
    early.flush(JSON.stringify({ outcome: 'noMatch', reasons: ['noWalks'], items: [] }));
    late.flush(JSON.stringify({ outcome: 'options', reasons: [], items: [card] }));
    await render();
    const heading = root.querySelector('#walk-comparison .head');
    expect(heading?.textContent).toContain('2 взр.');
    expect(heading?.textContent).toContain('1 взр.');
    expect(root.querySelector('.delta')).toBeNull();
  });
  it('lets the traveler retry a busy saved comparison without retrying it automatically', async () => {
    const { click, http, root, render } = await scene();
    await click('#trip-walk-submit');
    const requests = http.match(comparisonUrl + '/rebuild');
    requests[0].flush(JSON.stringify({ code: 'Trips.ItineraryBusy' }), { status: 429, statusText: 'Busy' });
    await render();
    expect(root.querySelector('#revision-message')?.textContent).toContain('занят');
    expect(root.querySelector('#revision-copy,#revision-apply')).toBeNull();
    expect(root.querySelector<HTMLButtonElement>('#trip-walk-submit')?.disabled).toBe(false);
    http.expectNone(comparisonUrl + '/rebuild');
    http.expectNone(createUrl);
  });
  it.each([401, 403])('denies the current session on a rejected rebuild (%s)', async (status) => {
    const { click, http, editor, render, root } = await scene();
    await click('#trip-walk-submit');
    const requests = http.match(comparisonUrl + '/rebuild');
    requests[0].flush('', { status, statusText: 'Denied' });
    await render();
    expect(editor.auth.deny).toHaveBeenCalledWith(7);
    expect(root.querySelector('#trip-revision')).toBeNull();
    expect(requests[1].cancelled).toBe(true);
  });
  it('checks a lost copy by its issued ID and retains the command after a premature 404', async () => {
    const { click, ask, card, render, http, root, fixture, current, editor } = await scene();
    await ask();
    await click('#trip-walk-submit');
    const [early, late] = http.match(comparisonUrl + '/rebuild');
    early.flush(JSON.stringify({ outcome: 'noMatch', reasons: ['noWalks'], items: [] }));
    Object.assign(card.preview.option, { hotelEvent: moved });
    card.selection = { ...selection, tripId: 'aa000000-0000-4000-8000-000000000008', selectionToken: 'copy-ticket' };
    late.flush(JSON.stringify({ outcome: 'options', reasons: [], items: [card] }));
    await render();
    const completed = vi.fn();
    fixture.componentInstance.completed.subscribe(completed);
    await click('#revision-copy');
    await click('#revision-confirm');
    http.expectOne(createUrl).error(new ProgressEvent('error'));
    await render();
    current.set(false);
    await render();
    expect(editor.revisionUncertain()).toBe(true);
    await click('#revision-check');
    const url = '/api/trips/' + card.selection.tripId + '/saved-option';
    http.expectOne(url).flush('', { status: 404, statusText: 'Not found' });
    await render();
    expect(root.querySelector('#revision-confirm')).not.toBeNull();
    http.expectNone(createUrl);
    await click('#revision-check');
    http
      .expectOne(url)
      .flush(JSON.stringify({ savedOption: { ...history.savedOption, preview: card.preview, createdAs: 'copy' } }));
    await render();
    expect(completed).toHaveBeenCalledWith(expect.objectContaining({ id: card.selection.tripId, action: 'copy' }));
    expect(editor.revisionUncertain()).toBe(false);
  });
  it('refuses to infer old preferences or change the source on conflict', async () => {
    const { click, root, http, render } = await scene(true);
    await click('#trip-walk-submit');
    http.expectNone(comparisonUrl + '/rebuild');
    root.querySelector<HTMLInputElement>('#revision-legacy')?.click();
    await render();
    await click('#trip-walk-submit');
    const checks = http.match(comparisonUrl + '/rebuild');
    expect(checks).toHaveLength(2);
    for (const check of checks) {
      expect(check.request.body.walk.pinned).toEqual([]);
      check.flush(JSON.stringify({ outcome: 'noMatch', reasons: ['noWalks'], items: [] }));
    }
    await render();
    expect(root.querySelectorAll('[data-event-option].problem')).toHaveLength(2);
    expect(root.querySelector('#revision-apply,#revision-copy')).toBeNull();
    await click('#trip-walk-cancel');
    expect(root.querySelector('#trip-saved-rebuild')).not.toBeNull();
    http.expectNone(createUrl);
  });
  it('discards late results if the saved revision is invalidated', async () => {
    const { click, root, http, render, current } = await scene();
    await click('#trip-walk-submit');
    const checks = http.match(comparisonUrl + '/rebuild');
    current.set(false);
    await render();
    expect(checks.every((r) => r.cancelled)).toBe(true);
    expect(root.querySelector('#trip-revision')).toBeNull();
    http.expectNone(createUrl);
  });
});

describe('Trip option in the unsaved creation form', () => {
  function refinementField(s: Scene) {
    const field = s.root.querySelector<HTMLInputElement>('#trip-refinement');
    if (!field) throw new Error('Expected the comparison refinement field');
    return field;
  }
  async function walkScene(mode?: 'unavailable' | 'expired') {
    const s = await setup();
    await s.enable(false, true);
    await s.fill();
    const sample = comparisonExample();
    const early = sample.items[0].preview.option;
    early.days[0].stops[0].title = 'Арка Главного штаба — наружный осмотр';
    const late = sample.items[1].preview.option;
    late.days[1].stops[0].id = 'spb-green-bridge';
    late.days[1].stops[0].title = 'Зелёный мост — наружный осмотр';
    const items = sample.items.map((item) =>
      mode === 'unavailable'
        ? { ...item, selection: null }
        : mode === 'expired'
          ? { ...item, selection: { ...item.selection, expiresAtUtc: '2025-01-01T10:00:00Z' } }
          : item,
    );
    (await requestComparison(s)).flush(JSON.stringify({ ...sample, items }));
    await s.render();
    s.root.querySelectorAll<HTMLInputElement>('input[name="trip-comparison-choice"]')[0].click();
    const meals = s.root.querySelectorAll<HTMLInputElement>('[data-expense="meals"]')[1];
    meals.value = '650';
    meals.dispatchEvent(new Event('input', { bubbles: true }));
    await s.render();
    const rebuilt = structuredClone(sample.items[1]);
    rebuilt.preview.option.selectionReason = 'singleDisplayedMatch';
    rebuilt.preview.option.days[1].stops[0] = structuredClone(early.days[0].stops[0]);
    rebuilt.selection = {
      ...selection,
      tripId: 'aa000000-0000-4000-8000-000000000003',
      selectionToken: 'rebuilt-ticket',
    };
    const submit = async () => {
      button(s, 'trip-walk-submit').click();
      await s.render();
      return s.http.expectOne(comparisonUrl + '/rebuild');
    };
    const ask = async (text: string) => {
      const field = refinementField(s);
      field.value = text;
      field.dispatchEvent(new Event('input', { bubbles: true }));
      await s.render();
      button(s, 'trip-refinement-check').click();
      await s.render();
    };
    const response = () => JSON.stringify({ outcome: 'options', reasons: [], items: [rebuilt] });
    return { s, rebuilt, submit, ask, response };
  }
  it('pins and excludes displayed places privately, then saves only the accepted programme with the target estimates', async () => {
    const { s, submit, ask, response } = await walkScene();
    await ask('Хочу дешевле, но сохрани прогулку в четверг');
    await ask('Хочу дешевле, но обязательно оставь Арку Главного штаба и исключи Зеленый мост');
    s.http.expectNone(comparisonUrl + '/rebuild');
    expect(s.root.querySelectorAll('.marks [aria-pressed=true]')).toHaveLength(2);
    const post = await submit();
    expect(post.request.body).toEqual({
      brief,
      walk: {
        flightId: 'RT2',
        hotelId: 'H1',
        pinned: ['spb-general-staff'],
        excluded: ['spb-green-bridge'],
        walkDates: ['2026-10-29'],
      },
    });
    expect(post.request.headers.get('Authorization')).toBe('Bearer access');
    post.flush(response());
    await s.render();
    expect(s.root.querySelector('[data-walk-compare]')?.textContent).toContain('Арка Главного штаба');
    expect(s.root.querySelector('#trip-option-save')).toBeNull();
    button(s, 'trip-walk-accept').click();
    await s.render();
    s.http.expectNone(createUrl);
    expect(button(s, 'trip-option-save').disabled).toBe(false);
    button(s, 'trip-option-save').click();
    await s.render();
    const write = s.http.expectOne(createUrl);
    expect(write.request.body).toEqual({ selectionToken: 'rebuilt-ticket', expenseEstimates: { meals: '650.00' } });
    write.error(new ProgressEvent('error'));
    await s.render();
    button(s, 'trip-option-retry').click();
    await s.render();
    expect(s.http.expectOne(createUrl).request.body).toEqual(write.request.body);
  });

  it('keeps decisions after a conflict and restores the original ticket on return even after acceptance', async () => {
    const { s, submit, ask, response } = await walkScene();
    await ask('Оставь Арку Главного штаба и неизвестное место');
    expect(s.root.querySelector('#trip-walk-submit')).toBeNull();
    button(s, 'trip-walk-open').click();
    await s.render();
    const mark = (selector: string) => {
      const control = s.root.querySelector<HTMLButtonElement>(selector);
      if (!control) throw new Error('Missing place control');
      control.click();
    };
    mark('[data-walk-target="1"]');
    await s.render();
    mark('[data-walk-place="spb-general-staff"] [data-pin]');
    await s.render();
    mark('[data-walk-place="spb-green-bridge"] [data-exclude]');
    await s.render();
    (await submit()).flush(JSON.stringify({ outcome: 'noMatch', reasons: ['noWalks'], items: [] }));
    await s.render();
    expect(s.root.querySelector('#trip-walk-message')?.textContent).toContain('Исходная поездка не изменена');
    expect(s.root.querySelectorAll('.marks [aria-pressed=true]')).toHaveLength(2);
    expect(s.root.querySelector('#trip-walk-accept, #trip-option-save')).toBeNull();
    (await submit()).flush(response());
    await s.render();
    button(s, 'trip-walk-accept').click();
    await s.render();
    button(s, 'trip-walk-cancel').click();
    await s.render();
    expect(s.root.querySelectorAll<HTMLInputElement>('input[name="trip-comparison-choice"]')[0].checked).toBe(true);
    button(s, 'trip-option-save').click();
    await s.render();
    expect(s.http.expectOne(createUrl).request.body).toEqual({ selectionToken: selection.selectionToken });
  });

  it.each(['cancel', 'brief', 'owner', 'pin', 'excluded', 'offer', 'ticket', 'expiry'])(
    'refuses stale or inconsistent rebuilt choices (%s)',
    async (mode) => {
      const { s, submit, ask, rebuilt, response } = await walkScene();
      await ask('Дешевле, но оставь Арку Главного штаба и исключи Зеленый мост');
      const req = await submit();
      if (mode === 'cancel' || mode === 'brief' || mode === 'owner') {
        if (mode === 'cancel') button(s, 'trip-walk-cancel').click();
        if (mode === 'brief') s.page.patchBrief('adults', 1);
        if (mode === 'owner') s.auth.deny();
        await s.render();
        expect(req.cancelled).toBe(true);
      } else {
        if (mode === 'pin') rebuilt.preview.option.days[1].stops[0].id = 'spb-other';
        if (mode === 'excluded')
          rebuilt.preview.option.days[0] = {
            date: brief.startDate,
            windowStart: '14:20',
            windowEnd: '17:40',
            programmeMinutes: 30,
            emptyReason: null,
            stops: [{ ...stop, id: 'spb-green-bridge' }],
          };
        if (mode === 'offer') rebuilt.preview.option.hotel.name = 'Другая гостиница';
        if (mode === 'ticket') rebuilt.selection.selectionToken = selection.selectionToken;
        if (mode === 'expiry') rebuilt.selection.expiresAtUtc = '2025-01-01T10:00:00Z';
        req.flush(response());
        await s.render();
        expect(s.root.querySelector('#trip-option-save')).toBeNull();
        if (mode !== 'expiry') expect(s.root.querySelector('#trip-walk-message')).not.toBeNull();
      }
      expect(s.root.querySelector('#trip-walk-accept')).toBeNull();
      s.http.expectNone(createUrl);
    },
  );

  const callPhrase =
    'В четверг с 13:30 до 14:00 у меня созвон из гостиницы. Хочу оставить Арку Главного штаба. Какой вариант мне подойдёт?';
  const event = { date: '2026-10-29', start: '13:30', end: '14:00', kind: 'call' };
  it('checks both cards explicitly, keeps the chosen call across edits and saves only the chosen ticket', async () => {
    const { s, ask, rebuilt, response } = await walkScene();
    await ask(callPhrase);
    expect(s.root.querySelector<HTMLInputElement>('#trip-event-date')?.value).toBe(event.date);
    expect(s.root.querySelector<HTMLInputElement>('#trip-event-start')?.value).toBe(event.start);
    s.http.expectNone(comparisonUrl + '/rebuild');
    button(s, 'trip-walk-submit').click();
    await s.render();
    const [early, late] = s.http.match(comparisonUrl + '/rebuild');
    for (const [i, request] of [early, late].entries())
      expect(request.request.body).toEqual({
        brief,
        walk: {
          flightId: 'RT' + (i + 1),
          hotelId: 'H1',
          pinned: ['spb-general-staff'],
          excluded: [],
          walkDates: [],
          hotelEvent: event,
        },
      });
    Object.assign(rebuilt.preview.option, { hotelEvent: event });
    late.flush(response());
    await s.render();
    expect(s.root.querySelector('#trip-walk-accept')).toBeNull();
    early.flush(JSON.stringify({ outcome: 'noMatch', reasons: ['noWalks'], items: [] }));
    await s.render();
    expect(s.root.querySelector('[data-event-option="0"]')?.textContent).toContain('Не подходит');
    expect(s.root.querySelector('#trip-walk-accept')).toBeNull();
    s.root.querySelector<HTMLButtonElement>('[data-event-view="1"]')?.click();
    await s.render();
    button(s, 'trip-walk-accept').click();
    await s.render();
    button(s, 'trip-walk-edit').click();
    await s.render();
    expect(s.root.querySelector<HTMLInputElement>('#trip-event-end')?.value).toBe('14:00');
    button(s, 'trip-event-remove').click();
    await s.render();
    expect(s.root.querySelector('#trip-event-end')).toBeNull();
    button(s, 'trip-walk-cancel').click();
    await s.render();
    expect(s.root.querySelector('[data-event-summary]')?.textContent).toContain('13:30–14:00');
    s.http.expectNone(createUrl);
    button(s, 'trip-option-save').click();
    await s.render();
    expect(s.http.expectOne(createUrl).request.body).toEqual({
      selectionToken: 'rebuilt-ticket',
      expenseEstimates: { meals: '650.00' },
    });
  });

  it.each(['missing', 'different', 'overlap', 'cancel'])(
    'rejects a stale or invalid event reply (%s)',
    async (mode) => {
      const { s, ask, rebuilt, response } = await walkScene();
      await ask(callPhrase);
      button(s, 'trip-walk-submit').click();
      await s.render();
      const [early, late] = s.http.match(comparisonUrl + '/rebuild');
      if (mode === 'cancel') {
        button(s, 'trip-walk-cancel').click();
        await s.render();
        expect(early.cancelled && late.cancelled).toBe(true);
        expect(s.root.querySelector<HTMLInputElement>('input[name="trip-comparison-choice"]')?.checked).toBe(true);
      } else {
        if (mode !== 'missing')
          Object.assign(rebuilt.preview.option, {
            hotelEvent: mode === 'different' ? { ...event, kind: 'meeting' } : event,
          });
        if (mode === 'overlap') {
          const day = rebuilt.preview.option.days[1];
          day.windowStart = '14:10';
          day.programmeMinutes = 40;
        }
        early.flush(JSON.stringify({ outcome: 'noMatch', reasons: ['noWalks'], items: [] }));
        late.flush(response());
        await s.render();
        expect(s.root.querySelector('#trip-walk-message')?.textContent).toContain('не соответствует');
        expect(s.root.querySelector('#trip-walk-accept, #trip-option-save')).toBeNull();
      }
      s.http.expectNone(createUrl);
    },
  );

  it('requires a valid time and allows a hotel event without marked places', async () => {
    const { s, ask } = await walkScene();
    await ask(callPhrase + ' И забронируй билеты.');
    expect(s.root.querySelector('#trip-walk-submit')).toBeNull();
    button(s, 'trip-event-open').click();
    await s.render();
    const end = s.root.querySelector<HTMLInputElement>('#trip-event-end');
    if (!end) throw new Error('Missing end time');
    end.value = '09:00';
    end.dispatchEvent(new Event('input', { bubbles: true }));
    await s.render();
    expect(button(s, 'trip-walk-submit').disabled).toBe(true);
    s.http.expectNone(comparisonUrl + '/rebuild');
    end.value = '10:45';
    end.dispatchEvent(new Event('input', { bubbles: true }));
    await s.render();
    button(s, 'trip-walk-submit').click();
    await s.render();
    const requests = s.http.match(comparisonUrl + '/rebuild');
    expect(requests).toHaveLength(2);
    for (const request of requests) {
      expect(request.request.body.walk.pinned).toEqual([]);
      expect(request.request.body.walk.hotelEvent.end).toBe('10:45');
      request.flush(JSON.stringify({ outcome: 'noMatch', reasons: ['timeIncompatible'], items: [] }));
    }
    await s.render();
    expect(s.root.querySelectorAll('[data-event-option].problem')).toHaveLength(2);
    expect(s.root.querySelector('#trip-walk-accept, #trip-option-save')).toBeNull();
  });

  it('can remove the sole event on a different accepted flight and keep its expense estimates without another request', async () => {
    const { s, ask, rebuilt, response } = await walkScene();
    await ask('Дешевле, но сохрани прогулку в четверг');
    await ask('В четверг с 13:30 до 14:00 у меня созвон в гостинице');
    button(s, 'trip-walk-submit').click();
    await s.render();
    const [early, late] = s.http.match(comparisonUrl + '/rebuild');
    Object.assign(rebuilt.preview.option, { hotelEvent: event });
    early.flush(JSON.stringify({ outcome: 'noMatch', reasons: ['noWalks'], items: [] }));
    late.flush(response());
    await s.render();
    s.root.querySelector<HTMLButtonElement>('[data-event-view="1"]')?.click();
    await s.render();
    expect(s.root.ownerDocument.activeElement?.id).toBe('walk-comparison');
    button(s, 'trip-walk-accept').click();
    await s.render();
    button(s, 'trip-walk-edit').click();
    await s.render();
    button(s, 'trip-event-remove').click();
    await s.render();
    expect(button(s, 'trip-walk-submit').disabled).toBe(false);
    button(s, 'trip-walk-submit').click();
    await s.render();
    s.http.expectNone(comparisonUrl + '/rebuild');
    expect(s.root.querySelector('[data-event-summary]')).toBeNull();
    expect(s.root.querySelector('[data-walk-compare]')?.textContent).toContain('Зелёный мост');
    s.http.expectNone(createUrl);
    button(s, 'trip-walk-accept').click();
    await s.render();
    button(s, 'trip-option-save').click();
    await s.render();
    expect(s.http.expectOne(createUrl).request.body).toEqual({
      selectionToken: 'evening-ticket',
      walkDates: ['2026-10-29'],
      expenseEstimates: { meals: '650.00' },
    });
  });

  it('distinguishes a blocked required arrival date from an event on a later day', async () => {
    const { s, ask } = await walkScene();
    await ask('Дешевле, но сохрани прогулку в среду');
    await ask('В четверг с 13:30 до 14:00 у меня созвон в гостинице');
    button(s, 'trip-walk-submit').click();
    await s.render();
    for (const req of s.http.match(comparisonUrl + '/rebuild'))
      req.flush(JSON.stringify({ outcome: 'noMatch', reasons: ['noWalks'], items: [] }));
    await s.render();
    const message = s.root.querySelector('[data-event-option="1"]')?.textContent;
    expect(message).toContain('сред');
    expect(message).not.toContain('день выезда');
  });

  it('explains an event taking the only walking day even without pins', async () => {
    const { s, ask } = await walkScene();
    await ask('В четверг с 10:00 до 18:00 у меня созвон в гостинице');
    button(s, 'trip-walk-submit').click();
    await s.render();
    for (const req of s.http.match(comparisonUrl + '/rebuild'))
      req.flush(JSON.stringify({ outcome: 'noMatch', reasons: ['noWalks'], items: [] }));
    await s.render();
    const message = s.root.querySelector('[data-event-option="1"]')?.textContent;
    expect(message).toContain('четверг');
    expect(message).toContain('10:00–18:00');
    expect(message).not.toContain('обязательные места');
  });

  it('rejects unsolicited events on ordinary comparisons', async () => {
    const s = await setup();
    await s.enable(false, true);
    await s.fill();
    const sample = comparisonExample();
    sample.items = sample.items.slice(1);
    const option = sample.items[0].preview.option;
    option.selectionReason = 'singleDisplayedMatch';
    Object.assign(option, { hotelEvent: { ...event, start: '08:15', end: '08:45' } });
    (await requestComparison(s)).flush(JSON.stringify(sample));
    await s.render();
    expect(s.root.querySelector('.option-preview .status')?.textContent).toContain('не соответствует');
    expect(s.root.querySelector('#trip-option-save')).toBeNull();
  });

  it('rejects an overlapping visiting window even when the day has no stops', async () => {
    const { s, ask } = await walkScene();
    await ask('В четверг с 13:30 до 14:00 у меня созвон в гостинице');
    button(s, 'trip-walk-submit').click();
    await s.render();
    const [early, late] = s.http.match(comparisonUrl + '/rebuild');
    const card = comparisonExample().items[0];
    Object.assign(card.preview.option, { hotelEvent: event, selectionReason: 'singleDisplayedMatch' });
    early.flush(JSON.stringify({ outcome: 'options', reasons: [], items: [{ ...card, selection: null }] }));
    await s.render();
    expect(late.cancelled).toBe(true);
    expect(s.root.querySelector('#trip-walk-message')?.textContent).toContain('не соответствует');
    expect(s.root.querySelector('#trip-walk-accept, #trip-option-save')).toBeNull();
  });

  const walkPhrase = 'Дешевле, но оставь Арку Главного штаба и исключи Зеленый мост';

  it('keeps new places through edits and restores the accepted selection after a failed revision', async () => {
    const { s, ask, submit, rebuilt, response } = await walkScene();
    await ask(walkPhrase);
    const stops: (typeof stop)[] = rebuilt.preview.option.days[1].stops;
    stops.push({
      ...stop,
      id: 'spb-anichkov-bridge',
      title: 'Аничков мост',
      start: '15:00',
      end: '15:30',
      incomingEdgeId: 'edge-anichkov',
      walkFromPreviousMinutes: 10,
    });
    rebuilt.preview.option.days[1].programmeMinutes = 70;
    (await submit()).flush(response());
    await s.render();
    expect(s.root.ownerDocument.activeElement?.id).toBe('walk-heading');
    button(s, 'trip-walk-edit').click();
    await s.render();
    const pin = () => s.root.querySelector<HTMLButtonElement>('[data-walk-place="spb-anichkov-bridge"] [data-pin]');
    expect(pin()).not.toBeNull();
    pin()?.click();
    await s.render();
    const revised = await submit();
    expect(revised.request.body.walk.pinned).toEqual(['spb-general-staff', 'spb-anichkov-bridge']);
    revised.flush(response());
    await s.render();
    button(s, 'trip-walk-accept').click();
    await s.render();
    button(s, 'trip-walk-edit').click();
    await s.render();
    s.root.querySelector<HTMLButtonElement>('[data-walk-target="0"]')?.click();
    await s.render();
    (await submit()).flush(JSON.stringify({ outcome: 'noMatch', reasons: ['noWalks'], items: [] }));
    await s.render();
    expect(button(s, 'trip-walk-cancel').textContent).toContain('принятой');
    button(s, 'trip-walk-cancel').click();
    await s.render();
    expect(s.root.querySelector('#walk-heading')?.textContent).toContain('выбрана');
    expect(s.root.querySelector('.checks')?.textContent).toContain('Аничков мост');
    button(s, 'trip-option-save').click();
    await s.render();
    expect(s.http.expectOne(createUrl).request.body).toEqual({
      selectionToken: 'rebuilt-ticket',
      expenseEstimates: { meals: '650.00' },
    });
  });

  it('keeps only the latest accepted programme while editing, then separately restores the initial choice', async () => {
    const { s, ask, submit, rebuilt, response } = await walkScene();
    await ask(walkPhrase);
    for (const id of ['4', '5']) {
      rebuilt.selection.tripId = 'aa000000-0000-4000-8000-00000000000' + id;
      rebuilt.selection.selectionToken = 'revision-' + id;
      (await submit()).flush(response());
      await s.render();
      button(s, 'trip-walk-accept').click();
      await s.render();
      button(s, 'trip-walk-edit').click();
      await s.render();
    }
    const pending = await submit();
    button(s, 'trip-walk-cancel').click();
    await s.render();
    expect(pending.cancelled).toBe(true);
    expect(s.page.optionPreview()?.view()?.selection?.selectionToken).toBe('revision-5');
    button(s, 'trip-walk-cancel').click();
    await s.render();
    expect(s.page.optionPreview()?.view()?.selection?.selectionToken).toBe(selection.selectionToken);
    s.http.expectNone(createUrl);
  });

  it.each(['unavailable', 'expired'] as const)('calculates without a usable original selection (%s)', async (mode) => {
    const { s, submit, ask, rebuilt, response } = await walkScene(mode);
    await ask(walkPhrase);
    const post = await submit();
    if (mode === 'unavailable') {
      post.flush(JSON.stringify({ outcome: 'options', reasons: [], items: [{ ...rebuilt, selection: null }] }));
      await s.render();
      expect(s.root.querySelector('[data-walk-compare]')).not.toBeNull();
      expect(s.root.querySelector('#trip-option-save, #trip-walk-accept')).toBeNull();
      expect(s.root.querySelector('app-trip-walk-rebuild')?.textContent).toContain('недоступен для сохранения');
    } else {
      post.flush(response());
      await s.render();
      button(s, 'trip-walk-accept').click();
      await s.render();
      expect(button(s, 'trip-option-save').disabled).toBe(false);
    }
    s.http.expectNone(createUrl);
  });

  it('does not report an expired comparison while reviewing and accepting a fresh proposal', async () => {
    const { s, submit, ask, rebuilt, response } = await walkScene();
    await ask(walkPhrase);
    rebuilt.selection.expiresAtUtc = '2099-01-01T12:30:00Z';
    const req = await submit();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(selection.expiresAtUtc) + 1000);
    try {
      req.flush(response());
      await s.render();
      expect(s.root.querySelector('.option-preview .status')?.textContent).not.toContain('истёк');
      button(s, 'trip-walk-accept').click();
      await s.render();
      expect(button(s, 'trip-option-save').disabled).toBe(false);
      expect(s.root.querySelector('.option-preview .status')?.textContent).not.toContain('истёк');
      button(s, 'trip-walk-edit').click();
      await s.render();
      clock.mockReturnValue(Date.parse(rebuilt.selection.expiresAtUtc) + 1000);
      button(s, 'trip-walk-cancel').click();
      await s.render();
      expect(button(s, 'trip-option-save').disabled).toBe(true);
      s.http.expectNone(createUrl);
    } finally {
      clock.mockRestore();
    }
  });

  it.each(['arrival', 'departure', 'transfer', 'changed-transfer'])(
    'rejects a conflicting rebuilt schedule (%s)',
    async (mode) => {
      const { s, submit, ask, rebuilt, response } = await walkScene();
      if (mode === 'arrival') await ask('Дешевле, но сохрани прогулку в среду');
      await ask(walkPhrase);
      const option = rebuilt.preview.option;
      if (mode === 'changed-transfer') option.arrivalTransferMinutes = 1;
      else if (mode === 'transfer') {
        option.days[1].windowStart = '10:00';
        option.days[1].stops[0].start = '10:00';
        option.days[1].stops[0].end = '10:30';
      } else {
        const index = mode === 'arrival' ? 0 : 2;
        option.days[index] = { ...option.days[1], date: option.days[index].date };
        option.days[1] = { ...option.days[1], stops: [], emptyReason: 'noEligibleStops', programmeMinutes: 0 };
      }
      (await submit()).flush(response());
      await s.render();
      expect(s.root.querySelector('#trip-walk-message')?.textContent).toContain(
        mode === 'changed-transfer' ? 'изменились' : 'не соответствует',
      );
      expect(s.root.querySelector('#trip-option-save, #trip-walk-accept')).toBeNull();
      expect(s.root.querySelectorAll('.marks [aria-pressed=true]')).toHaveLength(2);
      s.http.expectNone(createUrl);
    },
  );

  async function editableComparison(expiry?: string) {
    const s = await setup();
    await s.enable(false, true);
    await s.fill();
    const sample = comparisonExample();
    if (expiry) sample.items[1].selection.expiresAtUtc = expiry;
    (await requestComparison(s)).flush(JSON.stringify(sample));
    await s.render();
    const [early, late] = s.root.querySelectorAll<HTMLInputElement>('input[name="trip-comparison-choice"]');
    early.click();
    await s.render();
    const field = refinementField(s);
    const type = async (value: string) => {
      field.value = value;
      field.dispatchEvent(new Event('input', { bubbles: true }));
      await s.render();
    };
    return { s, field, type, early, late };
  }

  it('isolates modified Enter from plan creation and keeps the unsubmitted request', async () => {
    const { s, field, type, early } = await editableComparison();
    const request = 'Хочу дешевле';
    await type(request);
    expect(field.form).toBeNull();
    for (const modifier of ['shiftKey', 'ctrlKey', 'altKey', 'metaKey']) {
      const event = new KeyboardEvent('keydown', { key: 'Enter', [modifier]: true, bubbles: true, cancelable: true });
      field.dispatchEvent(event);
      await s.render();
      expect(event.defaultPrevented).toBe(true);
      expect(field.value).toBe(request);
      expect(early.checked).toBe(true);
    }
    expect(s.api.create).not.toHaveBeenCalled();
    s.http.expectNone(createUrl);
    s.http.expectNone(comparisonUrl);
  });

  it('blocks stale actions while typing, allows discard and applies a checked condition', async () => {
    const { s, type, field, early, late } = await editableComparison();
    await type('Хочу дешевле');
    button(s, 'trip-refinement-check').click();
    await s.render();
    const choose = button(s, 'trip-refinement-choose');
    expect(choose.disabled).toBe(false);
    await type('Хочу дешевле, но сохрани прогулку в среду');
    expect(s.root.querySelector('#trip-refinement-choose, #trip-refinement-keep')).toBeNull();
    expect(late.disabled).toBe(true);
    expect(button(s, 'trip-option-save').disabled).toBe(true);
    const preview = s.page.optionPreview();
    if (!preview) throw new Error('Expected the comparison');
    preview.choose(1);
    await preview.save();
    await s.render();
    expect(early.checked).toBe(true);
    button(s, 'trip-refinement-cancel').click();
    await s.render();
    expect(field.value).toBe('');
    expect(button(s, 'trip-refinement-choose').disabled).toBe(false);
    expect(button(s, 'trip-option-save').disabled).toBe(false);
    await type('Хочу дешевле, но сохрани прогулку в среду');
    button(s, 'trip-refinement-check').click();
    await s.render();
    expect(late.disabled).toBe(true);
    expect(early.checked).toBe(true);
    expect(button(s, 'trip-option-save').disabled).toBe(false);
    await type('Новый текст');
    expect(s.root.querySelector<HTMLButtonElement>('[data-release-walk]')?.disabled).toBe(true);
    preview.releaseWalk(3);
    await type('');
    expect(late.disabled).toBe(true);
    s.http.expectNone(createUrl);
    s.http.expectNone(comparisonUrl);
  });

  it('keeps an expired alternative readable without offering to switch to it', async () => {
    const { s, type, late, early } = await editableComparison('2025-01-01T12:15:00Z');
    await type('Дешевле');
    button(s, 'trip-refinement-check').click();
    await s.render();
    expect(s.root.querySelector('#trip-refinement-choose')).toBeNull();
    expect(s.root.querySelector('#trip-refinement-answer')?.textContent).toContain('Повторите сравнение');
    expect(s.root.querySelector('#trip-compared-1')).not.toBeNull();
    expect(late.disabled).toBe(true);
    expect(early.checked).toBe(true);
    expect(button(s, 'trip-option-save').disabled).toBe(false);
  });

  it('rechecks expiry when the traveler clicks before the timer callback', async () => {
    const expiry = Date.now() + 60_000;
    const { s, type, late, early } = await editableComparison(new Date(expiry).toISOString());
    await type('Дешевле');
    button(s, 'trip-refinement-check').click();
    await s.render();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(expiry);
    try {
      button(s, 'trip-refinement-choose').click();
      await s.render();
      expect(early.checked).toBe(true);
      expect(late.disabled).toBe(true);
      expect(s.root.querySelector('#trip-refinement-choose')).toBeNull();
    } finally {
      clock.mockRestore();
    }
  });

  it('asks for an expense correction before offering to save the cheaper choice', async () => {
    const { s, type } = await editableComparison();
    const meal = s.root.querySelectorAll<HTMLInputElement>('[data-expense="meals"]')[1];
    const answer = () => s.root.querySelector('#trip-refinement-answer')?.textContent;
    meal.value = '-1';
    meal.dispatchEvent(new Event('input', { bubbles: true }));
    await type('Дешевле');
    button(s, 'trip-refinement-check').click();
    await s.render();
    button(s, 'trip-refinement-choose').click();
    await s.render();
    expect(answer()).toContain('Проверьте оценки');
    expect(answer()).not.toContain('Для сохранения нажмите');
    expect(button(s, 'trip-option-save').disabled).toBe(true);
    meal.value = '0';
    meal.dispatchEvent(new Event('input', { bubbles: true }));
    await s.render();
    expect(answer()).toContain('Для сохранения нажмите');
    expect(button(s, 'trip-option-save').disabled).toBe(false);
  });

  it('keeps walking days across local turns, rejects partial parses and requires a separate compatible save', async () => {
    const s = await setup();
    await s.enable(false, true);
    await s.fill();
    const sample = comparisonExample();
    // Two walks on the early journey, only Thursday on the late one.
    sample.items[0].preview.option.days[1] = structuredClone(sample.items[1].preview.option.days[1]);
    sample.items[0].preview.option.days[1].stops[0].id = 'spb-green-bridge';
    (await requestComparison(s)).flush(JSON.stringify(sample));
    await s.render();
    const radios = s.root.querySelectorAll<HTMLInputElement>('input[name="trip-comparison-choice"]');
    const meal = s.root.querySelectorAll<HTMLInputElement>('[data-expense="meals"]')[1];
    meal.value = '700';
    meal.dispatchEvent(new Event('input', { bubbles: true }));
    await s.render();
    const ask = async (text: string) => {
      const field = refinementField(s);
      field.value = text;
      const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
      field.dispatchEvent(enter);
      await s.render();
      expect(enter.defaultPrevented).toBe(true);
      expect(field.value).toBe('');
    };
    const response = () => s.root.querySelector('#trip-refinement-answer')?.textContent?.replace(/\s+/gu, ' ');
    await ask('Хочу дешевле, но сохрани прогулку в среду');
    expect(response()).toContain('6 000 ₽');
    expect(response()).toContain('в среду');
    expect(radios[0].checked || radios[1].checked).toBe(false);
    expect(s.root.querySelector('#trip-compared-1')?.textContent).toContain('по исходным параметрам поездки');
    expect(radios[1].disabled).toBe(true);
    button(s, 'trip-refinement-keep').click();
    await s.render();
    expect(radios[0].checked).toBe(true);
    await ask('Хочу дешевле, но сохрани прогулку в четверг и завтрак');
    expect(response()).toContain('Не удалось');
    expect(radios[1].disabled).toBe(true);
    await ask('Хочу дешевле');
    expect(radios[1].disabled).toBe(true);
    await ask('Дешевле, но оставь прогулку в четверг');
    expect(radios[1].disabled).toBe(true);
    expect(s.root.querySelectorAll('[data-release-walk]')).toHaveLength(2);
    s.root.querySelectorAll<HTMLButtonElement>('[data-release-walk]')[0].click();
    await s.render();
    expect(radios[1].disabled).toBe(false);
    expect(radios[0].checked).toBe(true);
    expect(response()).toContain('в четверг');
    expect(response()).toContain('в среду');
    button(s, 'trip-refinement-choose').click();
    await s.render();
    expect(radios[1].checked).toBe(true);
    await ask('Подешевле');
    expect(response()).toContain('Уже выбран');
    expect(s.api.create).not.toHaveBeenCalled();
    s.http.expectNone(comparisonUrl);
    s.http.expectNone(createUrl);
    button(s, 'trip-option-save').click();
    await s.render();
    const write = s.http.expectOne(createUrl);
    expect(write.request.body).toEqual({
      selectionToken: sample.items[1].selection.selectionToken,
      walkDates: ['2026-10-29'],
      expenseEstimates: { meals: '700.00' },
    });
    write.error(new ProgressEvent('error'));
    await s.render();
    expect(s.root.querySelector('#trip-refinement, #trip-refinement-answer')).toBeNull();
    expect(button(s, 'trip-option-check').disabled).toBe(false);
    expect(button(s, 'trip-option-retry').disabled).toBe(false);
    s.http.expectNone(createUrl);
  });

  it('protects the current choice on a missing day and discards the review with the comparison', async () => {
    const s = await setup();
    await s.enable(false, true);
    await s.fill();
    (await requestComparison(s)).flush(JSON.stringify(comparisonExample()));
    await s.render();
    s.root.querySelectorAll<HTMLInputElement>('input[name="trip-comparison-choice"]')[0].click();
    await s.render();
    const field = refinementField(s);
    field.value = 'Хочу дешевле, но сохрани прогулку в субботу';
    button(s, 'trip-refinement-check').click();
    await s.render();
    expect(button(s, 'trip-option-save').disabled).toBe(true);
    expect(s.root.querySelector('#trip-refinement-choose')).toBeNull();
    expect(s.root.querySelector('#trip-refinement-answer')?.textContent).toContain('в субботу');
    (await requestComparison(s)).flush(JSON.stringify(comparisonExample()));
    await s.render();
    expect(s.root.querySelector('[data-release-walk]')).toBeNull();
    expect(refinementField(s).value).toBe('');
    expect(s.root.querySelectorAll<HTMLInputElement>('input[name="trip-comparison-choice"]')[0].disabled).toBe(false);
  });

  it.each(['equal', 'unknown', 'already cheaper', 'one card'])(
    'makes no cheaper suggestion for %s',
    async (scenario) => {
      const s = await setup();
      await s.enable(false, true);
      await s.fill();
      const sample = comparisonExample();
      const first = sample.items[0].preview.option;
      if (scenario === 'equal') first.price = structuredClone(sample.items[1].preview.option.price);
      if (scenario === 'unknown') first.price = structuredClone(option.price);
      if (scenario === 'one card') {
        sample.items.pop();
        first.selectionReason = 'singleDisplayedMatch';
      }
      (await requestComparison(s)).flush(JSON.stringify(sample));
      await s.render();
      if (scenario === 'already cheaper') {
        s.root.querySelectorAll<HTMLInputElement>('input[name="trip-comparison-choice"]')[1].click();
        await s.render();
      }
      const field = refinementField(s);
      field.value = 'Дешевле';
      button(s, 'trip-refinement-check').click();
      await s.render();
      expect(s.root.querySelector('#trip-refinement-choose')).toBeNull();
      expect(s.root.querySelector('#trip-refinement-answer')?.textContent).toMatch(
        /один вариант|одинаково|Сравнить их нельзя|Уже выбран/,
      );
      s.http.expectNone(comparisonUrl);
      s.http.expectNone(createUrl);
    },
  );

  it('puts both compact summaries before the detailed cards and names the first stop time', async () => {
    const s = await setup();
    await s.enable(false, true);
    await s.fill();
    (await requestComparison(s)).flush(JSON.stringify(comparisonExample()));
    await s.render();

    const compact = s.root.querySelector('.mobile-comparison-summaries');
    expect(compact?.compareDocumentPosition(s.root.querySelector('.cards')!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(Array.from(compact?.querySelectorAll('h4') ?? [], (heading) => heading.textContent?.trim())).toEqual([
      'Утренний прилёт, 09:00',
      'Вечерний прилёт, 20:00',
    ]);

    const values = (selector: string) =>
      Array.from(s.root.querySelectorAll(selector), (summary) =>
        Array.from(summary.querySelectorAll('dd'), (entry) => entry.textContent?.trim().replace(/\s+/g, ' ')),
      );
    const expected = [
      ['30 000 ₽ за всю группу', 'Первая точка в 14:20'],
      ['24 000 ₽ за всю группу', 'Прогулки в плане нет'],
    ];
    expect(values('.mobile-comparison-summaries dl')).toEqual(expected);
    expect(values('.cards article > h3 + .card-comparison-summary dl')).toEqual(expected);
  });

  it('calculates independent trip estimates and compares them only after both options are complete', async () => {
    const s = await setup();
    await s.enable(false, true);
    await s.fill();
    (await requestComparison(s)).flush(JSON.stringify(comparisonExample()));
    await s.render();

    const calculator = s.root.querySelector<HTMLDetailsElement>('[data-comparison-expenses]');
    expect(calculator).not.toBeNull();
    calculator!.open = true;
    const rows = Array.from(calculator!.querySelectorAll('[data-expense-option]'));
    const totals = () =>
      rows.map((row) => row.querySelector('[data-expense-total]')?.textContent?.replace(/\s+/g, ' '));
    const difference = () => calculator!.querySelector('[data-expense-difference]')?.textContent?.replace(/\s+/g, ' ');
    async function enter(index: number, kind: string, value: string) {
      const field = rows[index].querySelector<HTMLInputElement>(`[data-expense="${kind}"]`)!;
      field.value = value;
      field.dispatchEvent(new Event('input', { bubbles: true }));
      await s.render();
      return field;
    }

    expect(difference()).toBeUndefined();
    await enter(0, 'meals', '4 100,10');
    expect(totals()[0]).toContain('Учтено 34 100,10 ₽');
    expect(difference()).toBeUndefined();
    await enter(0, 'transfers', '0');
    await enter(1, 'meals', '8 000');
    const field = await enter(1, 'transfers', '-1');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(totals()[1]).toContain('Учтено 32 000 ₽');
    expect(difference()).toBeUndefined();

    await enter(1, 'transfers', '3 000,2');
    expect(field.getAttribute('aria-invalid')).not.toBe('true');
    expect(totals()[0]).toContain('Оценка поездки 34 100,10 ₽');
    expect(totals()[1]).toContain('Оценка поездки 35 000,20 ₽');
    expect(difference()).toContain('Утренний прилёт, 09:00 · по оценке дешевле на 900,10 ₽');
    await enter(1, 'transfers', '2 100.10');
    expect(difference()).toContain('Оценки поездок совпадают');
    s.http.expectNone(comparisonUrl);
    s.http.expectNone(createUrl);

    (await requestComparison(s)).flush(JSON.stringify(comparisonExample()));
    await s.render();
    expect(s.root.querySelector<HTMLInputElement>('[data-expense="meals"]')?.value).toBe('');
    expect(s.root.querySelector('[data-expense-difference]')).toBeNull();
  });

  it.each(['unknown mandatory fee', 'mixed currency'])('keeps entered sums partial with %s', async (scenario) => {
    const s = await setup();
    await s.enable(false, true);
    await s.fill();
    const sample = comparisonExample();
    const price = sample.items[1].preview.option.price;
    price.flightAndStayComplete = false;
    if (scenario === 'unknown mandatory fee') {
      price.components.push({ kind: 'unknownMandatory', component: 'localFee', amount: null, currency: null });
    } else {
      price.components[1].currency = 'EUR';
      price.knownSubtotal = '12000.00';
    }
    (await requestComparison(s)).flush(JSON.stringify(sample));
    await s.render();

    const calculator = s.root.querySelector<HTMLDetailsElement>('[data-comparison-expenses]')!;
    calculator.open = true;
    for (const field of calculator.querySelectorAll<HTMLInputElement>('[data-expense]')) {
      field.value = '100';
      field.dispatchEvent(new Event('input', { bubbles: true }));
      await s.render();
    }
    const late = calculator.querySelectorAll('[data-expense-total]')[1].textContent?.replace(/\s+/g, ' ');
    expect(late).toContain(scenario === 'unknown mandatory fee' ? 'Учтено 24 200 ₽' : 'Учтено 12 200 ₽ + 12 000 €');
    expect(calculator.querySelector('[data-expense-difference]')).toBeNull();
  });

  it('saves and replays the original evening selection with only its normalized expense estimates', async () => {
    const s = await setup();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    await s.enable(false, true);
    await s.fill();
    const req = await requestComparison(s);
    expect(req.request.body).toEqual({ brief });
    const sample = comparisonExample(),
      evening = sample.items[1].selection;
    req.flush(JSON.stringify(sample));
    await s.render();
    const [earlyMeals, meals] = s.root.querySelectorAll<HTMLInputElement>('[data-expense="meals"]');
    const transfers = s.root.querySelectorAll<HTMLInputElement>('[data-expense="transfers"]')[1];
    earlyMeals.value = '5000';
    earlyMeals.dispatchEvent(new Event('input', { bubbles: true }));
    meals.value = '4 500,2';
    meals.dispatchEvent(new Event('input', { bubbles: true }));
    transfers.value = '-1';
    transfers.dispatchEvent(new Event('input', { bubbles: true }));
    await s.render();
    const radios = Array.from(s.root.querySelectorAll<HTMLInputElement>('input[name="trip-comparison-choice"]'));
    expect(
      radios.map((r) => s.root.querySelector('#' + r.getAttribute('aria-labelledby'))?.textContent?.trim()),
    ).toEqual(['Утренний прилёт, 09:00', 'Вечерний прилёт, 20:00']);
    const ids = Array.from(s.root.querySelectorAll('[id]'), (n) => n.id);
    expect(ids.length).toBe(new Set(ids).size);
    expect(radios.every((r) => !r.checked)).toBe(true);
    expect(s.root.querySelector<HTMLButtonElement>('#trip-option-save')?.disabled).toBe(true);
    radios[0].click();
    await s.render();
    radios[1].focus();
    radios[1].click();
    await s.render();
    expect(radios[1].checked).toBe(true);
    expect(radios[0].checked).toBe(false);
    expect(meals.value).toBe('4 500,2');
    expect(button(s, 'trip-option-save').disabled).toBe(true);
    transfers.value = '0';
    transfers.dispatchEvent(new Event('input', { bubbles: true }));
    await s.render();
    expect(button(s, 'trip-option-save').disabled).toBe(false);
    expect(s.root.textContent?.replace(/[\s\u00a0\u202f]/g, '')).toContain('6000');
    s.http.expectNone(createUrl);
    s.root.querySelector<HTMLButtonElement>('#trip-option-save')!.click();
    await s.render();
    const write = s.http.expectOne(createUrl);
    expect(write.request.body).toEqual({
      selectionToken: evening.selectionToken,
      expenseEstimates: { meals: '4500.20', transfers: '0.00' },
    });
    write.error(new ProgressEvent('error'));
    await s.render();
    s.root.querySelector<HTMLButtonElement>('#trip-option-retry')!.click();
    await s.render();
    const replay = s.http.expectOne(createUrl);
    expect(replay.request.body).toEqual(write.request.body);
    replay.flush(JSON.stringify({ tripId: evening.tripId }));
    await s.render();
    expect(navigate).toHaveBeenCalledExactlyOnceWith(['/trips', evening.tripId]);
    s.http.expectNone('/api/trips/option-comparison');
  });
  it('discards the entire comparison only after explicitly leaving an uncertain save', async () => {
    const s = await setup();
    await s.enable(false, true);
    await s.fill();
    const sample = comparisonExample();
    (await requestComparison(s)).flush(JSON.stringify(sample));
    await s.render();
    s.root.querySelectorAll<HTMLInputElement>('input[name="trip-comparison-choice"]')[1].click();
    await s.render();
    button(s, 'trip-option-save').click();
    await s.render();
    s.http.expectOne(createUrl).error(new ProgressEvent('error'));
    await s.render();
    expect(button(s, 'trip-option-compare').disabled).toBe(true);
    button(s, 'trip-option-check').click();
    await s.render();
    const pending = s.http.expectOne('/api/trips/' + sample.items[1].selection.tripId + '/saved-option');
    button(s, 'trip-option-abandon').click();
    await s.render();
    expect(pending.cancelled).toBe(true);
    expect(s.root.querySelector('#trip-option-save, #trip-compared-0, #trip-compared-1')).toBeNull();
    expect(button(s, 'trip-option-compare').disabled).toBe(false);
    s.http.expectNone(createUrl);
    s.http.expectNone(comparisonUrl);
  });
  it('requires an explicit choice when only one card fits', async () => {
    const s = await setup();
    await s.enable(false, true);
    await s.fill();
    const [item] = comparisonExample().items;
    item.preview.option.selectionReason = 'singleDisplayedMatch';
    (await requestComparison(s)).flush(JSON.stringify({ outcome: 'options', reasons: [], items: [item] }));
    await s.render();
    expect(s.root.querySelector('.mobile-comparison-summaries')).toBeNull();
    expect(s.root.querySelector('#trip-compared-0 .card-comparison-summary')).not.toBeNull();
    const radio = s.root.querySelector<HTMLInputElement>('input[name="trip-comparison-choice"]')!;
    expect(radio.checked).toBe(false);
    expect(button(s, 'trip-option-save').disabled).toBe(true);
    radio.click();
    await s.render();
    expect(button(s, 'trip-option-save').disabled).toBe(false);
    expect(s.root.querySelector('.difference')).toBeNull();
  });
  it.each([false, true])(
    'preserves both cards after rejection and disables tickets that expired on the server (%s)',
    async (expired) => {
      const s = await setup();
      await s.enable(false, true);
      await s.fill();
      const sample = comparisonExample();
      (await requestComparison(s)).flush(JSON.stringify(sample));
      await s.render();
      s.root.querySelectorAll<HTMLInputElement>('input[name="trip-comparison-choice"]')[1].click();
      await s.render();
      button(s, 'trip-option-save').click();
      await s.render();
      s.http.expectOne(createUrl).flush(JSON.stringify({ code: 'Trips.SelectionUnavailable' }), {
        status: 409,
        statusText: 'Conflict',
        headers: {
          Date: new Date(Date.parse(sample.items[0].selection.expiresAtUtc) + (expired ? 60000 : -60000)).toUTCString(),
        },
      });
      await s.render();
      const radios = s.root.querySelectorAll<HTMLInputElement>('input[name="trip-comparison-choice"]');
      expect(radios.length).toBe(2);
      expect(radios[1].checked).toBe(true);
      expect(button(s, 'trip-option-save').disabled).toBe(true);
      radios[0].click();
      await s.render();
      expect(button(s, 'trip-option-save').disabled).toBe(expired);
      s.http.expectNone(comparisonUrl);
    },
  );
  it('keeps the locally reviewed comparison readable if the save route is withdrawn', async () => {
    const s = await verifiedRules(true);
    (await requestComparison(s)).flush(JSON.stringify(comparisonExample()));
    await s.render();
    s.root.querySelectorAll<HTMLInputElement>('input[name="trip-comparison-choice"]')[1].click();
    await s.render();
    button(s, 'trip-option-save').click();
    await s.render();
    s.http.expectOne(createUrl).flush(JSON.stringify({ code: 'Trips.NotFound' }), {
      status: 404,
      statusText: 'Not Found',
    });
    await s.render();
    const radios = s.root.querySelectorAll<HTMLInputElement>('input[name="trip-comparison-choice"]');
    expect(radios).toHaveLength(2);
    expect(radios[1].checked).toBe(true);
    expect(button(s, 'trip-option-save').disabled).toBe(true);
    radios[0].click();
    await s.render();
    expect(button(s, 'trip-option-save').disabled).toBe(true);
    expect(button(s, 'trip-option-compare').disabled).toBe(false);
    s.http.expectNone(comparisonUrl);
    s.http.expectNone(createUrl);
  });
  it.each(['EUR budget', 'unknown fee', 'net room', 'mixed currency'])(
    'shows only comparable money for %s',
    async (scenario) => {
      const s = await setup();
      await s.enable(false, true);
      await s.fill();
      const sample = comparisonExample(),
        [first, last] = sample.items.map((i) => i.preview.option.price);
      if (scenario === 'EUR budget') {
        s.page.patchBrief('currency', 'EUR');
        s.page.patchBrief('totalBudget', '1.00');
        for (const price of [first, last]) {
          price.currency = 'EUR';
          price.knownSubtotal = '0.00';
          price.flightAndStayComplete = false;
          price.budgetStatus = 'indeterminate';
        }
      } else {
        first.flightAndStayComplete = false;
        if (scenario === 'unknown fee')
          first.components.push({ kind: 'unknownMandatory', component: 'localFee', amount: null, currency: null });
        else if (scenario === 'net room') {
          first.components[1].kind = 'supplierNet';
          first.knownSubtotal = '18000.00';
        } else {
          first.components[1].currency = 'EUR';
          first.knownSubtotal = '18000.00';
        }
      }
      await s.render();
      (await requestComparison(s)).flush(JSON.stringify(sample));
      await s.render();
      expect(s.root.querySelectorAll('input[name="trip-comparison-choice"]').length).toBe(2);
      const cardPrice = s.root
        .querySelector('#trip-compared-0 .card-comparison-summary dd')
        ?.textContent?.trim()
        .replace(/\s+/g, ' ');
      if (scenario === 'EUR budget') {
        expect(cardPrice).toBe('30 000 ₽ за всю группу');
        expect(s.root.querySelector('.difference')?.textContent?.replace(/\s/g, '')).toContain('6000');
        expect(s.root.querySelector('[data-option-budget]')?.textContent).toContain('без пересчёта валют нельзя');
      } else {
        expect(cardPrice).toBe(
          scenario === 'mixed currency' ? '18 000 ₽ + 12 000 € за всю группу' : 'Полная цена неизвестна',
        );
        expect(s.root.querySelector('.difference')).toBeNull();
      }
    },
  );
  it('keeps only the currently reviewed comparison and explains zero matches', async () => {
    const s = await verifiedRules(true);
    const req = await requestComparison(s);
    expect(req.request.body).toEqual({ brief });
    req.flush(JSON.stringify({ outcome: 'noMatch', reasons: ['budgetExceeded'], items: [] }));
    await s.render();
    expect(s.root.textContent).toContain('Известные обязательные расходы превышают указанный бюджет.');
    expect(s.root.querySelector('#trip-option-save')).toBeNull();
    const stale = await requestComparison(s);
    s.page.patchBrief('adults', 1);
    await s.render();
    expect(stale.cancelled).toBe(true);
    expect(button(s, 'trip-option-compare').disabled).toBe(true);
    s.http.expectNone(createUrl);
  });
  it.each(['hotel', 'departure'])(
    'names cards sharing an arrival by their differing %s and keeps a choice through a title edit',
    async (difference) => {
      const s = await setup();
      await s.enable(false, true);
      await s.fill();
      const sample = comparisonExample(),
        first = sample.items[0].preview.option,
        last = sample.items[1].preview.option;
      last.flight.outbound = structuredClone(first.flight.outbound);
      last.hotel.name = difference === 'hotel' ? 'Дом у канала' : first.hotel.name;
      last.hotel.id = difference === 'hotel' ? 'H2' : first.hotel.id;
      if (difference === 'departure') last.flight.outbound.departsAt = '2026-10-28T07:00:00+03:00';
      const req = await requestComparison(s);
      req.flush(JSON.stringify(sample));
      await s.render();
      expect(s.root.querySelector('#trip-compared-0-title')?.textContent).toContain(
        difference === 'hotel' ? first.hotel.name : '07:30',
      );
      expect(s.root.querySelector('#trip-compared-1-title')?.textContent).toContain(
        difference === 'hotel' ? last.hotel.name : '07:00',
      );
      s.root.querySelectorAll<HTMLInputElement>('input[name="trip-comparison-choice"]')[1].click();
      await s.render();
      s.page.title('Моя поездка');
      await s.render();
      button(s, 'trip-option-save').click();
      await s.render();
      expect(s.http.expectOne(createUrl).request.body).toEqual({
        selectionToken: sample.items[1].selection.selectionToken,
        title: 'Моя поездка',
      });
    },
  );
  it('sends the visible unapplied brief once, renders the private result and preserves the ordinary create action', async () => {
    const s = await setup();
    expect(s.action()).toBeNull();
    await s.enable();
    expect(s.root.querySelector('#trip-option-example')?.textContent).toContain('27 октября 2026');
    expect(s.root.querySelector('#trip-option-example time')?.getAttribute('datetime')).toBe(discovery.asOfUtc);
    const apply = vi.spyOn(s.page, 'applyBrief'),
      save = vi.spyOn(s.page.state, 'save'),
      create = vi.spyOn(s.page.state, 'create').mockResolvedValue();
    await s.fill();
    const foundation = structuredClone(s.page.state.buffer());
    expect(foundation?.title).toBe('');
    expect(foundation?.brief.startDate).toBe('');
    expect(s.action()!.type).toBe('button');
    expect(s.action()!.tabIndex).toBe(0);
    s.action()!.focus();
    expect(document.activeElement).toBe(s.action());
    const req = await s.send();
    expect(req.request.method).toBe('POST');
    expect(req.request.headers.get('X-Trips-Option-Save')).toBe('1');
    expect(req.request.body).toEqual({ brief });
    expect(req.request.cache).toBe('no-store');
    expect(req.request.headers.get('Authorization')).toBe('Bearer access');
    s.action()!.click();
    s.http.expectNone(url);
    req.flush(JSON.stringify(success));
    await s.render();
    const result = s.result()!;
    expect(s.root.querySelector('#trip-option-save')).toBeNull();
    expect(result.querySelector('[data-option-flight]')?.textContent).toContain('RT1');
    expect(result.querySelector('[data-option-hotel]')?.textContent).toContain('2 ночи');
    expect(result.querySelectorAll('time[datetime$="+03:00"]')).toHaveLength(6);
    expect(result.querySelector('[data-option-stop]')?.textContent).toContain('spb-general-staff');
    expect(result.textContent).toContain('Часы доступа неизвестны');
    expect(result.querySelector('[data-option-window]')?.textContent).toContain('14:20–17:40');
    expect(result.textContent).toMatch(/30\s000\s₽/);
    expect(result.textContent).toContain('сумма неизвестна');
    expect(result.textContent).toContain('Итоговая стоимость поездки неизвестна');
    expect(result.querySelector('a')?.getAttribute('href')).toBe(release.offer);
    expect(s.page.state.buffer()).toEqual(foundation);
    expect(s.page.briefDraft()).toEqual(brief);
    expect(apply).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(s.api.create).not.toHaveBeenCalled();
    expect(s.api.replace).not.toHaveBeenCalled();
    s.http.verify();
    s.page.title('Петербург');
    await s.render();
    expect(s.result()).toBeNull();
    s.root.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    await s.render();
    expect(apply).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledTimes(1);
  });
  it('preserves the manual form after disabled discovery; a 401 expires the matching owner session', async () => {
    const s = await setup();
    s.availability.flush('', { status: 404, statusText: 'Not Found' });
    await s.render();
    expect(s.action()).toBeNull();
    expect(s.root.querySelector('button[type=submit]')).not.toBeNull();
    await s.page.newPlan();
    await s.render();
    s.http.expectOne(url + '/availability').flush('', { status: 401, statusText: 'Unauthorized' });
    await s.render();
    expect(s.auth.deny).toHaveBeenCalledWith(0);
    expect(s.action()).toBeNull();
  });
  it('shows the known whole-party RUB total when the budget is 1 EUR, without a zero euro price or affordability claim', async () => {
    const s = await setup();
    await s.enable();
    await s.fill();
    s.page.patchBrief('currency', 'EUR');
    s.page.patchBrief('totalBudget', '1');
    await s.render();
    const req = await s.send();
    expect(req.request.body.brief).toMatchObject({ currency: 'EUR', totalBudget: '1' });
    const price = {
      ...option.price,
      currency: 'EUR',
      knownSubtotal: '0.00',
      budgetStatus: 'indeterminate',
      components: [
        ...option.price.components.slice(0, 2),
        { kind: 'included', component: 'includedTax', amount: '1200.00', currency: 'RUB' },
      ],
    };
    req.flush(JSON.stringify({ ...success, option: { ...option, price } }));
    await s.render();
    const card = s.result()!;
    expect(card.querySelector('[data-option-subtotal] [data-currency=RUB]')?.textContent).toMatch(/30\s000\s₽/);
    expect(card.querySelector('[data-option-subtotal] [data-currency=EUR]')).toBeNull();
    expect(card.querySelector('[data-option-budget]')?.textContent).toMatch(/1\s€ без пересчёта валют нельзя/);
    expect(card.textContent).not.toMatch(/укладывается в бюджет|Полная цена перелёта и гостиницы неизвестна/);
    expect(card.textContent).toContain('Итоговая стоимость поездки неизвестна');
  });
  it('groups mandatory prices in their original currencies and excludes supplier-only amounts, included tax and unknown fees', async () => {
    const s = await setup();
    await s.enable();
    await s.fill();
    s.page.patchBrief('totalBudget', '20000.00');
    await s.render();
    const price = {
      ...option.price,
      knownSubtotal: '18000.00',
      budgetStatus: 'indeterminate',
      components: [
        option.price.components[0],
        { kind: 'travelerMandatory', component: 'hotelBase', amount: '118.99', currency: 'EUR' },
        { kind: 'travelerMandatory', component: 'localFee', amount: '1.02', currency: 'EUR' },
        { kind: 'supplierNet', component: 'hotelBase', amount: '95.00', currency: 'USD' },
        { kind: 'included', component: 'includedTax', amount: '12.00', currency: 'EUR' },
        option.price.components[2],
      ],
    };
    (await s.send()).flush(JSON.stringify({ ...success, option: { ...option, price } }));
    await s.render();
    const card = s.result()!;
    const amounts = card.querySelector('[data-option-subtotal]')!;
    expect(amounts.querySelector('[data-currency=RUB]')?.textContent).toMatch(/18\s000\s₽/);
    expect(amounts.querySelector('[data-currency=EUR]')?.textContent).toMatch(/120,01\s€/);
    expect(amounts.querySelector('[data-currency=USD]')).toBeNull();
    expect(card.textContent).toContain('Полная цена перелёта и гостиницы неизвестна');
    expect(card.querySelector('[data-option-budget]')?.textContent).toContain('без пересчёта валют нельзя');
    expect(card.querySelector('[data-price-component=localFee]:last-child')?.textContent).toContain('сумма неизвестна');
  });
  it('distinguishes a genuine zero traveler price from the absence of comparable amounts', async () => {
    const s = await setup();
    await s.enable();
    await s.fill();
    s.page.patchBrief('totalBudget', '100');
    await s.render();
    const net = { kind: 'supplierNet', component: 'hotelBase', amount: '5000.00', currency: 'RUB' };
    const price = {
      ...option.price,
      knownSubtotal: '0.00',
      budgetStatus: 'indeterminate',
      components: [net, option.price.components[2]],
    };
    (await s.send()).flush(JSON.stringify({ ...success, option: { ...option, price } }));
    await s.render();
    let card = s.result()!;
    expect(card.querySelector('[data-option-subtotal]')?.textContent).toContain('Нет известных обязательных сумм');
    expect(card.querySelector('[data-option-subtotal] [data-currency]')).toBeNull();
    expect(card.querySelector('[data-option-budget]')?.textContent).not.toMatch(/укладывается|пересчёта валют/);
    const zero = { kind: 'travelerMandatory', component: 'flightBase', amount: '0.00', currency: 'RUB' };
    (await s.send()).flush(
      JSON.stringify({
        ...success,
        option: { ...option, price: { ...price, components: [zero, ...price.components] } },
      }),
    );
    await s.render();
    card = s.result()!;
    expect(card.querySelector('[data-option-subtotal] [data-currency=RUB]')?.textContent).toMatch(/0\s₽/);
    expect(card.textContent).toContain('Полная цена перелёта и гостиницы неизвестна');
    expect(card.querySelector('[data-option-budget]')?.textContent).toContain('Для проверки бюджета нужны');
  });
  it('discloses the unknown same-currency fee at a budget equal to the known subtotal', async () => {
    const s = await setup();
    await s.enable();
    await s.fill();
    s.page.patchBrief('totalBudget', '30000');
    await s.render();
    (await s.send()).flush(
      JSON.stringify({ ...success, option: { ...option, price: { ...option.price, budgetStatus: 'indeterminate' } } }),
    );
    await s.render();
    const card = s.result()!;
    expect(card.querySelector('[data-option-subtotal] [data-currency=RUB]')?.textContent).toMatch(/30\s000\s₽/);
    expect(card.querySelector('[data-price-component=localFee]')?.textContent).toContain('сумма неизвестна');
    expect(card.querySelector('[data-option-budget]')?.textContent).toContain('Для проверки бюджета нужны');
    expect(card.querySelector('[data-option-budget]')?.textContent).not.toMatch(/укладывается|пересчёта валют/);
  });
  it('shows a confirmed foreign zero without requiring a rate for comparing known expenses', async () => {
    const s = await setup();
    await s.enable();
    await s.fill();
    s.page.patchBrief('totalBudget', '18000');
    await s.render();
    const price = {
      ...option.price,
      knownSubtotal: '18000.00',
      budgetStatus: 'indeterminate',
      components: [
        option.price.components[0],
        { kind: 'travelerMandatory', component: 'hotelBase', amount: '0.00', currency: 'EUR' },
      ],
    };
    (await s.send()).flush(JSON.stringify({ ...success, option: { ...option, price } }));
    await s.render();
    const card = s.result()!;
    const amounts = card.querySelector('[data-option-subtotal]')!;
    expect(amounts.querySelector('[data-currency=RUB]')?.textContent).toMatch(/18\s000\s₽/);
    expect(amounts.querySelector('[data-currency=EUR]')?.textContent).toMatch(/0\s€/);
    expect(card.querySelector('[data-option-budget]')?.textContent).not.toContain('без пересчёта валют нельзя');
    expect(card.querySelector('[data-option-budget]')?.textContent).toContain('Для проверки бюджета нужны');
    expect(card.textContent).not.toContain('Полная цена перелёта и гостиницы неизвестна');
  });
  it('asks for a departure city, decodes no-match reasons and rejects an answer with a different reference date', async () => {
    const s = await setup();
    await s.enable();
    s.action()!.click();
    await s.render();
    expect(s.root.textContent).toContain('Укажите город отправления');
    s.http.expectNone(url);
    await s.fill();
    (await s.send()).flush(
      JSON.stringify({ ...common, outcome: 'noMatch', option: null, reasons: ['hotelUnavailable'] }),
    );
    await s.render();
    expect(s.result()?.textContent).toContain('нет номера для всей группы');
    (await s.send()).flush(JSON.stringify({ ...success, asOfUtc: '2026-10-28T12:00:00Z' }));
    await s.render();
    expect(s.result()).toBeNull();
    expect(s.root.textContent).toContain('не соответствует данным примера');
  });
  it('explains every unsupported field in the reported order without displaying a trip option', async () => {
    const s = await setup();
    await s.enable();
    await s.fill();
    s.page.patchBrief('originId', 'kaliningrad');
    s.page.patchBrief('endDate', brief.startDate);
    s.page.patchBrief('adults', 3);
    await s.render();
    const req = await s.send();
    expect(req.request.body.brief).toMatchObject({ originId: 'kaliningrad', endDate: brief.startDate, adults: 3 });
    req.flush(
      JSON.stringify({
        ...common,
        outcome: 'unsupported',
        option: null,
        reasons: ['directionUnsupported', 'dateRangeUnsupported', 'groupUnsupported'],
      }),
    );
    await s.render();
    const card = s.result()!;
    expect(card.querySelector('h3')?.textContent?.trim()).toBe('Параметры вне исторического примера');
    expect(Array.from(card.querySelectorAll('li'), (row) => row.textContent.trim())).toEqual([
      'Пример доступен для поездки из Москвы в Санкт-Петербург и обратно.',
      'Для примера выберите два или три календарных дня с одной или двумя ночами.',
      'В одной комнате примера могут разместиться один или два взрослых.',
    ]);
    expect(
      card.querySelector('[data-option-flight], [data-option-hotel], [data-option-day], [data-option-subtotal]'),
    ).toBeNull();
  });
  it.each(['edit', 'owner', 'logout', 'saved plan'] as const)('discards the late response after %s', async (kind) => {
    const s = await setup();
    await s.enable();
    await s.fill();
    const req = await s.send();
    if (kind === 'edit') s.page.patchBrief('endDate', '2026-10-29');
    if (kind === 'owner') s.auth.status.set({ kind: 'authenticated', userId: 'owner-b' });
    if (kind === 'logout') void s.page.logout();
    if (kind === 'saved plan') s.params.next(convertToParamMap({ id: tripsExample.tripId }));
    // Flush before the UI cancellation effect runs, just as a late completion may race with rendering.
    if (!req.cancelled) req.flush(JSON.stringify(success));
    await s.render();
    expect(s.result()).toBeNull();
    expect(s.api.create).not.toHaveBeenCalled();
    if (kind !== 'edit') expect(s.action()).toBeNull();
    else {
      const response = await s.send();
      expect(response.request.body.brief.endDate).toBe('2026-10-29');
      response.flush(
        JSON.stringify({ ...common, outcome: 'unsupported', option: null, reasons: ['dateRangeUnsupported'] }),
      );
      await s.render();
      expect(s.result()?.textContent).toContain('с одной или двумя ночами');
    }
  });
});
type Scene = Awaited<ReturnType<typeof setup>>;
const button = (s: Scene, id: string) => s.root.querySelector<HTMLButtonElement>('#' + id)!;
const localUrl = '/api/trips/rule-based-brief/candidate';
const phrase =
  'Из Москвы в Питер с 28 по 30 октября 2026 года, двое взрослых. Хочется посмотреть архитектуру, гулять в спокойном темпе';
const missing = { state: 'missing', value: null, evidence: [], alternatives: [] };
function extracted(value: unknown, source: string, quote: string) {
  const start = source.indexOf(quote);
  return { state: 'extracted', value, evidence: [{ start, end: start + quote.length }], alternatives: [] };
}
async function parseLocal(s: Scene, source: string) {
  if (!s.page.rules()!.active()) button(s, 'trip-rules-mode').click();
  await s.render();
  const input = s.root.querySelector<HTMLTextAreaElement>('#trip-rules-text')!;
  input.value = source;
  input.dispatchEvent(new Event('input'));
  await s.render();
  s.http.expectNone(localUrl);
  button(s, 'trip-rules-parse').click();
  button(s, 'trip-rules-parse').click();
  await s.render();
  const req = s.http.expectOne(localUrl);
  const { requestId } = req.request.body;
  expect(req.request.body).toEqual({ requestId, rulesVersion: 1, text: source });
  expect(req.request.transferCache).toBe(false);
  expect(req.request.cache).toBe('no-store');
  expect(req.request.params.keys()).toEqual([]);
  expect(req.request.headers.get('Authorization')).toBe('Bearer access');
  return {
    req,
    answer: async (overrides: Record<string, unknown>, issues: unknown[] = []) => {
      req.flush(
        JSON.stringify({
          requestId,
          rulesVersion: 1,
          fields: { ...Object.fromEntries(tripRulesSlots.map((key) => [key, missing])), ...overrides },
          issues,
        }),
      );
      await s.render();
    },
  };
}
function historicalFields() {
  return Object.fromEntries(
    tripRulesSlots.map((key, index) => [
      key,
      extracted(
        brief[key],
        phrase,
        [
          'Москвы',
          'Питер',
          'с 28 по 30 октября 2026 года',
          'с 28 по 30 октября 2026 года',
          'двое взрослых',
          'архитектуру',
          'спокойном',
        ][index],
      ),
    ]),
  );
}
function choose(s: Scene, row: string, choice: string) {
  s.root.querySelector<HTMLButtonElement>(`[data-rule-row="${row}"] [data-choice="${choice}"]`)!.click();
}
async function verifiedRules(comparison = false) {
  const s = await setup();
  await s.enable(true, comparison);
  const request = await parseLocal(s, phrase);
  await request.answer(historicalFields());
  expect(s.action()?.disabled).toBe(true);
  expect(s.root.querySelector('[data-choice][aria-pressed=true]')).toBeNull();
  button(s, 'trip-rules-use-all').click();
  await s.render();
  button(s, 'trip-rules-confirm').click();
  await s.render();
  expect(s.page.briefDraft()).toEqual(brief);
  expect(s.root.textContent).not.toContain(phrase);
  expect(s.root.querySelector<HTMLTextAreaElement>('#trip-rules-text')?.value).toBe('');
  expect(s.root.querySelector('#trip-rules-review')).toBeNull();
  expect(s.action()?.disabled).toBe(false);
  s.http.expectNone(url);
  s.http.expectNone(createUrl);
  s.http.expectNone('/api/trips/brief-candidate');
  return s;
}
describe('Local rules on the new trip form', () => {
  it('clarifies one trip, ignores unrecognised answers and compares only after explicit confirmation', async () => {
    const s = await setup();
    await s.enable(true, true);
    const question = () => s.root.querySelector('#trip-rules-question')?.textContent;
    const source = 'В Питер на выходные';
    const city = extracted('saint-petersburg', source, 'Питер');
    const weekend = { ...extracted(null, source, 'на выходные'), state: 'unsupported' };
    await (await parseLocal(s, source)).answer({ destinationId: city, startDate: weekend, endDate: weekend }, [
      { code: 'unsupportedDateExpression', slots: ['startDate', 'endDate'], evidence: weekend.evidence },
    ]);
    expect(question()).toContain('Откуда');
    const bare = { ...extracted(null, 'Москва', 'Москва'), state: 'unsupported' };
    await (await parseLocal(s, 'Москва')).answer({ destinationId: bare }, [
      { code: 'unsupportedDestination', slots: ['destinationId'], evidence: bare.evidence },
    ]);
    expect(question()).toContain('Когда');
    choose(s, 'originId', 'phrase');
    await s.render();
    button(s, 'trip-rules-transfer').click();
    await s.render();
    expect(s.page.briefDraft()?.originId).toBe('moscow');
    await (await parseLocal(s, 'Пока не знаю')).answer({});
    expect(question()).toContain('Когда');
    const dates = 'с 28 по 30 октября 2026';
    await (await parseLocal(s, dates)).answer({
      startDate: extracted(brief.startDate, dates, dates),
      endDate: extracted(brief.endDate, dates, dates),
    });
    expect(question()).toContain('выходные');
    expect(s.root.querySelector('#trip-condition-conflict')?.textContent).toMatch(/среда.*пятница/);
    button(s, 'trip-rules-use-all').click();
    await s.render();
    expect(s.root.querySelector('[data-rule-row=dates] [aria-pressed=true]')).toBeNull();
    expect(button(s, 'trip-rules-confirm').disabled).toBe(true);
    s.page.rules()?.transfer(true);
    s.page.optionPreview()?.select(true);
    s.http.expectNone(comparisonUrl);
    expect(s.page.briefDraft()?.startDate).toBe('');
    button(s, 'trip-condition-release').click();
    await s.render();
    expect(question()).toContain('Сколько взрослых');
    button(s, 'trip-rules-use-all').click();
    await s.render();
    expect(button(s, 'trip-rules-confirm').disabled).toBe(true);
    await (await parseLocal(s, '2')).answer({});
    expect(s.root.querySelector('[data-rule-row=destinationId]')?.textContent).toContain('Питер');
    expect(s.root.querySelector('[data-rule-row=dates]')?.textContent).toContain(dates);
    expect(s.root.querySelector('#trip-condition-conflict')).toBeNull();
    button(s, 'trip-rules-use-all').click();
    await s.render();
    expect(button(s, 'trip-option-compare').disabled).toBe(true);
    button(s, 'trip-rules-confirm').click();
    await s.render();
    s.http.expectNone(comparisonUrl);
    const compare = await requestComparison(s);
    expect(compare.request.body).toEqual({ brief: { ...brief, interests: [], pace: 'balanced' } });
    expect(s.page.rules()?.unsaved()).toBe(false);
    s.http.expectNone(url);
    s.http.expectNone(createUrl);
    expect(s.api.create).not.toHaveBeenCalled();
    s.http.verify();
  });

  it('offers the discovered weekend explicitly and compares exactly the confirmed pair', async () => {
    const s = await setup();
    const dates = { startDate: '2026-10-31', endDate: '2026-11-01' };
    await s.enable(true, true, dates);
    const start = 'Хочу в Питер на выходные';
    const blocked = { ...extracted(null, start, 'выходные'), state: 'unsupported' };
    await (await parseLocal(s, start)).answer(
      {
        destinationId: extracted('saint-petersburg', start, 'Питер'),
        startDate: blocked,
        endDate: blocked,
      },
      [{ code: 'unsupportedDateExpression', slots: ['startDate', 'endDate'], evidence: blocked.evidence }],
    );
    const flow = s.page.rules();
    if (!flow) throw Error('Review missing');
    flow.answer('originId', { originId: 'moscow' });
    await s.render();
    expect(s.page.briefDraft()?.startDate).toBe('');
    expect(button(s, 'trip-rules-weekend').textContent).toMatch(/31 октября.*1 ноября.*2026/);
    expect(s.root.querySelector('#trip-option-example')?.textContent).toContain('31 октября');
    button(s, 'trip-rules-weekend').click();
    await s.render();
    expect(flow.weekendRequested()).toBe(true);
    expect(flow.conflict()).toBeUndefined();
    expect(s.page.briefDraft()?.startDate).toBe('');
    expect(button(s, 'trip-rules-confirm').disabled).toBe(true);
    flow.answer('adults', { adults: 2 });
    flow.useAll();
    await s.render();
    button(s, 'trip-rules-confirm').click();
    await s.render();
    expect(flow.weekendRequested()).toBe(true);
    expect(s.page.briefDraft()).toMatchObject(dates);
    s.http.expectNone(comparisonUrl);
    const compare = await requestComparison(s);
    expect(compare.request.body).toEqual({ brief: { ...brief, ...dates, interests: [], pace: 'balanced' } });
    s.http.verify();
  });

  it.each([
    { enabled: false, dates: {} },
    { enabled: true, dates: { startDate: '2026-10-31', endDate: '2026-11-01', asOfUtc: '2026-10-26T12:00:00Z' } },
    { enabled: true, dates: { startDate: '2026-10-30', endDate: '2026-10-31' } },
    { enabled: true, dates: { startDate: '2026-10-31', endDate: '2026-11-01' }, monthly: true },
  ])('does not advertise a mismatched or unavailable weekend %j', async ({ enabled, dates, monthly }) => {
    const s = await setup();
    await s.enable(true, enabled, dates);
    const start = monthly ? 'На выходные в декабре' : 'На выходные';
    await (await parseLocal(s, start)).answer({});
    s.page.rules()?.answer('originId', { originId: 'moscow' });
    s.page.rules()?.answer('destinationId', { destinationId: 'saint-petersburg' });
    await s.render();
    expect(s.root.querySelector('#trip-rules-question')?.textContent).toContain('Когда');
    expect(s.root.querySelector('#trip-rules-weekend')).toBeNull();
    expect(s.root.querySelector('.prompt')?.textContent).not.toContain('Взять даты примера');
    s.http.verify();
  });

  it('keeps a weekend across quick choices, transfer, confirmation, and incompatible manual edits', async () => {
    const s = await setup();
    await s.enable(true, true);
    const start = 'Хочу в Питер на выходные';
    const blocked = { ...extracted(null, start, 'выходные'), state: 'unsupported' };
    await (await parseLocal(s, start)).answer(
      {
        destinationId: extracted('saint-petersburg', start, 'Питер'),
        startDate: blocked,
        endDate: blocked,
      },
      [{ code: 'unsupportedDateExpression', slots: ['startDate', 'endDate'], evidence: blocked.evidence }],
    );
    const flow = s.page.rules();
    if (!flow) throw Error('Review missing');
    flow.answer('originId', { originId: 'moscow' });
    await s.render();
    expect(s.root.querySelector('#trip-rules-weekend')).toBeNull();
    flow.answer('dates', { startDate: brief.startDate, endDate: brief.endDate });
    await s.render();
    expect(flow.conflict()?.condition.kind).toBe('weekend');
    flow.transfer(false);
    await s.render();
    expect(s.page.briefDraft()?.originId).toBe('moscow');
    expect(s.page.briefDraft()?.startDate).toBe('');
    expect(flow.conflict()?.condition.kind).toBe('weekend');
    flow.answer('dates', { startDate: '2026-10-31', endDate: '2026-11-01' });
    flow.answer('adults', { adults: 2 });
    await s.render();
    expect(flow.conflict()).toBeUndefined();
    flow.transfer(false);
    await s.render();
    flow.transfer(true);
    await s.render();
    expect(button(s, 'trip-option-compare').disabled).toBe(false);
    expect(flow.conditions().map((c) => c.kind)).toEqual(['weekend']);
    s.page.patchBrief('startDate', brief.startDate);
    s.page.patchBrief('endDate', brief.endDate);
    await s.render();
    expect(flow.conflict()?.condition.kind).toBe('weekend');
    expect(button(s, 'trip-rules-reconfirm').disabled).toBe(true);
    flow.reconfirm();
    s.page.optionPreview()?.select(true);
    s.http.expectNone(comparisonUrl);
    expect(flow.allowed()).toBe(false);
    flow.changeMode(true);
    expect(flow.conditions()).toEqual([]);
    s.http.verify();
  });

  it('revises incompatible weekday dates without removing the weekend', async () => {
    const s = await setup();
    await s.enable(true, true);
    await (await parseLocal(s, phrase)).answer(historicalFields());
    const weekend = 'Хочу на выходные';
    const blocked = { ...extracted(null, weekend, 'выходные'), state: 'unsupported' };
    await (await parseLocal(s, weekend)).answer({ startDate: blocked, endDate: blocked }, [
      { code: 'unsupportedDateExpression', slots: ['startDate', 'endDate'], evidence: blocked.evidence },
    ]);
    const flow = s.page.rules();
    expect(flow?.conflict()?.message).toContain('среда');
    button(s, 'trip-condition-revise').click();
    await s.render();
    expect(flow?.weekendRequested()).toBe(true);
    expect(button(s, 'trip-rules-confirm').disabled).toBe(true);
    const dates = 'с 31 октября 2026 по 1 ноября 2026';
    await (await parseLocal(s, dates)).answer({
      startDate: extracted('2026-10-31', dates, '31 октября 2026'),
      endDate: extracted('2026-11-01', dates, '1 ноября 2026'),
    });
    flow?.useAll();
    await s.render();
    expect(flow?.canConfirm()).toBe(true);
    expect(flow?.weekendRequested()).toBe(true);
    expect(flow?.conflict()).toBeUndefined();
    s.http.verify();
  });

  it('preserves each uncheckable wish until its own decision and clears on owner change', async () => {
    const s = await setup();
    await s.enable(true, true);
    const text = 'С ребёнком. Только прямой рейс, не хочу много ходить';
    const child = { ...extracted(null, text, 'ребёнком'), state: 'unsupported' };
    await (await parseLocal(s, text)).answer({ adults: child }, [
      { code: 'unsupportedChildren', slots: ['adults'], evidence: child.evidence },
    ]);
    await (await parseLocal(s, phrase)).answer(historicalFields());
    const flow = s.page.rules();
    if (!flow) throw Error('Review missing');
    const original = flow.conflict()?.condition;
    if (!original) throw Error('Missing conflict');
    flow.useAll();
    flow.transfer(false);
    await s.render();
    expect(s.page.briefDraft()?.adults).toBe(1);
    expect(flow.conditions()).toHaveLength(3);
    button(s, 'trip-condition-release').click();
    await s.render();
    flow.release(original);
    expect(flow.conditions()).toHaveLength(2);
    expect(flow.canConfirm()).toBe(false);
    expect(button(s, 'trip-option-compare').disabled).toBe(true);
    const req = await parseLocal(s, 'без пересадок');
    s.auth.status.set({ kind: 'authenticated', userId: 'owner-b' });
    await s.render();
    expect(req.req.cancelled).toBe(true);
    expect(flow.conditions()).toEqual([]);
    expect(flow.review()).toBeNull();
    s.http.expectNone(comparisonUrl);
    s.http.expectNone(createUrl);
  });

  it('does not silently waive a numeric ceiling with no currency, even on a previously confirmed brief', async () => {
    const s = await verifiedRules(true);
    const flow = s.page.rules();
    await (await parseLocal(s, 'Не дороже 50 тысяч')).answer({});
    expect(flow?.conflict()?.condition.kind).toBe('ceiling');
    flow?.choose('budget', 'none');
    expect(flow?.canConfirm()).toBe(false);
    flow?.answer('budget', { totalBudget: '50000.01', currency: 'RUB' });
    expect(flow?.canConfirm()).toBe(false);
    flow?.edit('budget', { totalBudget: '50000.00' });
    expect(flow?.canConfirm()).toBe(true);
    flow?.transfer(true);
    await s.render();
    const compare = await requestComparison(s);
    expect(compare.request.body).toEqual({ brief: { ...brief, totalBudget: '50000.00' } });
    s.http.verify();
  });

  it('invalidates compared cards and requires a field choice before replacing a confirmed value', async () => {
    const s = await verifiedRules(true);
    (await requestComparison(s)).flush(JSON.stringify(comparisonExample()));
    await s.render();
    const update = 'Один взрослый';
    await (await parseLocal(s, update)).answer({ adults: extracted(1, update, update) });
    expect(s.root.querySelector('#trip-option-save')).toBeNull();
    expect(s.page.briefDraft()).toEqual(brief);
    expect(s.root.querySelector('[data-rule-row=adults] [data-choice=previous]')?.textContent).toContain('2');
    button(s, 'trip-rules-use-all').click();
    await s.render();
    expect(button(s, 'trip-rules-confirm').disabled).toBe(true);
    choose(s, 'adults', 'phrase');
    await s.render();
    button(s, 'trip-rules-confirm').click();
    await s.render();
    expect(s.page.briefDraft()).toEqual({ ...brief, adults: 1 });
    expect(s.root.querySelector('#trip-option-save')).toBeNull();
    s.http.verify();
  });

  it('retains the manual answer, partial choices and exact money over a failed turn and a retry', async () => {
    const s = await setup();
    await s.enable(true, true);
    s.page.patchBrief('totalBudget', '30000.50');
    await s.render();
    await (await parseLocal(s, phrase)).answer(historicalFields());
    button(s, 'trip-rules-use-all').click();
    await s.render();
    s.page.rules()!.answer('adults', { adults: 1 });
    await s.render();
    const update = 'Исправь, двое взрослых';
    const { req } = await parseLocal(s, update);
    expect(button(s, 'trip-rules-confirm').disabled).toBe(true);
    req.flush('', { status: 504, statusText: 'timeout' });
    await s.render();
    s.http.expectNone(localUrl);
    expect(button(s, 'trip-option-compare').disabled).toBe(true);
    await (await parseLocal(s, update)).answer({ adults: extracted(2, update, 'двое взрослых') });
    choose(s, 'adults', 'previous');
    await s.render();
    button(s, 'trip-rules-confirm').click();
    await s.render();
    expect(s.page.briefDraft()).toEqual({ ...brief, adults: 1, totalBudget: '30000.50' });
    s.http.verify();
  });

  it.each(['edit', 'cancel', 'reset', 'manual', 'owner', 'pagehide', 'disabled', 'form'] as const)(
    'rejects a pending follow-up after %s without implicit requests',
    async (kind) => {
      const s = await setup();
      await s.enable(true, true);
      await (await parseLocal(s, phrase)).answer(historicalFields());
      const flow = s.page.rules()!;
      const { req } = await parseLocal(s, 'Правка группы');
      if (kind === 'edit') {
        flow.changeText('другое');
        flow.changeText('Правка группы');
      }
      if (kind === 'cancel') button(s, 'trip-rules-cancel').click();
      if (kind === 'reset') button(s, 'trip-rules-reset').click();
      if (kind === 'manual') button(s, 'trip-rules-manual').click();
      if (kind === 'owner') s.auth.status.set({ kind: 'authenticated', userId: 'owner-b' });
      if (kind === 'pagehide') window.dispatchEvent(new Event('pagehide'));
      if (kind === 'disabled') req.flush('', { status: 404, statusText: 'gone' });
      if (kind === 'form') {
        s.page.patchBrief('adults', 2);
        s.page.patchBrief('adults', 1);
      }
      await s.render();
      if (kind !== 'disabled') expect(req.cancelled).toBe(true);
      if (kind === 'edit' || kind === 'cancel' || kind === 'form') {
        expect(flow.review()?.fields.adults?.evidence?.proposal).toEqual({ adults: 2 });
        expect(button(s, 'trip-option-compare').disabled).toBe(true);
      } else {
        expect(flow.review()).toBeNull();
        expect(flow.text()).toBe('');
      }
      if (kind === 'disabled') expect(s.root.textContent).toContain('Разбор больше недоступен');
      expect(flow.confirmation()).toBeNull();
      s.http.expectNone(localUrl);
      s.http.expectNone(comparisonUrl);
      s.http.expectNone(url);
      s.http.expectNone(createUrl);
    },
  );

  it.each([429, 504, 503])(
    'shows bounded HTTP %i and returns to manual entry without retry or private state',
    async (code) => {
      const s = await setup();
      await s.enable(true);
      const source = 'В Питер на выходные — вымышленная проверка';
      const { req } = await parseLocal(s, source);
      req.flush(source, { status: code, statusText: 'Unavailable' });
      await s.render();
      const status = s.root.querySelector('#trip-rules-status')!;
      expect(status.textContent).toContain(
        code === 503 ? 'Разбор сейчас недоступен' : 'Разбор занят или время ожидания истекло',
      );
      expect(status.textContent).not.toContain(source);
      expect(button(s, 'trip-rules-parse').disabled).toBe(false);
      expect(s.action()?.disabled).toBe(true);
      button(s, 'trip-rules-manual').click();
      await s.render();
      expect(s.page.rules()?.text()).toBe('');
      expect(s.root.querySelector('#trip-rules-text')).toBeNull();
      expect(s.action()?.disabled).toBe(false);
      s.http.expectNone(localUrl);
      s.http.expectNone(url);
      s.http.expectNone('/api/trips/brief-candidate');
    },
  );
  it.each(['noMatch', 'unsupported', 'no token', 'expired token', 'network error'])(
    'keeps %s from saving or starting another preview',
    async (kind) => {
      const s = await verifiedRules();
      const req = await s.send();
      switch (kind) {
        case 'network error':
          req.error(new ProgressEvent('error'));
          break;
        case 'noMatch':
        case 'unsupported':
          req.flush(
            JSON.stringify({
              preview: {
                ...common,
                outcome: kind,
                option: null,
                reasons: [kind === 'noMatch' ? 'noWalks' : 'directionUnsupported'],
              },
              selection: null,
            }),
          );
          break;
        default:
          req.flush(
            JSON.stringify({
              preview: success,
              selection: kind === 'no token' ? null : { ...selection, expiresAtUtc: '2020-01-01T10:00:00Z' },
            }),
          );
      }
      await s.render();
      expect(s.root.querySelector('#trip-option-save')).toBeNull();
      expect(!!s.result()).toBe(kind !== 'network error');
      s.http.expectNone(url);
      s.http.expectNone(localUrl);
      s.http.expectNone(createUrl);
    },
  );
  it('dispatches exactly one reviewed brief and offers only its original selection for a separate save', async () => {
    const s = await verifiedRules();
    const req = await s.send();
    s.action()!.click();
    s.http.expectNone(url);
    expect(req.request.body).toEqual({ brief });
    expect(req.request.headers.get('X-Trips-Option-Save')).toBe('1');
    req.flush(JSON.stringify({ preview: success, selection }));
    await s.render();
    s.http.expectNone(createUrl);
    s.page.title('Поездка с прогулками');
    await s.render();
    button(s, 'trip-option-save').click();
    await s.render();
    const save = s.http.expectOne(createUrl);
    expect(save.request.body).toEqual({ selectionToken: selection.selectionToken, title: 'Поездка с прогулками' });
    save.error(new ProgressEvent('error'));
    await s.render();
    expect(s.page.state.optionSave.phase()).toBe('uncertain');
    expect(button(s, 'trip-rules-manual').disabled).toBe(true);
    s.page.rules()!.changeMode(false);
    expect(s.page.rules()?.active()).toBe(true);
    s.http.expectNone(localUrl);
    s.http.expectNone(url);
    s.http.verify();
  });
  it('blocks an unsupported destination over a complete form and demands an explicit replacement', async () => {
    const s = await setup();
    await s.enable(true);
    await s.fill();
    const source = 'Из Москвы в Казань';
    const { answer } = await parseLocal(s, source);
    const dest = { ...extracted(null, source, 'Казань'), state: 'unsupported' };
    await answer({ originId: extracted('moscow', source, 'Москвы'), destinationId: dest }, [
      { code: 'unsupportedDestination', slots: ['destinationId'], evidence: dest.evidence },
    ]);
    const row = s.root.querySelector('[data-rule-row=destinationId]')!;
    expect(row.textContent).toContain('Казань');
    expect(row.querySelector('[data-choice=form]')).toBeNull();
    expect(button(s, 'trip-rules-confirm').disabled).toBe(true);
    s.page.optionPreview()!.select();
    s.http.expectNone(url);
    choose(s, 'destinationId', 'correct');
    await s.render();
    expect(button(s, 'trip-rules-confirm').disabled).toBe(true);
    const city = s.root.querySelector<HTMLSelectElement>('#trip-rules-edit-destinationId')!;
    city.value = 'saint-petersburg';
    city.dispatchEvent(new Event('change'));
    await s.render();
    button(s, 'trip-rules-confirm').click();
    await s.render();
    expect(s.action()?.disabled).toBe(false);
    s.http.expectNone(localUrl);
    s.http.expectNone(url);
  });
  it('retains a partial transfer, resolves adult and pace conflicts separately and preserves exact manual money', async () => {
    const s = await setup();
    await s.enable(true);
    await s.fill();
    s.page.patchBrief('destinationId', 'saint-petersburg');
    s.page.patchBrief('interests', []);
    s.page.patchBrief('totalBudget', '25000');
    await s.render();
    const source = 'Архитектура, один и двое взрослых. Спокойно или активно. Бюджет';
    const { answer } = await parseLocal(s, source);
    const conflict = (quote: string, alternatives: unknown[]) => ({
      ...extracted(null, source, quote),
      state: 'ambiguous',
      alternatives,
    });
    const adults = conflict('один и двое взрослых', [1, 2]),
      pace = conflict('Спокойно или активно', ['relaxed', 'active']);
    await answer({ interests: extracted(['architecture'], source, 'Архитектура'), adults, pace }, [
      { code: 'adultConflict', slots: ['adults'], evidence: adults.evidence },
      { code: 'paceConflict', slots: ['pace'], evidence: pace.evidence },
      { code: 'unsupportedMoney', slots: [], evidence: extracted(null, source, 'Бюджет').evidence },
    ]);
    choose(s, 'interests', 'phrase');
    await s.render();
    button(s, 'trip-rules-transfer').click();
    await s.render();
    expect(s.page.briefDraft()?.interests).toEqual(['architecture']);
    expect(s.root.querySelector('[data-rule-row=adults] [data-rule-problem]')).not.toBeNull();
    s.page.patchBrief('totalBudget', '25000.50');
    await s.render();
    expect(button(s, 'trip-rules-confirm').disabled).toBe(true);
    s.page.rules()!.refresh();
    await s.render();
    expect(s.root.querySelector('[data-rule-row=interests]')?.textContent).toMatch(
      /В форме — Архитектура \(из фразы\)/,
    );
    expect(s.root.querySelector('[data-rule-row=budget]')?.textContent).toMatch(/25000.50 RUB \(исправлено вами\)/);
    choose(s, 'adults', 'correct');
    await s.render();
    const n = s.root.querySelector<HTMLInputElement>('#trip-rules-edit-adults')!;
    n.value = '1';
    n.dispatchEvent(new Event('input'));
    choose(s, 'pace', 'form');
    await s.render();
    expect(button(s, 'trip-rules-confirm').disabled).toBe(true);
    choose(s, 'budget', 'form');
    await s.render();
    button(s, 'trip-rules-confirm').click();
    await s.render();
    expect(s.page.briefDraft()).toMatchObject({
      adults: 1,
      interests: ['architecture'],
      totalBudget: '25000.50',
      currency: 'RUB',
    });
    expect(s.root.textContent).toContain('исправлено вами');
    s.http.expectNone(localUrl);
    s.http.expectNone(url);
  });
  it('drops a late parse on edit and revert and refuses a transfer after an unrelated edit', async () => {
    const s = await setup();
    await s.enable(true);
    const first = await parseLocal(s, phrase);
    s.page.patchBrief('adults', 2);
    s.page.patchBrief('adults', 1);
    first.req.flush(
      JSON.stringify({
        requestId: first.req.request.body.requestId,
        rulesVersion: 1,
        fields: historicalFields(),
        issues: [],
      }),
    );
    await s.render();
    expect(s.page.rules()?.review()).toBeNull();
    const second = await parseLocal(s, phrase);
    await second.answer(historicalFields());
    choose(s, 'interests', 'phrase');
    await s.render();
    s.page.patchBrief('totalBudget', '10500');
    s.page.rules()!.transfer(false);
    expect(s.page.briefDraft()?.interests).toEqual([]);
    expect(s.page.briefDraft()?.totalBudget).toBe('10500');
    await s.render();
    expect(button(s, 'trip-rules-confirm').disabled).toBe(true);
  });
  it.each(['text', 'manual edit', 'owner', 'pagehide', 'logout'] as const)(
    'invalidates a late preview after %s',
    async (kind) => {
      const s = await verifiedRules();
      const req = await s.send();
      if (kind === 'text') s.page.rules()!.changeText('Новая поездка');
      if (kind === 'manual edit') {
        s.page.patchBrief('adults', 1);
        s.page.patchBrief('adults', 2);
      }
      if (kind === 'owner') s.auth.status.set({ kind: 'authenticated', userId: 'owner-b' });
      if (kind === 'logout') await s.page.logout();
      if (kind === 'pagehide') window.dispatchEvent(new Event('pagehide'));
      if (!req.cancelled) req.flush(JSON.stringify({ preview: success, selection }));
      await s.render();
      expect(s.result()).toBeNull();
      expect(s.root.querySelector('#trip-option-save')).toBeNull();
      if (kind === 'manual edit') {
        expect(s.action()?.disabled).toBe(true);
        button(s, 'trip-rules-reconfirm').click();
        await s.render();
        expect(s.action()?.disabled).toBe(false);
      }
      s.http.expectNone(createUrl);
      s.http.expectNone(localUrl);
      s.http.expectNone(url);
    },
  );
  it('keeps private discovery and text out of SSR', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: PLATFORM_ID, useValue: 'server' }],
    });
    const api = TestBed.inject(TripsRulesApiService),
      http = TestBed.inject(HttpTestingController);
    expect(() => api.availability('access')).toThrow();
    expect(() => api.candidate({ requestId: selection.tripId, text: phrase, rulesVersion: 1 }, 'access')).toThrow();
    http.verify();
  });
});
async function offered() {
  const scene = await setup();
  await scene.enable();
  await scene.fill();
  (await scene.send()).flush(JSON.stringify({ preview: success, selection }));
  await scene.render();
  return scene;
}
async function lostResponse() {
  const s = await offered();
  button(s, 'trip-option-save').click();
  await s.render();
  const write = s.http.expectOne(createUrl);
  write.error(new ProgressEvent('error'));
  await s.render();
  expect(s.root.textContent).toContain('Результат сохранения неизвестен');
  return s;
}

describe('Saving one owner-private displayed option', () => {
  it('does not acquire an access token or start saving on the server', async () => {
    const auth = {
      status: signal({ kind: 'authenticated', userId: 'owner-a' }),
      identityEpoch: signal(1),
      accessToken: vi.fn(),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: TripsAuthService, useValue: auth },
      ],
    });
    const service = TestBed.inject(TripsOptionSaveState);
    const card = decodeOptionEnvelope(JSON.stringify(success), brief, discovery).preview;
    expect(await service.begin(selection, '', brief, card)).toBeNull();
    expect(service.phase()).toBeNull();
    expect(auth.accessToken).not.toHaveBeenCalled();
  });
  it.each(['Петербург вечером', ''])(
    'sends one explicit save with the form title "%s" and opens the issued ID',
    async (title) => {
      const s = await offered();
      s.page.title(title);
      await s.render();
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      const save = button(s, 'trip-option-save');
      expect(save.type).toBe('button');
      expect(save.tabIndex).toBe(0);
      save.focus();
      expect(document.activeElement).toBe(save);
      save.click();
      save.click();
      await s.render();
      const write = s.http.expectOne(createUrl);
      expect(write.request.method).toBe('POST');
      expect(write.request.body).toEqual({ selectionToken: selection.selectionToken, ...(title ? { title } : {}) });
      expect(write.request.headers.get('Authorization')).toBe('Bearer access');
      expect(write.request.transferCache).toBe(false);
      expect(write.request.cache).toBe('no-store');
      expect(s.api.create).not.toHaveBeenCalled();
      expect(s.root.innerHTML).not.toContain(selection.selectionToken);
      write.flush(JSON.stringify({ tripId: selection.tripId }), { status: 201, statusText: 'Created' });
      await s.render();
      expect(navigate).toHaveBeenCalledExactlyOnceWith(['/trips', selection.tripId]);
      s.http.verify();
    },
  );

  it('checks only the issued ID and opens the matching historical option after a lost response', async () => {
    const storageWrite = vi.spyOn(Storage.prototype, 'setItem');
    const s = await lostResponse();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    button(s, 'trip-option-check').click();
    await s.render();
    const check = s.http.expectOne(historyUrl);
    expect(check.request.method).toBe('GET');
    expect(check.request.body).toBeNull();
    expect(check.request.transferCache).toBe(false);
    check.flush(JSON.stringify(history));
    await s.render();
    expect(navigate).toHaveBeenCalledExactlyOnceWith(['/trips', selection.tripId]);
    expect(storageWrite.mock.calls.flat().join(' ')).not.toContain(selection.selectionToken);
    expect(location.href).not.toContain(selection.selectionToken);
    s.http.expectNone(createUrl);
    s.http.verify();
  });

  it('retains the same operation through a pre-commit 404, a list refresh, a null result and a disabled write', async () => {
    const s = await lostResponse();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    for (const outcome of ['404', 'empty', 'different']) {
      button(s, 'trip-option-check').click();
      await s.render();
      const check = s.http.expectOne(historyUrl);
      if (outcome === '404') check.flush('', { status: 404, statusText: 'Not Found' });
      else
        check.flush(
          JSON.stringify(
            outcome === 'empty'
              ? { savedOption: null }
              : { savedOption: { ...history.savedOption, preview: { ...success, catalogueVersion: 'B' } } },
          ),
        );
      await s.render();
      await s.page.state.loadList();
      expect(s.page.state.optionSave.phase()).toBe('uncertain');
      expect(s.root.querySelector<HTMLButtonElement>('button[type=submit]')?.disabled).toBe(true);
      await s.page.state.create();
      s.page.optionPreview()?.select();
      s.http.expectNone(url);
      s.http.expectNone(createUrl);
      expect(navigate).not.toHaveBeenCalled();
    }
    button(s, 'trip-option-retry').click();
    await s.render();
    const disabled = s.http.expectOne(createUrl);
    expect(disabled.request.body).toEqual({ selectionToken: selection.selectionToken });
    disabled.flush('', { status: 404, statusText: 'Not Found' });
    await s.render();
    button(s, 'trip-option-retry').click();
    await s.render();
    const retry = s.http.expectOne(createUrl);
    expect(retry.request.body).toEqual(disabled.request.body);
    retry.flush(JSON.stringify({ tripId: selection.tripId }));
    await s.render();
    expect(navigate).toHaveBeenCalledExactlyOnceWith(['/trips', selection.tripId]);
    expect(s.api.create).not.toHaveBeenCalled();
    s.http.verify();
  });

  it('requires a separate abandonment before a new preview and clears the old action', async () => {
    const s = await lostResponse();
    expect(s.action()?.disabled).toBe(true);
    button(s, 'trip-option-check').click();
    await s.render();
    const check = s.http.expectOne(historyUrl);
    button(s, 'trip-option-abandon').click();
    await s.render();
    expect(check.cancelled).toBe(true);
    expect(s.root.querySelector('#trip-option-retry, #trip-option-save')).toBeNull();
    expect(s.action()?.disabled).toBe(false);
    expect(s.root.querySelector<HTMLButtonElement>('button[type=submit]')?.disabled).toBe(false);
    const response = await s.send();
    response.flush(JSON.stringify({ preview: success, selection: null }));
    await s.render();
    expect(s.root.querySelector('#trip-option-save')).toBeNull();
  });

  it.each(['logout', 'owner', 'pagehide'])('ignores a late write after %s', async (event) => {
    const s = await offered();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    button(s, 'trip-option-save').click();
    await s.render();
    const write = s.http.expectOne(createUrl);
    if (event === 'owner') s.auth.status.set({ kind: 'authenticated', userId: 'owner-b' });
    else if (event === 'logout') await s.page.logout();
    else window.dispatchEvent(new Event('pagehide'));
    if (!write.cancelled) write.flush(JSON.stringify({ tripId: selection.tripId }));
    await s.render();
    expect(navigate).not.toHaveBeenCalled();
    expect(s.page.state.optionSave.phase()).toBeNull();
    expect(s.root.innerHTML).not.toContain(selection.selectionToken);
  });

  it('reads historical values with an independent hash, with no live preview or discovery on the saved route', async () => {
    const s = await setup();
    s.availability.flush('', { status: 404, statusText: 'Not Found' });
    s.params.next(convertToParamMap({ id: selection.tripId }));
    await s.render();
    s.http.expectOne(historyUrl).flush(
      JSON.stringify({
        savedOption: {
          ...history.savedOption,
          preview: { ...success, datasetHash: 'f'.repeat(64) },
        },
      }),
    );
    await s.render();
    const card = s.root.querySelector('#trip-saved-option')!;
    expect(card.querySelector('[data-option-flight]')?.textContent).toContain('Запланировано');
    expect(card.querySelector('[data-option-hotel]')?.textContent).toContain('Запланировано');
    expect(card.querySelector('time[data-saved-at]')?.getAttribute('datetime')).toBe(history.savedOption.savedAtUtc);
    expect(card.querySelectorAll('[data-option-day]')).toHaveLength(3);
    expect(card.querySelector('[data-option-subtotal]')?.textContent).toMatch(/30\s000\s₽/);
    expect(s.root.querySelector('.estimates')?.textContent).not.toMatch(/30\s000/);
    expect(card.textContent).toContain('исходные дни');
    s.http.expectNone(url);
    s.http.expectNone(url + '/availability');
  });

  it('shows unavailability for an unreadable snapshot and no historical layer for an explicit NULL', async () => {
    const s = await setup();
    s.availability.flush('', { status: 404, statusText: 'Not Found' });
    s.params.next(convertToParamMap({ id: selection.tripId }));
    await s.render();
    const contradictoryPrice = { ...option.price, flightAndStayComplete: true };
    for (const savedOption of [
      { ...history.savedOption, version: 2 },
      { ...history.savedOption, preview: { ...success, option: { ...option, price: contradictoryPrice } } },
    ]) {
      s.http.expectOne(historyUrl).flush(JSON.stringify({ savedOption }));
      await s.render();
      expect(s.root.textContent).toContain('Сохранённый вариант сейчас недоступен');
      expect(s.root.querySelector('#trip-saved-option')).toBeNull();
      s.root.querySelector<HTMLButtonElement>('app-trips-saved-option button')!.click();
      await s.render();
    }
    s.http.expectOne(historyUrl).flush(JSON.stringify({ savedOption: null }));
    await s.render();
    expect(s.root.textContent).not.toContain('Сохранённый вариант сейчас недоступен');
    expect(s.root.querySelector('#trip-saved-option')).toBeNull();
    expect(s.page.state.baseline()?.tripId).toBe(selection.tripId);
  });

  it('reopens a one-night RT3/H3 snapshot with net hotel price and a EUR budget without conversion', async () => {
    const s = await setup();
    s.availability.flush('', { status: 404, statusText: 'Not Found' });
    s.params.next(convertToParamMap({ id: selection.tripId }));
    await s.render();
    const endDate = '2026-10-29';
    const savedBrief = { ...brief, endDate, totalBudget: '1.00', currency: 'EUR' };
    const short = {
      ...option,
      flight: {
        ...option.flight,
        id: 'RT3',
        inbound: {
          ...option.flight.inbound,
          departsAt: endDate + 'T11:00:00+03:00',
          arrivesAt: endDate + 'T12:30:00+03:00',
        },
      },
      hotel: { ...option.hotel, id: 'H3', nights: 1, checkOutAt: endDate + 'T08:00:00+03:00' },
      days: [option.days[0], { ...option.days[2], date: endDate }],
      price: {
        ...option.price,
        currency: 'EUR',
        knownSubtotal: '0.00',
        budgetStatus: 'indeterminate',
        components: [
          option.price.components[0],
          { kind: 'supplierNet', component: 'hotelBase', amount: '5000.00', currency: 'RUB' },
        ],
      },
    };
    s.http.expectOne(historyUrl).flush(
      JSON.stringify({
        savedOption: { ...history.savedOption, brief: savedBrief, preview: { ...success, option: short } },
      }),
    );
    await s.render();
    const card = s.root.querySelector('#trip-saved-option')!;
    expect(card.querySelector('[data-option-hotel]')?.textContent).toMatch(/H3.*1 ночь/s);
    expect(card.querySelector('[data-price-component=hotelBase]')?.textContent).toContain('цена поставщика');
    expect(card.querySelector('[data-option-subtotal]')?.textContent).toMatch(/18\s000\s₽/);
    expect(card.querySelector('[data-option-budget]')?.textContent).toMatch(/1\s€ без пересчёта валют нельзя/);
  });

  it('bounds legacy and negotiated payloads, tokens and historical structures and restricts attribution links', () => {
    const raw = JSON.stringify(success);
    const padBytes = (text: string, size: number) => text + ' '.repeat(size - new TextEncoder().encode(text).length);
    expect(decodeOptionEnvelope(padBytes(raw, 32768), brief, discovery).selection).toBeNull();
    expect(() => decodeOptionEnvelope(padBytes(raw, 32769), brief, discovery)).toThrow();
    const envelope = (n: number) =>
      JSON.stringify({ preview: success, selection: { ...selection, selectionToken: 'x'.repeat(n) } });
    expect(decodeOptionEnvelope(padBytes(envelope(65536), 131072), brief, discovery).selection).not.toBeNull();
    expect(() => decodeOptionEnvelope(padBytes(envelope(65536), 131073), brief, discovery)).toThrow();
    expect(() => decodeOptionEnvelope(envelope(65537), brief, discovery)).toThrow();
    expect(() =>
      decodeOptionEnvelope(
        JSON.stringify({ preview: { ...common, outcome: 'noMatch', reasons: ['noWalks'], option: null }, selection }),
        brief,
        discovery,
      ),
    ).toThrow();
    for (const preview of [
      { ...success, dataUrl: 'https://foreign.example/option' },
      { ...success, option: { ...option, price: { ...option.price, knownSubtotal: '0.00' } } },
    ]) {
      expect(() => decodeSavedTripOption({ savedOption: { ...history.savedOption, preview } })).toThrow();
    }
  });
});
