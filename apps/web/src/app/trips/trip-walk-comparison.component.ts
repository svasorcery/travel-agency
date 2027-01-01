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
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { TripHotelEvent, TripWorkspacePlan } from '@travel/api-client';
import { TripHotelCostComponent } from './trip-hotel-cost.component';
import type { HotelWalkChoice } from './trip-hotel-walk.component';
import { type eveningWalk, reviewedEvening } from './trip-meeting';
import { displayAmount } from './trip-option-comparison';
import { type CalendarEntry, clock, hotelWalkDetails, minute } from './trip-walk-calendar';
import { compareLocations, type EntranceKey } from './trip-walk-locations';
import { placeName, type WalkingOption, walkPrice } from './trip-walk-rebuild';

export interface WalkComparison {
  request: HotelWalkChoice;
  evening?: ReturnType<typeof eveningWalk>;
  // A comparison retains no save selections.
  days: { option?: WalkingOption | null; issue?: string }[];
}

@Component({
  selector: 'app-trip-walk-comparison',
  imports: [TripHotelCostComponent],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './trip-walk-comparison.component.html',
  styleUrl: './trip-walk-comparison.component.scss',
})
export class TripWalkComparisonComponent {
  readonly comparison = input.required<WalkComparison>();
  readonly costPlan = input<TripWorkspacePlan | null>(null);
  readonly entries = input.required<CalendarEntry[]>();
  readonly calendarEvent = input<TripHotelEvent>();
  readonly prior = input.required<WalkingOption>();
  readonly budget = input<string | null>(null);
  readonly exclusions = input<string[]>([]);
  readonly busy = input(false);
  readonly notice = input('');
  readonly switchMode = output<'estimate' | 'carry'>();
  readonly chooseDay = output<HotelWalkChoice>();
  readonly backRequested = output<void>();
  readonly returnRequested = output<void>();
  readonly clock = clock;
  readonly place = placeName;
  readonly price = walkPrice;
  readonly amount = displayAmount;
  readonly storage = computed(() => this.comparison().request.baggage === 'estimate');
  readonly confirmed = linkedSignal(() => this.comparison().days.map(() => false));
  readonly days = computed(() =>
    this.comparison().days.map(({ option, issue }) => ({
      issue,
      walk: hotelWalkDetails(option, this.entries(), this.calendarEvent()),
    })),
  );
  readonly reviewed = computed(() => reviewedEvening(this.prior()));
  readonly evening = computed(() => {
    const plan = this.comparison().evening?.schedule;
    if (!plan) return;
    let deadline = plan.back + plan.margin;
    for (const event of [...this.entries(), this.calendarEvent()]) {
      if (!event || event.date !== this.prior().days[0].date) continue;
      const start = minute(event.start);
      if (start >= plan.leave && start < deadline) deadline = start;
    }
    return { ...plan, deadline, gap: deadline - plan.back };
  });
  readonly locations = computed(() =>
    compareLocations(
      this.days(),
      this.prior(),
      this.reviewed() ? this.evening() : undefined,
      this.comparison().evening?.issue ?? 'Вечерний путь не проверен.',
    ),
  );
  readonly showLocations = signal(false);
  readonly costKey = linkedSignal({
    source: () => [this.costPlan(), this.prior(), this.showLocations()],
    computation: (): EntranceKey | null => null,
  });
  readonly selectedLocation = computed(() => this.locations()?.find((h) => h.key === this.costKey()));
  readonly savedLocation = computed(() => this.locations()?.find((h) => h.key === 'saved'));
  readonly meetingCalendar = computed(() => ({
    entries: this.entries(),
    calendarEvent: this.calendarEvent(),
    secondBlockId: this.comparison().request.secondBlockId,
    checkInAt: this.prior().hotel.checkInAt,
  }));
  private opener?: HTMLButtonElement;
  compareCost(key: EntranceKey, button: HTMLButtonElement) {
    this.opener = button;
    this.costKey.set(key);
    afterNextRender(() => this.costPanel()?.focus(), { injector: this.injector });
  }
  private readonly costPanel = viewChild(TripHotelCostComponent);
  closeCost() {
    this.costKey.set(null);
    this.opener?.focus();
  }
  readonly hasChoice = computed(() => this.days().some((day) => day.walk));
  readonly difference = computed(() => {
    const [sat, sun] = this.days();
    if (!sat.walk || !sun.walk) return null;
    const delta = sat.walk.gap - sun.walk.gap;
    return { day: delta > 0 ? 'субботу' : 'воскресенье', minutes: Math.abs(delta) };
  });
  dateLabel(date: string) {
    return new Date(date).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  }
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private readonly injector = inject(Injector);
  constructor() {
    effect(() => {
      if (this.busy()) return;
      const current = this.comparison();
      const panel = this.showLocations();
      afterNextRender(
        () => {
          if (this.busy() || current !== this.comparison() || panel !== this.showLocations()) return;
          const el = this.heading()?.nativeElement;
          el?.focus({ preventScroll: true });
          el?.scrollIntoView?.({ block: 'start', behavior: 'instant' });
        },
        { injector: this.injector },
      );
    });
  }
  changeMode(baggage: 'estimate' | 'carry') {
    if (this.busy() || this.comparison().request.baggage === baggage) return;
    this.confirmed.set(this.comparison().days.map(() => false));
    this.switchMode.emit(baggage);
  }
  chooseEvening() {
    const plan = this.evening();
    if (this.busy() || this.showLocations() || !this.reviewed() || !plan || plan.gap < 0) return;
    this.chooseDay.emit({ ...this.comparison().request, baggage: 'room' });
  }
  confirm(index: number, value: boolean) {
    this.confirmed.update((values) => values.map((v, i) => (i === index ? value : v)));
  }
  choose(index: number) {
    if (
      this.busy() ||
      this.showLocations() ||
      !this.days()[index]?.walk ||
      (this.storage() && !this.confirmed()[index])
    )
      return;
    this.chooseDay.emit({
      ...this.comparison().request,
      baggage: this.storage() ? 'hotel' : 'carry',
      ...(index === 1 ? { afterCheckout: true as const } : {}),
    });
  }
}
