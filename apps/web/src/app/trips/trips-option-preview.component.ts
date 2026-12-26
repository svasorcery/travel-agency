import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  HostListener,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import {
  type TripBrief,
  type TripComparison,
  type TripComparisonAvailability,
  type TripOptionAvailability,
  type TripOptionPreview,
  type TripOptionSelection,
  TripsContractError,
  TripsOptionApiService,
  tripBrief,
} from '@travel/api-client';
import { EMPTY, from, type Subscription, switchMap, TimeoutError } from 'rxjs';
import { optionLabels, TripOptionCardComponent } from './trip-option-card.component';
import {
  comparisonNames,
  savings,
  selectedExpenseEstimates,
  type TripExpenseEstimates,
} from './trip-option-comparison';
import { TripOptionComparisonExpensesComponent } from './trip-option-comparison-expenses.component';
import { TripOptionComparisonSummaryComponent } from './trip-option-comparison-summary.component';
import { type Refinement, refineTrip, reviewOptions, walkDay } from './trip-option-refinement';
import { rowProblem } from './trips-rules-review';
import { TripsStateService } from './trips-state.service';

type PreviewState = {
  ticket: object;
  draft: TripBrief;
  busy: boolean;
  message: string;
  result: TripOptionPreview | null;
  selection: TripOptionSelection | null;
  comparison?: TripComparison;
  estimates?: TripExpenseEstimates[];
  choice?: number;
  refinement?: Refinement;
  pendingRefinement?: boolean;
};
@Component({
  selector: 'app-trips-option-preview',
  standalone: true,
  imports: [TripOptionCardComponent, TripOptionComparisonExpensesComponent, TripOptionComparisonSummaryComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './trips-option-preview.component.html',
  styleUrl: './trips-option-preview.component.scss',
})
export class TripsOptionPreviewComponent {
  readonly draft = input.required<TripBrief>();
  readonly allowSelection = input<() => boolean>(() => true);
  readonly allowed = computed(() => this.allowSelection()());
  readonly saved = output<string>();
  readonly editor = inject(TripsStateService);
  private readonly api = inject(TripsOptionApiService);
  private readonly destroy = inject(DestroyRef);
  private readonly scope = computed(() => (this.editor.selectedId() === null ? this.editor.itineraryContext() : null));
  private readonly offer = signal<{ scope: object; value: TripOptionAvailability } | null>(null);
  readonly availability = computed(() => {
    const offer = this.offer();
    return offer && offer.scope === this.scope() ? offer.value : null;
  });
  private readonly attempt = signal<PreviewState | null>(null);
  private readonly comparisonOffer = signal<{
    parent: TripOptionAvailability;
    value: TripComparisonAvailability;
  } | null>(null);
  readonly comparisonAvailability = computed(() => {
    const offer = this.comparisonOffer();
    return offer?.parent === this.availability() ? offer?.value : null;
  });
  readonly weekendExample = computed(() => {
    const preview = this.availability();
    const comparison = this.comparisonAvailability();
    if (
      preview?.profileId !== 'spb-option' ||
      comparison?.profileId !== 'compare-spb-options' ||
      Date.parse(preview.asOfUtc) !== Date.parse(comparison.asOfUtc)
    )
      return null;
    const { startDate, endDate } = comparison;
    const saturday = new Date(startDate + 'T00:00:00Z');
    const sunday = new Date(endDate + 'T00:00:00Z');
    if (saturday.getUTCDay() !== 6 || sunday.getUTCDay() !== 0 || rowProblem('dates', { startDate, endDate }, preview))
      return null;
    const format = (day: Date, year: boolean) =>
      day.toLocaleDateString('ru-RU', {
        day: 'numeric',
        month: 'long',
        year: year ? 'numeric' : undefined,
        timeZone: 'UTC',
      });
    return { startDate, endDate, label: format(saturday, false) + ' — ' + format(sunday, true) };
  });
  readonly labels = optionLabels;
  readonly comparedOptions = computed(
    () => this.view()?.comparison?.items.flatMap((item) => (item.preview.option ? [item.preview.option] : [])) ?? [],
  );
  readonly walkDay = walkDay;
  readonly assessment = computed(() => {
    const view = this.view();
    return view?.refinement ? reviewOptions(this.comparedOptions(), view.choice, view.refinement) : null;
  });
  readonly names = computed(() => comparisonNames(this.comparedOptions()));
  readonly savingDifference = computed(() => savings(this.comparedOptions()));
  readonly expenseEstimatesForSave = computed(() => {
    const view = this.view();
    return view?.choice !== undefined && view.result?.option
      ? selectedExpenseEstimates(view.result.option, view.estimates?.[view.choice] ?? {})
      : {};
  });
  readonly view = computed(() => {
    const state = this.attempt();
    return state &&
      this.availability() &&
      this.allowed() &&
      state.draft === this.draft() &&
      this.editor.isBriefTicketCurrent(state.ticket)
      ? state
      : null;
  });
  private request?: Subscription;
  constructor() {
    effect((onCleanup) => {
      const scope = this.scope();
      if (!scope) return;
      const epoch = this.editor.auth.identityEpoch();
      const discovery = untracked(() =>
        from(this.editor.auth.accessToken())
          .pipe(switchMap((token) => (scope === this.scope() ? this.api.availability(token) : EMPTY)))
          .subscribe({
            next: (value) => {
              if (scope === this.scope()) this.offer.set({ scope, value });
            },
            error: (error) => {
              if (scope === this.scope() && error instanceof HttpErrorResponse && error.status === 401)
                this.editor.auth.deny(epoch);
            },
          }),
      );
      onCleanup(() => {
        discovery.unsubscribe();
        this.offer.set(null);
      });
    });
    effect((onCleanup) => {
      const parent = this.availability();
      if (!parent) return;
      const epoch = this.editor.auth.identityEpoch();
      const request = untracked(() =>
        from(this.editor.auth.accessToken())
          .pipe(switchMap((token) => (parent === this.availability() ? this.api.comparisonAvailability(token) : EMPTY)))
          .subscribe({
            next: (value) => {
              if (parent === this.availability()) this.comparisonOffer.set({ parent, value });
            },
            error: (error) => {
              if (parent === this.availability() && error instanceof HttpErrorResponse && error.status === 401)
                this.editor.auth.deny(epoch);
            },
          }),
      );
      onCleanup(() => {
        request.unsubscribe();
        this.comparisonOffer.set(null);
      });
    });
    effect(() => {
      if (this.attempt() && !this.view())
        untracked(() => {
          this.request?.unsubscribe();
          this.attempt.set(null);
        });
    });
    effect((onCleanup) => {
      const view = this.view();
      if (!view) return;
      const selections = view.comparison ? view.comparison.items.map((i) => i.selection) : [view.selection];
      const expiries = selections.flatMap((s) => (s ? [Date.parse(s.expiresAtUtc)] : []));
      if (!expiries.length) return;
      const remaining = Math.min(...expiries) - Date.now();
      if (remaining <= 0) {
        this.expire(view);
        return;
      }
      const timer = setTimeout(() => this.expire(view), Math.min(remaining, 2147483647));
      onCleanup(() => clearTimeout(timer));
    });
    this.destroy.onDestroy(() => this.request?.unsubscribe());
  }
  select(compare = false): void {
    const discovery = compare ? this.comparisonAvailability() : this.availability(),
      ticket = this.editor.captureBriefTicket();
    if (!discovery || !ticket || !this.allowed() || this.view()?.busy || this.editor.optionSave.phase()) return;
    this.editor.optionSave.clear();
    this.request?.unsubscribe();
    const draft = this.draft(),
      snapshot = structuredClone(draft);
    const epoch = this.editor.auth.identityEpoch();
    const update = (
      message: string,
      busy = false,
      result: TripOptionPreview | null = null,
      selection: TripOptionSelection | null = null,
    ) => this.attempt.set({ ticket, draft, busy, message, result, selection });
    if (!snapshot.originId) {
      update('Укажите город отправления в поле «Откуда».');
      return;
    }
    try {
      tripBrief(snapshot);
    } catch {
      update('Проверьте даты, число взрослых и сумму бюджета в форме.');
      return;
    }
    update(compare ? 'Сравниваем варианты поездки…' : 'Подбираем вариант поездки…', true);
    const current = () => this.view()?.ticket === ticket;
    this.request = from(this.editor.auth.accessToken())
      .pipe(
        switchMap((token) => {
          if (!current()) return EMPTY;
          return 'catalogueVersion' in discovery
            ? this.api.compare(snapshot, discovery, token)
            : this.api.preview(snapshot, discovery, token);
        }),
      )
      .subscribe({
        next: (response) => {
          if (!current()) return;
          if ('items' in response) {
            const message =
              response.outcome === 'options'
                ? response.items.length === 1
                  ? 'Подошёл один вариант поездки.'
                  : 'Доступны два варианта поездки.'
                : response.outcome === 'unsupported'
                  ? 'Параметры вне исторического примера.'
                  : 'Подходящего сочетания нет.';
            this.attempt.set({
              ticket,
              draft,
              busy: false,
              message,
              result: null,
              selection: null,
              comparison: response,
            });
          } else
            update(
              response.preview.option ? 'Вариант поездки готов.' : 'Подбор завершён.',
              false,
              response.preview,
              response.selection,
            );
        },
        error: (error) => {
          if (!current()) return;
          const status = error instanceof HttpErrorResponse ? error.status : 0;
          if (status === 401) this.editor.auth.deny(epoch);
          else if (status === 404) {
            if (compare) {
              this.comparisonOffer.set(null);
              update('Сравнение сейчас недоступно.');
            } else this.offer.set(null);
          } else
            update(
              error instanceof TripsContractError
                ? 'Ответ подбора не соответствует данным примера.'
                : error instanceof TimeoutError || status === 504
                  ? 'Время подбора истекло. Попробуйте ещё раз.'
                  : status === 429
                    ? 'Подбор занят. Попробуйте ещё раз.'
                    : status === 400 || status === 413
                      ? 'Проверьте значения полей поездки.'
                      : 'Данные для подбора сейчас недоступны.',
            );
        },
      });
  }
  updateEstimate(index: number, kind: keyof TripExpenseEstimates, value: string): void {
    const view = this.view();
    if (!view?.comparison?.items[index] || this.editor.optionSave.phase()) return;
    const estimates = [...(view.estimates ?? [])];
    estimates[index] = { ...estimates[index], [kind]: value };
    this.attempt.set({ ...view, estimates });
  }
  editRefinement(field: HTMLInputElement): void {
    const view = this.view();
    if (!view?.comparison || this.editor.optionSave.phase()) return;
    const pendingRefinement = field.value.trim().length > 0;
    if (!!view.pendingRefinement !== pendingRefinement) this.attempt.set({ ...view, pendingRefinement });
  }
  cancelRefinement(field: HTMLInputElement): void {
    field.value = '';
    this.editRefinement(field);
    field.focus();
  }
  refinementKey(event: KeyboardEvent, field: HTMLInputElement): void {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    if (!(event.repeat || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey)) this.refine(field);
  }
  refine(field: HTMLInputElement): void {
    const view = this.view();
    if (!view?.comparison?.items.length || this.editor.optionSave.phase()) return;
    const refinement = refineTrip(field.value, view.refinement?.days ?? []);
    field.value = '';
    this.attempt.set({ ...view, refinement, pendingRefinement: false });
  }
  releaseWalk(day: number): void {
    const view = this.view();
    if (!view?.refinement || view.pendingRefinement || this.editor.optionSave.phase()) return;
    const days = view.refinement.days.filter((d) => d !== day);
    this.attempt.set({ ...view, refinement: { days, state: 'review' } });
  }
  conflicts(index: number): boolean {
    return !!this.assessment()?.missing[index]?.length;
  }
  choose(index: number): void {
    const view = this.view(),
      item = view?.comparison?.items[index];
    if (!view || !item?.selection || view.pendingRefinement || this.editor.optionSave.phase() || this.conflicts(index))
      return;
    if (Date.parse(item.selection.expiresAtUtc) <= Date.now()) {
      this.expire(view);
      return;
    }
    this.attempt.set({
      ...view,
      choice: index,
      result: item.preview,
      selection: item.selection,
      refinement: view.refinement && { ...view.refinement, state: 'chosen' },
    });
  }
  async save(): Promise<void> {
    const view = this.view();
    const estimates = this.expenseEstimatesForSave();
    if (
      !view?.selection ||
      view.pendingRefinement ||
      !view.result?.option ||
      estimates === null ||
      (view.choice !== undefined && this.conflicts(view.choice))
    )
      return;
    if (Date.parse(view.selection.expiresAtUtc) <= Date.now()) {
      this.expire(view);
      return;
    }
    const scope = this.scope();
    const result = await this.editor.optionSave.begin(
      view.selection,
      this.editor.buffer()?.title ?? '',
      view.draft,
      view.result,
      Object.keys(estimates).length ? estimates : undefined,
    );
    if (scope !== this.scope()) return;
    if (result?.kind === 'saved') this.saved.emit(result.tripId);
    if (
      (result?.kind === 'selectionUnavailable' || result?.kind === 'savingUnavailable') &&
      view.comparison &&
      this.allowed() &&
      view.draft === this.draft() &&
      this.editor.isBriefTicketCurrent(view.ticket)
    ) {
      const items = view.comparison.items.map((item, index) => {
        if (!item.selection) return item;
        const unavailable =
          result.kind === 'savingUnavailable' ||
          index === view.choice ||
          Date.parse(item.selection.expiresAtUtc) <= Math.max(Date.now(), result.responseTime);
        return unavailable ? { ...item, selection: null } : item;
      });
      this.attempt.set({
        ...view,
        comparison: { ...view.comparison, items },
        selection: null,
        message:
          result.kind === 'selectionUnavailable'
            ? 'Этот вариант больше нельзя сохранить. Чтобы получить новый выбор, повторите сравнение.'
            : '',
      });
    }
  }
  private expire(view: PreviewState): void {
    if (this.attempt() !== view) return;
    const fresh = (s: TripOptionSelection | null) => (s && Date.parse(s.expiresAtUtc) > Date.now() ? s : null);
    const comparison = view.comparison;
    this.attempt.set({
      ...view,
      selection: fresh(view.selection),
      comparison: comparison
        ? { ...comparison, items: comparison.items.map((i) => ({ ...i, selection: fresh(i.selection) })) }
        : undefined,
      message: view.selection && !fresh(view.selection) ? 'Срок выбора истёк. Подберите вариант снова.' : view.message,
    });
  }
  changeTitle(change: () => void): void {
    const previous = this.view();
    change();
    if (!previous || (!previous.selection && !previous.comparison)) return;
    const ticket = this.editor.captureBriefTicket();
    if (ticket) this.attempt.set({ ...previous, ticket });
  }
  @HostListener('window:pagehide') leave(): void {
    this.request?.unsubscribe();
    this.attempt.set(null);
  }
  dateLabel(iso: string): string {
    return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
      new Date(iso),
    );
  }
}
