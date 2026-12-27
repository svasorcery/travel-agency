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
import type { TripBrief, TripHotelEvent } from '@travel/api-client';
import { TripOptionCardComponent } from './trip-option-card.component';
import { comparisonNames, savings } from './trip-option-comparison';
import { walkDay } from './trip-option-refinement';
import {
  defaultHotelEvent,
  eventIssue,
  hotelReturn,
  type PlaceMark,
  placeName,
  removingOnlyEvent,
  type WalkDraft,
  type WalkingOption,
  type WalkSession,
  walkPrice,
} from './trip-walk-rebuild';

@Component({
  selector: 'app-trip-walk-rebuild',
  standalone: true,
  imports: [TripOptionCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './trip-walk-rebuild.component.html',
  styleUrl: './trip-walk-rebuild.component.scss',
})
export class TripWalkRebuildComponent {
  readonly options = input.required<WalkingOption[]>();
  readonly draft = input.required<TripBrief>();
  readonly session = input.required<WalkSession>();
  readonly savedReference = input<WalkingOption>();
  readonly referenceName = computed(() =>
    this.savedReference() ? comparisonNames([this.original()])[0] : this.names()[this.base()],
  );
  readonly referenceLabel = computed(() =>
    this.savedReference() ? 'Сохранённый' : this.session().previous ? 'Принятый' : 'Исходный',
  );
  readonly requiredDays = input.required<number[]>();
  readonly invalidEstimates = input(false);
  readonly edit = output<WalkDraft>();
  readonly rebuild = output<void>();
  readonly accept = output<void>();
  readonly inspectOption = output<number>();
  readonly issue = computed(() => eventIssue(this.session().hotelEvent));
  readonly eventNames = { call: 'Созвон', meeting: 'Встреча', personal: 'Личное время' };
  readonly eventResults = computed(() =>
    this.session().outcomes?.map((row, index) => {
      const option = row.card?.preview.option;
      const itinerary = option?.days
        .filter((day) => day.stops.length)
        .map((day) => {
          const first = day.stops[0],
            last = day.stops[day.stops.length - 1];
          return {
            day: this.dayLabel(day.date),
            start: first.start,
            end: last.end,
            back: hotelReturn(option, day),
            places: day.stops.map((s) => placeName(s.title)).join(' → '),
          };
        });
      return { reason: row.reason, itinerary, name: this.names()[index], price: walkPrice(this.options()[index]) };
    }),
  );
  dayLabel(date: string) {
    return new Date(date).toLocaleDateString('ru-RU', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    });
  }
  setEvent(update: Partial<TripHotelEvent> | null) {
    const { original, target, pinned, excluded, hotelEvent } = this.session();
    this.edit.emit({
      original,
      target,
      pinned,
      excluded,
      hotelEvent: update ? { ...(hotelEvent ?? defaultHotelEvent(this.draft().endDate)), ...update } : undefined,
    });
  }
  setEventKind(kind: string) {
    if (kind === 'call' || kind === 'meeting' || kind === 'personal') this.setEvent({ kind });
  }
  readonly returnRequested = output<void>();
  readonly names = computed(() => comparisonNames(this.options()));
  readonly places = computed(() => this.session().places);
  readonly base = computed(() => this.session().previous?.target ?? this.session().original ?? 0);
  readonly original = computed(
    () => this.savedReference() ?? this.session().previous?.option ?? this.options()[this.base()],
  );
  readonly target = computed(() => this.options()[this.session().target]);
  readonly result = computed(() => this.session().candidate?.preview.option);
  readonly partyChanged = computed(() => this.original().flight.adults !== this.target().flight.adults);
  readonly difference = computed(() => (this.partyChanged() ? null : savings([this.original(), this.target()])));
  readonly summary = computed(() =>
    this.original().days.map((day, index) => {
      const next = this.result()?.days[index];
      const names = (stops: typeof day.stops) => stops.map((s) => placeName(s.title)).join(' → ') || 'Без прогулки';
      return {
        date: day.date,
        label: new Date(day.date).toLocaleDateString('ru-RU', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          timeZone: 'UTC',
        }),
        before: names(day.stops),
        beforeStart: day.stops[0]?.start,
        beforeEnd: day.stops.at(-1)?.end,
        after: names(next?.stops ?? []),
        lost: !!day.stops.length && !next?.stops.length,
        start: next?.stops[0]?.start,
        end: next?.stops.at(-1)?.end,
      };
    }),
  );
  private readonly injector = inject(Injector);
  readonly restorePair = computed(() => removingOnlyEvent(this.session()));
  private readonly comparison = viewChild<ElementRef<HTMLElement>>('comparison');
  showProgramme(index: number) {
    this.inspectOption.emit(index);
    afterNextRender(
      () => {
        if (this.session().target !== index || !this.result()) return;
        const comparison = this.comparison()?.nativeElement;
        comparison?.focus({ preventScroll: true });
        comparison?.scrollIntoView?.({ block: 'start', behavior: 'instant' });
      },
      { injector: this.injector },
    );
  }
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private readonly warning = viewChild<ElementRef<HTMLElement>>('warning');
  private readonly phase = computed(() => this.session().phase);

  constructor() {
    effect(() => {
      const phase = this.phase();
      if (phase === 'loading') return;
      afterNextRender(
        () => {
          if (this.phase() !== phase) return;
          const warning = this.warning()?.nativeElement;
          const target = warning ?? this.heading()?.nativeElement;
          target?.focus({ preventScroll: true });
          target?.scrollIntoView?.({ block: warning ? 'center' : 'start', behavior: 'instant' });
        },
        { injector: this.injector },
      );
    });
  }

  readonly price = walkPrice;
  readonly weekday = walkDay;
  change(target: number, id?: string, mark?: PlaceMark) {
    const { original, pinned, excluded, hotelEvent } = this.session();
    const next = {
      original,
      hotelEvent,
      target,
      pinned: pinned.filter((p) => p !== id),
      excluded: excluded.filter((p) => p !== id),
    };
    if (id && mark && !this.session()[mark].includes(id)) next[mark].push(id);
    this.edit.emit(next);
  }
}
