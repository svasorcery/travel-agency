import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type ElementRef,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  viewChild,
} from '@angular/core';
import { type TripWorkspacePlan, tripDecimal } from '@travel/api-client';
import { compareHotelCost, type HotelCostDraft } from './trip-hotel-cost';
import { readTripRates, TRIP_RATE_EXAMPLE, type TripRate, type TripRates } from './trip-hotel-rates';
import { type MeetingCalendar, meetingJourneys } from './trip-meeting-journeys';
import { displayAmount } from './trip-option-comparison';
import { clock, minute } from './trip-walk-calendar';
import type { WalkLocation } from './trip-walk-locations';
import type { WalkingOption } from './trip-walk-rebuild';

@Component({
  selector: 'app-trip-hotel-cost',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './trip-hotel-cost.component.html',
  styleUrl: './trip-hotel-cost.component.scss',
})
export class TripHotelCostComponent {
  readonly plan = input.required<TripWorkspacePlan>();
  readonly prior = input.required<WalkingOption>();
  readonly saved = input.required<WalkLocation>();
  readonly hotel = input.required<WalkLocation>();
  readonly calendar = input.required<MeetingCalendar>();
  readonly storage = input.required<boolean>();
  readonly pending = input.required<boolean>();
  readonly closed = output<void>();
  readonly clock = clock;
  readonly expenses = [
    { key: 'meals', label: 'Питание' },
    { key: 'transfers', label: 'Трансфер' },
  ] as const;
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');

  // Baggage recalculation replaces the timings, but not the selected entrance.
  private readonly key = computed(() => this.hotel().key);
  readonly meetings = linkedSignal(() => {
    this.key();
    return 'unknown';
  });
  readonly draft = linkedSignal<HotelCostDraft>(() => {
    this.key();
    const estimates = this.plan().expenseEstimates;
    return {
      mode: 'more',
      amount: '',
      meals: estimates?.meals ?? '',
      transfers: estimates?.transfers ?? '',
      excludedBlockIds: [],
    };
  });
  private readonly example = inject(TRIP_RATE_EXAMPLE, { optional: true });
  readonly canInspect = computed(() => !!this.example && this.key() === 'moika' && this.plan().brief.adults === 2);
  readonly preview = linkedSignal({
    source: () => [this.key(), this.plan()],
    computation: (): TripRates | null => null,
  });
  readonly rate = linkedSignal({
    source: this.preview,
    computation: (): TripRate | null => null,
  });
  readonly checkIn = linkedSignal(() => {
    this.rate();
    return '';
  });
  readonly mapped = computed(() => this.rate()?.entrance === this.key());
  readonly timeIssue = computed(() => {
    if (!this.rate()) return '';
    if (!this.mapped()) return 'Вход не подтверждён. Можно сравнить только расходы.';
    const time = this.checkIn();
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
      return 'Укажите предполагаемое время заселения, чтобы проверить встречи.';
    const prior = this.prior();
    const earliest = minute(prior.flight.outbound.arrivesAt.slice(11, 16)) + prior.arrivalTransferMinutes;
    if (minute(time) < earliest) return `По условиям поездки вы приедете в гостиницу только в ${clock(earliest)}.`;
    if (minute(time) + 15 >= 1440) return 'Оформление не закончится в день заезда.';
    return '';
  });
  constructor() {
    effect((onCleanup) => {
      const current = this.preview();
      if (!current?.expiresAt) return;
      const timer = setTimeout(() => this.expire(current), Math.max(0, current.expiresAt - Date.now()));
      onCleanup(() => clearTimeout(timer));
    });
  }
  private expire(current: TripRates) {
    if (this.preview() === current)
      this.preview.set({ choices: [], expiresAt: 0, message: 'Срок примера истёк. Откройте тарифы заново.' });
  }
  inspectRates() {
    if (!this.example || !this.canInspect() || this.pending()) return;
    this.preview.set(readTripRates(this.example(), this.plan().brief, Date.now()));
  }
  selectRate(rate: TripRate) {
    const current = this.preview();
    if (!current || this.pending() || !current.choices.includes(rate)) return;
    if (Date.now() >= current.expiresAt) {
      this.expire(current);
      return;
    }
    this.rate.set(rate);
  }
  readonly costs = computed(() => {
    const selected = this.rate();
    const draft = this.draft();
    return compareHotelCost(
      this.prior(),
      this.plan(),
      selected ? { ...draft, mode: 'price', amount: selected.price ? tripDecimal(selected.price.total) : '' } : draft,
    );
  });
  readonly fixed = computed(() => this.meetings() === 'fixed');
  readonly outbound = linkedSignal(() => {
    this.key();
    return '';
  });
  readonly inbound = linkedSignal(() => {
    this.key();
    return '';
  });
  readonly rides = computed(() => {
    if (this.timeIssue() || !(this.fixed() || (this.rate() && this.meetings() === 'move'))) return null;
    const calendar = this.calendar();
    const checked = this.rate()
      ? { ...calendar, checkInAt: `${this.plan().brief.startDate}T${this.checkIn()}` }
      : calendar;
    return meetingJourneys(
      checked,
      this.hotel().days[1].result,
      this.hotel().duration,
      this.fixed() ? this.outbound() : '0',
      this.fixed() ? this.inbound() : '0',
    );
  });
  changeMeetings(value: string) {
    if (this.fixed() !== (value === 'fixed')) {
      this.outbound.set('');
      this.inbound.set('');
      this.edit('transfers', '');
    }
    this.meetings.set(value);
  }
  readonly walking = computed(() => this.hotel().walking - this.saved().walking);
  readonly impact = computed(() => {
    if (this.meetings() !== 'move' || this.rate()) return null;
    const source = this.saved().days,
      target = this.hotel().days;
    const changes: string[] = [];
    const periods = ['до заселения', 'после встреч', 'после выезда'];
    let comparable = 0;
    let fits = false;
    for (const [i, day] of source.entries()) {
      const a = day.result,
        b = target[i].result;
      if (!a || !b) continue;
      comparable++;
      const savedFits = a.margin >= 0;
      const alternativeFits = b.margin >= 0;
      fits ||= alternativeFits;
      if (savedFits !== alternativeFits) {
        changes.push(
          alternativeFits ? `Появится время для прогулки ${periods[i]}.` : `Прогулка ${periods[i]} уже не поместится.`,
        );
      }
    }
    const current = source[1].result,
      other = target[1].result;
    const { entries, secondBlockId } = this.calendar();
    const second = entries.find((b) => b.blockId === secondBlockId);
    const start = second ? minute(second.start) : null;
    const evening =
      current && other
        ? {
            current,
            other,
            limits:
              start === null
                ? []
                : [this.saved(), this.hotel()].map((location) => {
                    const finish = current.deadline - location.duration - 15;
                    return { name: location.name, finish: finish > start ? clock(finish) : null };
                  }),
          }
        : null;
    return { changes, comparable, fits, evening, morning: current && current.margin < 0 ? source[0].result : null };
  });

  focus() {
    const el = this.heading()?.nativeElement;
    el?.focus({ preventScroll: true });
    el?.scrollIntoView?.({ block: 'start', behavior: 'instant' });
  }
  mode(value: string) {
    if (value === 'price' || value === 'less' || value === 'more')
      this.draft.update((d) => ({ ...d, mode: value, amount: '' }));
  }
  edit(field: 'amount' | 'meals' | 'transfers', value: string) {
    this.draft.update((d) => ({ ...d, [field]: value }));
  }
  toggle(id: string) {
    this.draft.update((d) => ({
      ...d,
      excludedBlockIds: d.excludedBlockIds.includes(id)
        ? d.excludedBlockIds.filter((x) => x !== id)
        : [...d.excludedBlockIds, id],
    }));
  }
  rub(amount: bigint) {
    return displayAmount(tripDecimal(amount < 0n ? -amount : amount), 'RUB');
  }
  delta(amount: bigint) {
    if (amount === 0n) return 'без изменения цены';
    return `на ${this.rub(amount)} ${amount > 0n ? 'дороже' : 'дешевле'}`;
  }
  balance(value: bigint, partial: boolean) {
    if (value < 0n) return `Превышение ${partial ? 'минимум ' : ''}на ${this.rub(value)}`;
    if (value === 0n) return 'Учтённые расходы равны бюджету';
    return `Остаток по оценкам ${this.rub(value)}`;
  }
}
