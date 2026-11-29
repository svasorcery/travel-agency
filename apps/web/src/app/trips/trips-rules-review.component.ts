import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  HostListener,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import {
  type TripBrief,
  type TripInterest,
  type TripOptionAvailability,
  type TripRulesCandidate,
  TripsBriefRequestError,
  TripsRulesApiService,
  tripCities,
  tripCurrencies,
  tripInterests,
  tripPaces,
} from '@travel/api-client';
import { EMPTY, from, type Subscription, switchMap } from 'rxjs';
import {
  type BriefPatch,
  briefProblem,
  type Choice,
  type Choices,
  formatRow,
  inspectRow,
  type RuleRow,
  rowNames,
  rowPatch,
  rowProblem,
  ruleRows,
  valueLabels,
} from './trips-rules-review';
import { TripsStateService } from './trips-state.service';

interface Review {
  ticket: object;
  candidate: TripRulesCandidate;
  accepted: Choices;
  brief: TripBrief;
  sources: Choices;
}
interface Confirmation {
  ticket: object;
  brief: TripBrief;
  sources: Choices;
}
export type ApplyRuleReview = (ticket: object, previous: TripBrief, next: TripBrief) => object | null;
@Component({
  selector: 'app-trips-rules-review',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './trips-rules-review.component.html',
  styleUrl: './trips-rules-review.component.scss',
})
export class TripsRulesReviewComponent {
  readonly draft = input.required<TripBrief>();
  readonly profile = input.required<TripOptionAvailability>();
  readonly applyReview = input.required<ApplyRuleReview>();
  readonly editor = inject(TripsStateService);
  private readonly api = inject(TripsRulesApiService);
  private readonly availableScope = signal<object | null>(null);
  private readonly chosenScope = signal<object | null>(null);
  readonly available = computed(
    () =>
      !!this.availableScope() &&
      this.availableScope() === this.editor.itineraryContext() &&
      this.editor.selectedId() === null,
  );
  readonly active = computed(
    () => this.available() && !!this.chosenScope() && this.chosenScope() === this.editor.itineraryContext(),
  );
  readonly text = signal('');
  readonly message = signal('');
  readonly pending = signal<object | null>(null);
  readonly review = signal<Review | null>(null);
  readonly confirmation = signal<Confirmation | null>(null);
  readonly allowed = computed(() => {
    const confirmed = this.confirmation();
    return (
      !this.active() ||
      (!!confirmed && confirmed.brief === this.draft() && this.editor.isBriefTicketCurrent(confirmed.ticket))
    );
  });
  readonly stale = computed(() => !!this.review() && !this.editor.isBriefTicketCurrent(this.review()!.ticket));
  readonly cities = tripCities;
  readonly currencies = tripCurrencies;
  readonly interests = tripInterests;
  readonly paces = tripPaces;
  readonly rowNames = rowNames;
  readonly ruleRows = ruleRows;
  readonly labels = valueLabels;
  readonly format = formatRow;
  readonly choices = signal<Choices>({});
  readonly edits = signal<Partial<Record<RuleRow, BriefPatch>>>({});
  private request?: Subscription;
  readonly rows = computed(() => {
    const review = this.review();
    if (!review) return [];
    const draft = this.draft();
    return ruleRows.map((row) => {
      const info = inspectRow(row, review.candidate, this.text());
      const choice = this.choices()[row];
      const accepted = review.accepted[row];
      const current = rowPatch(row, draft);
      const edit = this.edits()[row];
      let patch = current;
      if (choice === 'phrase' && info.proposal) patch = info.proposal;
      else if (choice === 'correct' && edit) patch = edit;
      else if (choice === 'none') patch = { ...current, totalBudget: null };
      const mismatch = !!info.proposal && JSON.stringify(info.proposal) !== JSON.stringify(current);
      const needChoice = !choice && !accepted && (info.blocked || mismatch);
      const invalid =
        choice === 'correct' && !edit
          ? 'Введите исправленное значение.'
          : choice === 'correct' && row === 'budget' && info.blocked && patch.totalBudget === null
            ? 'Укажите сумму или выберите «Без бюджета».'
            : rowProblem(row, patch, this.profile());
      const problem =
        invalid ||
        (needChoice
          ? info.requiresChange
            ? 'Явно измените пожелание для этого примера.'
            : row === 'budget'
              ? 'Подтвердите сумму и валюту или выберите «Без бюджета».'
              : 'Выберите значение для поездки.'
          : null);
      const source = this.currentSource(row, review);
      const selectedSource = !choice || choice === 'form' ? source : choice;
      return { ...info, choice, source, selectedSource, current, patch, problem };
    });
  });
  readonly canTransfer = computed(() => !this.stale() && this.rows().some((r) => !!r.choice && !r.problem));
  readonly canConfirm = computed(() => {
    const rows = this.rows();
    return (
      !!rows.length &&
      !this.stale() &&
      rows.every((r) => !r.problem) &&
      !briefProblem(Object.assign({}, this.draft(), ...rows.map((r) => r.patch)), this.profile())
    );
  });
  readonly confirmedProblem = computed(() => (this.confirmation() ? briefProblem(this.draft(), this.profile()) : null));
  readonly hasSuggestions = computed(() => this.rows().some((row) => !!row.proposal));
  readonly notices = computed(
    () =>
      this.review()?.candidate.issues.filter(
        (i) => i.code === 'unsupportedAction' || i.code === 'unsupportedBooking',
      ) ?? [],
  );

  constructor() {
    effect((onCleanup) => {
      const scope = this.editor.itineraryContext();
      if (!scope || this.editor.selectedId() !== null) return;
      const epoch = this.editor.auth.identityEpoch();
      const read = untracked(() =>
        from(this.editor.auth.accessToken())
          .pipe(switchMap((token) => (scope === this.editor.itineraryContext() ? this.api.availability(token) : EMPTY)))
          .subscribe({
            next: () => {
              if (scope === this.editor.itineraryContext()) this.availableScope.set(scope);
            },
            error: (e) => {
              if (
                scope === this.editor.itineraryContext() &&
                e instanceof TripsBriefRequestError &&
                e.kind === 'unauthenticated'
              )
                this.editor.auth.deny(epoch);
            },
          }),
      );
      onCleanup(() => {
        read.unsubscribe();
        this.availableScope.set(null);
        this.clear();
      });
    });
    effect(() => {
      const ticket = this.pending();
      if (ticket && !this.editor.isBriefTicketCurrent(ticket))
        untracked(() => {
          this.request?.unsubscribe();
          this.pending.set(null);
          this.message.set('Форма изменилась во время разбора. Сверьте текст и нажмите «Разобрать» снова.');
        });
    });
    inject(DestroyRef).onDestroy(() => this.clear());
  }
  private clear(): void {
    this.request?.unsubscribe();
    this.pending.set(null);
    this.review.set(null);
    this.confirmation.set(null);
    this.choices.set({});
    this.edits.set({});
    this.text.set('');
    this.message.set('');
    this.chosenScope.set(null);
  }
  changeMode(local: boolean): void {
    if (this.editor.optionSave.phase() || (local && !this.available())) return;
    this.clear();
    this.editor.invalidateBriefTickets();
    if (local) this.chosenScope.set(this.editor.itineraryContext());
  }
  changeText(value: string): void {
    if (!this.active() || this.editor.optionSave.phase()) return;
    this.changeMode(true);
    this.text.set(value);
  }
  parse(): void {
    if (!this.active() || this.pending() || !this.text().trim() || this.editor.optionSave.phase()) return;
    this.changeText(this.text());
    const ticket = this.editor.captureBriefTicket();
    if (!ticket) return;
    const epoch = this.editor.auth.identityEpoch();
    const request = { requestId: crypto.randomUUID(), rulesVersion: 1 as const, text: this.text() };
    const current = () => this.pending() === ticket && this.active() && this.editor.isBriefTicketCurrent(ticket);
    this.pending.set(ticket);
    this.message.set('Разбираем поля…');
    this.request = from(this.editor.auth.accessToken())
      .pipe(switchMap((token) => (current() ? this.api.candidate(request, token) : EMPTY)))
      .subscribe({
        next: (candidate) => {
          if (!current()) return;
          this.pending.set(null);
          this.review.set({ ticket, candidate, accepted: {}, brief: this.draft(), sources: {} });
          this.message.set('Сверьте значения поездки.');
        },
        error: (error) => {
          if (!current()) return;
          this.pending.set(null);
          const kind = error instanceof TripsBriefRequestError ? error.kind : 'invalid';
          if (kind === 'disabled') {
            this.changeMode(false);
            this.availableScope.set(null);
            return;
          }
          if (kind === 'unauthenticated') this.editor.auth.deny(epoch);
          this.message.set(
            kind === 'busy' || kind === 'deadline'
              ? 'Разбор занят или время ожидания истекло. Повторите по кнопке или заполните форму вручную.'
              : kind === 'invalid' || kind === 'oversize'
                ? 'Проверьте текст. Можно отправить до 1000 символов.'
                : 'Разбор сейчас недоступен. Можно продолжить в ручном режиме.',
          );
        },
      });
  }
  choose(row: RuleRow, value: Choice): void {
    const info = this.rows().find((r) => r.row === row);
    if (!info || this.stale() || this.editor.optionSave.phase()) return;
    if (
      (value === 'phrase' && !info.proposal) ||
      (value === 'form' && (info.requiresChange || (row === 'budget' && !this.draft().totalBudget))) ||
      (value === 'none' && row !== 'budget')
    )
      return;
    this.choices.update((choices) => ({ ...choices, [row]: value }));
  }
  useAll(): void {
    for (const row of this.rows()) if (row.proposal) this.choose(row.row, 'phrase');
  }
  edit(row: RuleRow, patch: BriefPatch): void {
    if (this.stale() || this.choices()[row] !== 'correct') return;
    this.edits.update((edits) => ({ ...edits, [row]: { ...rowPatch(row, this.draft()), ...edits[row], ...patch } }));
  }
  editInterest(interest: TripInterest, checked: boolean): void {
    const values = this.edits().interests?.interests ?? this.draft().interests;
    this.edit('interests', { interests: checked ? [...values, interest] : values.filter((i) => i !== interest) });
  }
  source(choice: Choice | undefined): string {
    return choice === 'phrase'
      ? 'из фразы'
      : choice === 'correct' || choice === 'none'
        ? 'исправлено вами'
        : 'из формы';
  }
  confirmedSource(row: RuleRow): string {
    const confirmation = this.confirmation();
    if (!confirmation) return '';
    return this.source(this.currentSource(row, confirmation));
  }
  private currentSource(row: RuleRow, previous: Pick<Confirmation, 'brief' | 'sources'>): Choice {
    return this.unchanged(row, previous.brief) ? (previous.sources[row] ?? 'form') : 'correct';
  }
  private unchanged(row: RuleRow, previous: TripBrief): boolean {
    return JSON.stringify(rowPatch(row, this.draft())) === JSON.stringify(rowPatch(row, previous));
  }
  changeTitle(change: () => void): void {
    const confirmed = this.confirmation();
    const preserve = confirmed && this.active() && this.editor.isBriefTicketCurrent(confirmed.ticket);
    change();
    // The optional save title is outside the structured brief sent to preview.
    if (!preserve || confirmed.brief !== this.draft()) return;
    const ticket = this.editor.captureBriefTicket();
    if (ticket) this.confirmation.set({ ...confirmed, ticket });
  }
  refresh(): void {
    const review = this.review(),
      ticket = this.editor.captureBriefTicket();
    if (!this.active() || !review || !ticket) return;
    const accepted = { ...review.accepted },
      sources = { ...review.sources };
    for (const row of ruleRows) {
      if (this.unchanged(row, review.brief)) continue;
      delete accepted[row];
      sources[row] = 'correct';
    }
    this.review.set({ ...review, ticket, accepted, brief: this.draft(), sources });
    this.choices.set({});
    this.edits.set({});
    this.message.set('Сверьте значения обновлённой формы.');
  }
  transfer(finish: boolean): void {
    const review = this.review();
    if (
      !this.active() ||
      !review ||
      (finish ? !this.canConfirm() : !this.canTransfer()) ||
      !this.editor.isBriefTicketCurrent(review.ticket)
    )
      return;
    const next = { ...this.draft() },
      accepted = { ...review.accepted },
      sources = { ...review.sources },
      remaining = { ...this.choices() };
    for (const row of this.rows()) {
      if (!row.choice || row.problem) continue;
      Object.assign(next, row.patch);
      accepted[row.row] = row.choice;
      sources[row.row] = row.selectedSource;
      delete remaining[row.row];
    }
    const ticket = this.applyReview()(review.ticket, this.draft(), next);
    if (!ticket || !this.editor.isBriefTicketCurrent(ticket)) {
      this.editor.invalidateBriefTickets();
      this.message.set('Перенос прерван. Сверьте текущую форму.');
      return;
    }
    if (finish) {
      this.review.set(null);
      this.text.set('');
      this.confirmation.set({ ticket, brief: next, sources });
      this.message.set('Поля подтверждены. Можно подобрать вариант.');
      this.choices.set({});
      this.edits.set({});
    } else {
      this.review.set({ ...review, ticket, accepted, brief: next, sources });
      this.choices.set(remaining);
      this.message.set('Выбранные поля перенесены. Остальные вопросы остаются на сверке.');
    }
  }
  reconfirm(): void {
    const old = this.confirmation(),
      ticket = this.editor.captureBriefTicket();
    if (!this.active() || !old || !ticket || this.confirmedProblem()) return;
    const sources = { ...old.sources };
    for (const row of ruleRows) sources[row] = this.currentSource(row, old);
    this.confirmation.set({ ticket, brief: this.draft(), sources });
    this.message.set('Текущие поля подтверждены. Можно подобрать вариант.');
  }
  @HostListener('window:pagehide') pagehide(): void {
    this.editor.invalidateBriefTickets();
    this.clear();
  }
  @HostListener('window:pageshow', ['$event']) pageshow(event: PageTransitionEvent): void {
    if (event.persisted) this.pagehide();
  }
}
