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
  type TripComparison,
  type TripHotelEvent,
  type TripHotelWalkRequest,
  TripsContractError,
} from '@travel/api-client';
import { optionLabels } from './trip-option-card.component';
import { displayAmount } from './trip-option-comparison';
import { type CalendarEntry, clock, hotelWalkDetails, minute } from './trip-walk-calendar';
import { placeName, type WalkingOption, walkPrice } from './trip-walk-rebuild';

export type HotelWalkChoice = TripHotelWalkRequest & { afterCheckout?: true };
export interface HotelWalkReview {
  request: HotelWalkChoice;
  response: TripComparison;
}

export function hotelWalkIssue(response: TripComparison, departure: boolean) {
  const reason = response.reasons[0];
  if (!reason) return;
  if (departure && reason === 'pickupBusy')
    return 'Получение багажа перед отъездом в аэропорт пересекается с записью в календаре.';
  if (departure && reason === 'noWalks')
    return 'После выезда не хватает непрерывного времени на прогулку и дорогу обратно. Запас на аэропорт сохраняем.';
  return reason === 'noWalks'
    ? 'До заселения не хватает непрерывного времени на весь маршрут и обратную дорогу.'
    : optionLabels[reason];
}

export function checkHotelWalk(
  option: WalkingOption,
  prior: WalkingOption,
  entries: CalendarEntry[],
  request: HotelWalkChoice,
) {
  const checkout = option.afterCheckout;
  const schedule = checkout ?? option.morning;
  const [saturday, sunday] = option.days;
  const day = checkout ? sunday : saturday;
  const first = entries.find((b) => b.walkAfter && b.selected && b.date === saturday.date);
  const second = entries.find((b) => b.blockId === request.secondBlockId && b.selected && b.date === saturday.date);
  const old = prior.days[0].stops;
  if (
    !schedule ||
    !!checkout !== !!request.afterCheckout ||
    !first ||
    !second ||
    first.end > second.start ||
    [first, second].some((meeting) =>
      entries.some(
        (b) =>
          b.blockId !== meeting.blockId && b.date === saturday.date && b.start < meeting.end && b.end > meeting.start,
      ),
    ) ||
    !fitsHotelBlocks(
      option,
      entries.filter((b) => b.selected).map((b) => ({ ...b, walkAfter: false })),
    ) ||
    old.length !== day.stops.length ||
    old.some((stop, i) => stop.id !== day.stops[i].id || stop.title !== day.stops[i].title) ||
    (checkout
      ? saturday.stops.length > 0 || prior.days[1].stops.length > 0
      : JSON.stringify(prior.days[1].stops) !== JSON.stringify(sunday.stops))
  )
    throw new TripsContractError();
  const intervals = [...entries, ...(option.hotelEvent ? [option.hotelEvent] : [])];
  const occupied = (date: string, from: number, until: number) =>
    intervals.some((b) => b.date === date && minute(b.start) < until && minute(b.end) > from);
  const checkIn = minute(option.hotel.checkInAt.slice(11, 16)),
    checkOut = minute(option.hotel.checkOutAt.slice(11, 16));
  const one = minute(first.start),
    two = minute(second.start);
  const free =
    two -
    Math.max(...intervals.filter((b) => b.date === saturday.date && minute(b.end) <= two).map((b) => minute(b.end)));
  const start = option.morning?.arrivalMinute ?? checkOut;
  const deadline = checkout ? checkout.airportMinute - 15 : checkIn;
  if (
    occupied(day.date, schedule.leaveMinute, schedule.returnMinute) ||
    (schedule.dropEndMinute !== null && occupied(day.date, start, schedule.dropEndMinute)) ||
    (schedule.pickupMinute !== null && occupied(day.date, schedule.pickupMinute, deadline)) ||
    (checkout && occupied(day.date, deadline, minute(option.flight.inbound.arrivesAt.slice(11, 16)))) ||
    occupied(saturday.date, checkIn, checkIn + 15) ||
    checkIn + 30 > one ||
    occupied(saturday.date, one - 15, one) ||
    free !== schedule.bufferMinutes ||
    occupied(saturday.date, two - request.bufferMinutes, two)
  )
    throw new TripsContractError();
}

@Component({
  selector: 'app-trip-hotel-walk',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './trip-hotel-walk.component.html',
  styleUrl: './trip-hotel-walk.component.scss',
})
export class TripHotelWalkComponent {
  readonly review = input.required<HotelWalkReview>();
  readonly entries = input.required<CalendarEntry[]>();
  readonly fromComparison = input(false);
  readonly calendarEvent = input<TripHotelEvent>();
  readonly budget = input<string | null>(null);
  readonly exclusions = input<string[]>([]);
  readonly chooseBaggage = output<HotelWalkChoice>();
  readonly backRequested = output<void>();
  readonly returnRequested = output<void>();
  readonly option = computed(() => this.review().response.items[0]?.preview.option);
  readonly details = computed(() => hotelWalkDetails(this.option(), this.entries(), this.calendarEvent()));
  readonly departure = computed(() => !!this.review().request.afterCheckout);
  readonly prefix = computed(() => (this.departure() ? 'checkout' : 'morning'));
  readonly clock = clock;
  readonly place = placeName;
  readonly price = walkPrice;
  readonly amount = displayAmount;
  readonly canTryCarry = computed(() =>
    this.review().response.reasons.every((reason) =>
      ['dropOffBusy', 'pickupBusy', 'morningUnavailable', 'departureUnavailable', 'noWalks'].includes(reason),
    ),
  );
  readonly issue = computed(() => hotelWalkIssue(this.review().response, this.departure()));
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
  choose(baggage: TripHotelWalkRequest['baggage']) {
    this.chooseBaggage.emit({ ...this.review().request, baggage });
  }
}
