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
import type { TripBrief } from '@travel/api-client';
import { TripOptionCardComponent } from './trip-option-card.component';
import { comparisonNames, savings } from './trip-option-comparison';
import { walkDay } from './trip-option-refinement';
import {
  type PlaceMark,
  placeName,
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
  readonly requiredDays = input.required<number[]>();
  readonly invalidEstimates = input(false);
  readonly edit = output<WalkDraft>();
  readonly rebuild = output<void>();
  readonly accept = output<void>();
  readonly returnRequested = output<void>();
  readonly names = computed(() => comparisonNames(this.options()));
  readonly places = computed(() => this.session().places);
  readonly base = computed(() => this.session().previous?.target ?? this.session().original ?? 0);
  readonly original = computed(() => this.session().previous?.option ?? this.options()[this.base()]);
  readonly target = computed(() => this.options()[this.session().target]);
  readonly result = computed(() => this.session().candidate?.preview.option);
  readonly difference = computed(() => savings([this.original(), this.target()]));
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
        after: names(next?.stops ?? []),
        lost: !!day.stops.length && !next?.stops.length,
        start: next?.stops[0]?.start,
        end: next?.stops.at(-1)?.end,
      };
    }),
  );
  private readonly injector = inject(Injector);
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
    const { original, pinned, excluded } = this.session();
    const next = {
      original,
      target,
      pinned: pinned.filter((p) => p !== id),
      excluded: excluded.filter((p) => p !== id),
    };
    if (id && mark && !this.session()[mark].includes(id)) next[mark].push(id);
    this.edit.emit(next);
  }
}
