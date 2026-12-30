import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  type ElementRef,
  effect,
  Injector,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import {
  fitsHotelBlocks,
  type TripBeforeCheckIn,
  type TripComparison,
  type TripHotelEvent,
  TripsContractError,
} from '@travel/api-client';
import { optionLabels } from './trip-option-card.component';
import { displayAmount } from './trip-option-comparison';
import { type CalendarEntry, clock, minute } from './trip-walk-calendar';
import { placeName, type WalkingOption, walkPrice } from './trip-walk-rebuild';

export interface MorningReview {
  request: TripBeforeCheckIn;
  response: TripComparison;
}

export function checkMorning(
  option: WalkingOption,
  prior: WalkingOption,
  entries: CalendarEntry[],
  request: TripBeforeCheckIn,
) {
  const m = option.morning;
  const day = option.days[0];
  const first = entries.find((b) => b.walkAfter && b.selected && b.date === day.date);
  const second = entries.find((b) => b.blockId === request.secondBlockId && b.selected && b.date === day.date);
  if (
    !m ||
    !first ||
    !second ||
    first.end > second.start ||
    [first, second].some((meeting) =>
      entries.some(
        (b) => b.blockId !== meeting.blockId && b.date === day.date && b.start < meeting.end && b.end > meeting.start,
      ),
    ) ||
    !fitsHotelBlocks(
      option,
      entries.filter((b) => b.selected).map((b) => ({ ...b, walkAfter: false })),
    ) ||
    !prior.days.every((old, i) =>
      i === 0
        ? old.stops.length === day.stops.length &&
          old.stops.every((stop, j) => stop.id === day.stops[j].id && stop.title === day.stops[j].title)
        : JSON.stringify(old.stops) === JSON.stringify(option.days[i]?.stops),
    )
  )
    throw new TripsContractError();
  const intervals = [...entries, ...(option.hotelEvent ? [option.hotelEvent] : [])].filter((b) => b.date === day.date);
  const occupied = (from: number, until: number) =>
    intervals.some((b) => minute(b.start) < until && minute(b.end) > from);
  const checkIn = minute(option.hotel.checkInAt.slice(11, 16)),
    one = minute(first.start),
    two = minute(second.start);
  const free = two - Math.max(...intervals.filter((b) => minute(b.end) <= two).map((b) => minute(b.end)));
  if (
    occupied(m.leaveMinute, m.returnMinute) ||
    (m.dropEndMinute !== null && occupied(m.arrivalMinute, m.dropEndMinute)) ||
    (m.pickupMinute !== null && occupied(m.pickupMinute, checkIn)) ||
    occupied(checkIn, m.checkInDoneMinute) ||
    m.checkInDoneMinute + 15 > one ||
    occupied(one - 15, one) ||
    free !== m.bufferMinutes ||
    occupied(two - request.bufferMinutes, two)
  )
    throw new TripsContractError();
}

@Component({
  selector: 'app-trip-morning',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './trip-morning.component.html',
  styleUrl: './trip-morning.component.scss',
})
export class TripMorningComponent {
  readonly review = input.required<MorningReview>();
  readonly entries = input.required<CalendarEntry[]>();
  readonly calendarEvent = input<TripHotelEvent>();
  readonly budget = input<string | null>(null);
  readonly exclusions = input<string[]>([]);
  readonly chooseBaggage = output<TripBeforeCheckIn>();
  readonly backRequested = output<void>();
  readonly returnRequested = output<void>();
  readonly option = computed(() => this.review().response.items[0]?.preview.option);
  readonly clock = clock;
  readonly place = placeName;
  readonly price = walkPrice;
  readonly amount = displayAmount;
  readonly canTryCarry = computed(() =>
    this.review().response.reasons.every((reason) =>
      ['dropOffBusy', 'pickupBusy', 'morningUnavailable', 'noWalks'].includes(reason),
    ),
  );
  readonly issue = computed(() => {
    const reason = this.review().response.reasons[0];
    return reason === 'noWalks'
      ? 'До заселения не хватает непрерывного времени на весь маршрут и обратную дорогу.'
      : optionLabels[reason];
  });
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private readonly injector = inject(Injector);
  constructor() {
    effect(() => {
      const current = this.review();
      afterNextRender(
        () => {
          if (current !== this.review()) return;
          const heading = this.heading()?.nativeElement;
          heading?.focus({ preventScroll: true });
          heading?.scrollIntoView?.({ block: 'start', behavior: 'instant' });
        },
        { injector: this.injector },
      );
    });
  }
  choose(baggage: TripBeforeCheckIn['baggage']) {
    this.chooseBaggage.emit({ ...this.review().request, baggage });
  }
}
