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
  type TripInterest,
  type TripOptionAvailability,
  TripsBriefRequestError,
  TripsRulesApiService,
  tripCities,
  tripCurrencies,
  tripInterests,
  tripPaces,
} from '@travel/api-client';
import { EMPTY, from, type Subscription, switchMap } from 'rxjs';
import {
  formFields,
  mergeAnswer,
  questions,
  type ReviewField,
  type ReviewFields,
  reviewRow,
  sameValue,
} from './trips-clarification';
import { combineConditions, conditionConflicts, conditionsInTurn, type TripCondition } from './trips-conditions';
import {
  type BriefPatch,
  briefProblem,
  type Choice,
  type Choices,
  formatRow,
  type RuleRow,
  rowNames,
  rowPatch,
  ruleRows,
  valueLabels,
} from './trips-rules-review';
import { TripsStateService } from './trips-state.service';

interface Review {
  ticket: object;
  fields: ReviewFields;
  brief: TripBrief;
  notice: boolean;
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
  readonly weekendExample = input<{ startDate: string; endDate: string; label: string } | null>();
  readonly applyReview = input.required<ApplyRuleReview>();
  readonly confirmed = output<void>();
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
      (!!confirmed &&
        !this.conflict() &&
        confirmed.brief === this.draft() &&
        this.editor.isBriefTicketCurrent(confirmed.ticket))
    );
  });
  readonly stale = computed(() => {
    const review = this.review();
    return !!review && !this.editor.isBriefTicketCurrent(review.ticket);
  });
  readonly cities = tripCities;
  readonly currencies = tripCurrencies;
  readonly interests = tripInterests;
  readonly paces = tripPaces;
  readonly rowNames = rowNames;
  readonly ruleRows = ruleRows;
  readonly labels = valueLabels;
  readonly format = formatRow;
  readonly questions = questions;
  readonly unsaved = computed(() => !!this.text() || !!this.review());
  readonly unavailable = signal(false);
  private request?: Subscription;
  private manual: Choices = {};
  readonly conditions = signal<TripCondition[]>([]);
  private readonly proposedRows = computed(() => {
    const review = this.review();
    return review ? ruleRows.map((row) => reviewRow(row, review.fields, this.draft(), this.profile())) : [];
  });
  private readonly conflicts = computed(() => {
    const proposed = this.proposedRows().map((r) => r.patch);
    return conditionConflicts(this.conditions(), Object.assign({}, this.draft(), ...proposed));
  });
  readonly conflict = computed(() => this.conflicts()[0]);
  readonly rows = computed(() =>
    this.proposedRows().map((row) => {
      const conflict = this.conflicts().find((c) => c.condition.row === row.row);
      return conflict ? { ...row, canSelectTogether: false, problem: conflict.message } : row;
    }),
  );
  readonly question = computed(() => this.rows().find((row) => row.problem));
  readonly conditionLabels = computed(() =>
    this.conditions()
      .map((c) => c.label)
      .join(' · '),
  );
  readonly weekendRequested = computed(() => this.conditions().some((c) => c.kind === 'weekend'));
  readonly suggestedWeekend = computed(() => {
    const weekend = this.weekendExample();
    if (!weekend || !this.weekendRequested()) return null;
    const dates = this.conditions().filter((condition) => condition.row === 'dates');
    return conditionConflicts(dates, weekend).length ? null : weekend;
  });
  readonly locked = computed(
    () => this.stale() || !!this.pending() || !!this.text().trim() || !!this.editor.optionSave.phase(),
  );
  readonly canTransfer = computed(() => !this.locked() && this.rows().some((r) => !!r.choice && !r.problem));
  readonly canConfirm = computed(() => {
    const rows = this.rows();
    return (
      !!rows.length &&
      !this.conflict() &&
      !this.locked() &&
      rows.every((r) => !r.problem && !r.needsSelection) &&
      !briefProblem(Object.assign({}, this.draft(), ...rows.map((r) => r.patch)), this.profile())
    );
  });
  readonly confirmedProblem = computed(() =>
    this.confirmation() ? (this.conflict()?.message ?? briefProblem(this.draft(), this.profile())) : null,
  );
  readonly hasSuggestions = computed(() => this.rows().some((row) => row.canSelectTogether));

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
        this.manual = {};
        this.unavailable.set(false);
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
    this.text.set('');
    this.message.set('');
    this.conditions.set([]);
    this.chosenScope.set(null);
  }
  changeMode(local: boolean): void {
    if (this.editor.optionSave.phase() || (local && !this.available())) return;
    this.clear();
    this.editor.invalidateBriefTickets();
    if (local) this.chosenScope.set(this.editor.itineraryContext());
  }
  markManual(key: keyof TripBrief): void {
    const row =
      key === 'startDate' || key === 'endDate' ? 'dates' : key === 'totalBudget' || key === 'currency' ? 'budget' : key;
    this.manual[row] = 'correct';
  }
  changeText(value: string): void {
    if (!this.active() || this.editor.optionSave.phase()) return;
    this.request?.unsubscribe();
    this.pending.set(null);
    const confirmed = this.confirmation();
    if (confirmed) {
      this.editor.invalidateBriefTickets();
      const ticket = this.editor.captureBriefTicket();
      if (!ticket) return;
      const sources: Choices = {};
      for (const row of ruleRows) sources[row] = this.currentSource(row, confirmed);
      this.review.set({ ticket, fields: formFields(this.draft(), sources), brief: this.draft(), notice: false });
      this.confirmation.set(null);
    }
    this.message.set('');
    this.text.set(value);
  }
  parse(): void {
    if (!this.active() || this.pending() || this.stale() || !this.text().trim() || this.editor.optionSave.phase())
      return;
    const review = this.review();
    const ticket = this.editor.captureBriefTicket();
    if (!ticket) return;
    const asked = this.conflict()?.condition.row ?? this.question()?.row;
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
          const incoming = conditionsInTurn(request.text, candidate.issues);
          const conditions = combineConditions(this.conditions(), incoming, request.text);
          if (!conditions) {
            this.message.set(
              'Слишком много условий. Последний ответ не применён. Сократите его или начните разбор заново.',
            );
            return;
          }
          const { fields, understood } = mergeAnswer(
            review?.fields ?? formFields(this.draft(), this.manual),
            this.draft(),
            candidate,
            request.text,
            asked,
            incoming,
          );
          const notice =
            !!review?.notice ||
            candidate.issues.some((i) => i.code === 'unsupportedAction' || i.code === 'unsupportedBooking');
          this.conditions.set(conditions);
          this.review.set({ ticket, fields, brief: this.draft(), notice });
          this.text.set('');
          this.message.set(
            understood || incoming.length
              ? 'Сверьте значения поездки.'
              : 'Не удалось выделить параметры. Ответьте иначе или выберите значения вручную.',
          );
        },
        error: (error) => {
          if (!current()) return;
          this.pending.set(null);
          const kind = error instanceof TripsBriefRequestError ? error.kind : 'invalid';
          if (kind === 'disabled') {
            this.changeMode(false);
            this.availableScope.set(null);
            this.unavailable.set(true);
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
  release(condition: TripCondition): void {
    if (!this.active() || this.locked() || condition !== this.conflict()?.condition) return;
    this.conditions.update((items) => items.filter((item) => item !== condition));
    this.message.set('Снято условие «' + condition.label + '». Проверьте остальные параметры.');
  }
  reviseDates(condition: TripCondition): void {
    if (!this.active() || this.locked() || condition !== this.conflict()?.condition || condition.row !== 'dates')
      return;
    const review = this.review();
    if (!review) return;
    const dates = review.fields.dates;
    // Discard the pending pair only. A transferred value stays in the form.
    this.updateField('dates', { source: dates?.source, choice: 'correct' });
    this.message.set('Условие «' + condition.label + '» осталось. Укажите новые даты с годом.');
  }
  private updateField(row: RuleRow, next: ReviewField): void {
    const review = this.review();
    if (!review || !this.active() || this.locked()) return;
    this.review.set({ ...review, fields: { ...review.fields, [row]: next } });
  }
  choose(row: RuleRow, value: Choice): void {
    const info = this.rows().find((r) => r.row === row);
    if (
      !info ||
      (value === 'phrase' && !info.proposal) ||
      (value === 'form' && (info.requiresChange || (row === 'budget' && !this.draft().totalBudget))) ||
      (value === 'none' && row !== 'budget')
    )
      return;
    this.updateField(row, { ...this.review()?.fields[row], choice: value });
  }
  answer(row: RuleRow, value: BriefPatch): void {
    this.choose(row, 'correct');
    this.edit(row, value);
  }
  keepPrevious(row: RuleRow): void {
    const previous = this.review()?.fields[row]?.previous;
    if (!previous || !this.rows().find((r) => r.row === row)?.prior) return;
    this.updateField(row, { ...previous, choice: previous.choice ?? (previous.accepted ? 'form' : 'phrase') });
  }
  useAll(): void {
    for (const row of this.rows()) if (row.canSelectTogether) this.choose(row.row, 'phrase');
  }
  edit(row: RuleRow, patch: BriefPatch): void {
    const field = this.review()?.fields[row];
    if (field?.choice !== 'correct') return;
    this.updateField(row, { ...field, edit: { ...rowPatch(row, this.draft()), ...field.edit, ...patch } });
  }
  editInterest(interest: TripInterest, checked: boolean): void {
    const values = this.review()?.fields.interests?.edit?.interests ?? this.draft().interests;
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
    return sameValue(rowPatch(row, this.draft()), rowPatch(row, previous));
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
    const fields = { ...review.fields };
    for (const row of ruleRows) {
      if (this.unchanged(row, review.brief)) continue;
      const evidence = fields[row]?.evidence;
      const current = rowPatch(row, this.draft());
      const accepted = !evidence?.blocked && (!evidence?.proposal || sameValue(evidence.proposal, current));
      fields[row] = {
        evidence,
        source: 'correct',
        accepted,
        previous: accepted ? undefined : { accepted: true, source: 'correct' },
      };
    }
    this.review.set({ ...review, ticket, fields, brief: this.draft() });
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
    const next = { ...this.draft() };
    const fields = { ...review.fields };
    const sources: Choices = {};
    for (const row of this.rows()) {
      sources[row.row] = row.selectedSource;
      if (!row.choice || row.problem) continue;
      Object.assign(next, row.patch);
      fields[row.row] = { accepted: true, source: row.selectedSource };
    }
    const ticket = this.applyReview()(review.ticket, this.draft(), next);
    if (!ticket || !this.editor.isBriefTicketCurrent(ticket)) {
      this.editor.invalidateBriefTickets();
      this.message.set('Перенос прерван. Сверьте текущую форму.');
      return;
    }
    for (const row of this.rows()) if (row.choice && !row.problem) this.manual[row.row] = 'form';
    if (finish) {
      this.review.set(null);
      this.text.set('');
      this.confirmation.set({ ticket, brief: next, sources });
      this.message.set('Поля подтверждены. Перейдите к подбору ниже.');
      this.confirmed.emit();
    } else {
      this.review.set({ ...review, ticket, fields, brief: next });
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
    this.message.set('Текущие поля подтверждены. Перейдите к подбору ниже.');
    this.confirmed.emit();
  }
  @HostListener('window:pagehide') pagehide(): void {
    this.editor.invalidateBriefTickets();
    this.clear();
  }
  @HostListener('window:pageshow', ['$event']) pageshow(event: PageTransitionEvent): void {
    if (event.persisted) this.pagehide();
  }
}
