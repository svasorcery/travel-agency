import type { TripHotelEvent } from '@travel/api-client';
import { meetingJourneys } from './trip-meeting-journeys';
import type { CalendarEntry } from './trip-walk-calendar';

const date = '2026-10-31';
const first = { blockId: 'a', title: 'Встреча', date, start: '15:00', end: '15:30', selected: true, walkAfter: true };
const second = { ...first, blockId: 'b', start: '16:00', end: '18:30', walkAfter: false };
const calendar = { checkInAt: date + 'T14:00:00+03:00', entries: [second, first], secondBlockId: 'b' };
const checked = { leave: 1125, deadline: 1200 };
const calculate = (
  out: string,
  back: string,
  entries: CalendarEntry[] = calendar.entries,
  calendarEvent?: TripHotelEvent,
) => meetingJourneys({ ...calendar, entries, calendarEvent }, checked, 53, out, back);

describe('Both meetings at the original hotel', () => {
  it('keeps the original 14:30 and 18:00 appointments and only estimates the evening conditionally', () => {
    const result = meetingJourneys(
      {
        ...calendar,
        entries: [
          { ...first, start: '14:30' },
          { ...second, end: '18:00' },
        ],
      },
      { leave: 1095, deadline: 1200 },
      53,
      '20',
      '20',
    );
    expect(result).toMatchObject({
      fits: false,
      outward: { arrive: 875, margin: -20, finishBy: 835 },
      evening: { leave: 1115, end: 1168, margin: 32 },
    });
  });
  it('uses the marked pair in either order, two independent journeys and a single rest', () => {
    expect(calculate('20', '20')).toMatchObject({
      travelMinutes: 40,
      fits: true,
      outward: { depart: 855, arrive: 875, margin: 10, finishBy: 865 },
      evening: { depart: 1110, arrive: 1130, leave: 1145, end: 1198, margin: 2, finishBy: 1112 },
    });
    expect(calculate('0', '0')).toMatchObject({
      travelMinutes: 0,
      fits: true,
      outward: { margin: 30 },
      evening: { end: 1178, margin: 22 },
    });
  });
  it.each([
    ['30', '22', 0, 0, true],
    ['31', '22', -1, 0, false],
    ['29', '23', 1, -1, false],
  ] as const)('checks both inclusive boundaries at %s and %s minutes', (out, back, a, b, fits) => {
    expect(calculate(out, back)).toMatchObject({ fits, outward: { margin: a }, evening: { margin: b } });
  });
  it('keeps the nearest deadline and never suggests a finish before the meeting starts', () => {
    expect(
      meetingJourneys(
        { ...calendar, entries: [first, { ...second, end: '18:00' }] },
        { leave: 1095, deadline: 1190 },
        53,
        '20',
        '50',
      ),
    ).toMatchObject({ fits: false, evening: { end: 1198, margin: -8, finishBy: 1072 } });
    expect(calculate('20', '200')?.evening?.finishBy).toBeNull();
    expect(meetingJourneys(calendar, undefined, 53, '20', '20')).toMatchObject({ fits: false, evening: null });
  });
  it('respects timed entries and the separately linked hotel event, using half-open intervals', () => {
    const extra = { ...first, selected: false, walkAfter: false, blockId: 'other', start: '14:34', end: '14:40' };
    const rows = [...calendar.entries, extra];
    expect(calculate('20', '20', rows)).toMatchObject({ fits: false, outward: { conflict: '14:34–14:40' } });
    expect(calculate('20', '20', [...calendar.entries, { ...extra, start: '14:35' }])?.fits).toBe(true);
    expect(calculate('20', '20', calendar.entries, { kind: 'call', date, start: '14:15', end: '14:25' })?.fits).toBe(
      false,
    );
    expect(
      calculate('20', '20', calendar.entries, { kind: 'call', date: '2026-11-01', start: '14:15', end: '14:25' })?.fits,
    ).toBe(true);
    expect(calculate('0', '20', [...calendar.entries, { ...extra, start: '14:15' }])?.fits).toBe(true);
  });
  it.each(['', '-2', '2.1', '20,5', '1e2', '9999', '600', 'no'])(
    'does not silently coerce %s to a valid ride',
    (value) => {
      expect(calculate(value, '20')).toMatchObject({ fits: false, outward: null, travelMinutes: null });
      expect(calculate('20', value)).toMatchObject({ fits: false, evening: null, travelMinutes: null });
    },
  );
  it('does not infer an ambiguous meeting or reuse stale timing', () => {
    for (const entries of [
      [first],
      [second],
      [first, second, { ...first, blockId: 'third' }],
      [first, { ...second, selected: false }],
      [first, { ...second, date: '2026-11-01' }],
      [first, { ...second, walkAfter: true }],
    ]) {
      expect(calculate('0', '0', entries)).toBeNull();
    }
    expect(calculate('20', '20', [first, { ...second, end: '18:00' }])?.fits).toBe(false);
  });
  it.each([
    ['14:01', '14:15'],
    ['14:45', '14:55'],
  ])('rejects a timed entry during check-in or preparation at %s', (start, end) => {
    const result = calculate('10', '20', [
      first,
      second,
      { ...first, blockId: 'third', selected: false, walkAfter: false, start, end },
    ]);
    expect(result?.fits).toBe(false);
    expect(result?.outward?.conflict).toBe(`${start}–${end}`);
  });
});
