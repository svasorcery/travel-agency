import { HttpErrorResponse } from '@angular/common/http';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  type ElementRef,
  effect,
  Injector,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import {
  fitsHotelBlocks,
  type SavedTripOption,
  type TripComparisonAvailability,
  type TripHotelBlock,
  type TripHotelEvent,
  type TripMeetingFlexibility,
  TripsContractError,
  TripsOptionApiService,
  TripsSavedOptionsApiService,
  type TripWalkAlternative,
  type TripWalkRebuild,
  type TripWorkspacePlan,
} from '@travel/api-client';
import { firstValueFrom, forkJoin, Subject, takeUntil } from 'rxjs';
import {
  checkHotelWalk,
  type HotelWalkChoice,
  type HotelWalkReview,
  hotelWalkIssue,
  TripHotelWalkComponent,
} from './trip-hotel-walk.component';
import { alternativeRequest, eveningWalk, type MeetingReview, meetingReview, reviewedEvening } from './trip-meeting';
import { TripMeetingComponent } from './trip-meeting.component';
import { displayAmount } from './trip-option-comparison';
import { type CalendarEntry, calendarConflict, clock, laterWalk } from './trip-walk-calendar';
import { TripWalkComparisonComponent, type WalkComparison } from './trip-walk-comparison.component';
import {
  displayedPlaces,
  eventConflict,
  eventIssue,
  placeName,
  readPlaces,
  samePackage,
  type WalkDraft,
  type WalkingOption,
  type WalkSession,
  walkRequest,
} from './trip-walk-rebuild';
import { TripWalkRebuildComponent } from './trip-walk-rebuild.component';
import { tripsProblemCode } from './trips-problem';
import { TripsStateService } from './trips-state.service';

type Action = 'apply' | 'copy';
interface Session {
  ticket: object;
  plan: TripWorkspacePlan;
  discovery: TripComparisonAvailability;
  options: WalkingOption[];
  cards: NonNullable<WalkSession['candidate']>[];
  days: number[];
  source: NonNullable<TripWalkRebuild['source']>;
  draft: WalkSession;
  entries: CalendarEntry[];
  calendarEvent?: TripHotelEvent;
  outdated: TripHotelBlock[];
  meeting?: MeetingReview;
  hotelWalk?: HotelWalkReview;
  comparison?: WalkComparison;
}
export interface RevisionResult {
  id: string;
  other: string;
  action: Action;
}

function matchesEvening(
  option: WalkingOption,
  prior: WalkingOption,
  estimate: ReturnType<typeof eveningWalk> | undefined,
) {
  const plan = estimate?.schedule;
  return (
    !!plan &&
    plan.margin >= 0 &&
    reviewedEvening(prior) &&
    option.evening?.leaveMinute === plan.leave &&
    option.evening.returnMinute === plan.back &&
    JSON.stringify(option.days[1].stops) === JSON.stringify(prior.days[1].stops) &&
    option.days[0].stops.every(
      (stop, index) =>
        stop.start === plan.stops[index].start &&
        stop.end === plan.stops[index].end &&
        stop.title === prior.days[0].stops[index].title,
    )
  );
}

function walkPreference(proposal: TripMeetingFlexibility | HotelWalkChoice) {
  if (!('baggage' in proposal)) return { flexibility: proposal };
  const { afterCheckout, ...choice } = proposal;
  if (choice.baggage === 'room') return { evening: choice };
  return afterCheckout ? { afterCheckout: choice } : { beforeCheckIn: choice };
}

export function savedDraft(saved: SavedTripOption, plan: TripWorkspacePlan, options: WalkingOption[]) {
  const prior = saved.preview.option;
  if (!prior) throw new TripsContractError();
  const old = prior.hotelEvent;
  const blocks = plan.days.flatMap((day) => day.blocks.map((block) => ({ date: day.date, block })));
  const titles = { call: 'Созвон в гостинице', meeting: 'Встреча в гостинице', personal: 'Личное время в гостинице' };
  const matches = blocks.filter(({ block }) =>
    saved.eventBlockId ? block.blockId === saved.eventBlockId : old && block.title === titles[old.kind],
  );
  if (old && !saved.eventBlockId && matches.length !== 1) return null;
  const linked = matches[0];
  const event =
    linked && old
      ? { ...old, date: linked.date, start: linked.block.startTime ?? '', end: linked.block.endTime ?? '' }
      : undefined;
  const decisions = saved.decisions;
  const entries = blocks
    .flatMap(({ block, date }) => {
      if (block.blockId === linked?.block.blockId || !block.startTime || !block.endTime) return [];
      const confirmed = decisions?.hotelBlocks?.find(
        (b) => b.blockId === block.blockId && b.date === date && b.start === block.startTime && b.end === block.endTime,
      );
      return [
        {
          blockId: block.blockId,
          title: block.title,
          date,
          start: block.startTime,
          end: block.endTime,
          selected: !!confirmed,
          walkAfter: confirmed?.walkAfter ?? false,
        },
      ];
    })
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  const original = options.findIndex(
    (o) =>
      o.hotel.id === prior.hotel.id &&
      o.flight.id === prior.flight.id &&
      o.flight.outbound.arrivesAt === prior.flight.outbound.arrivesAt &&
      o.flight.outbound.departsAt === prior.flight.outbound.departsAt &&
      o.flight.inbound.departsAt === prior.flight.inbound.departsAt &&
      o.flight.inbound.arrivesAt === prior.flight.inbound.arrivesAt,
  );
  const draft: WalkSession = {
    original: original >= 0 ? original : undefined,
    target: Math.max(0, original),
    phase: 'edit',
    pinned: decisions?.pinned.map((p) => p.id) ?? [],
    excluded: decisions?.excluded.map((p) => p.id) ?? [],
    hotelEvent: event,
    places: displayedPlaces(
      [...options, prior],
      [...(decisions?.pinned ?? []), ...(decisions?.excluded ?? [])].map((p) => ({
        id: p.id,
        name: placeName(p.title),
      })),
    ),
  };
  return {
    draft,
    entries,
    calendarEvent: event,
    outdated: (decisions?.hotelBlocks ?? []).filter(
      (old) => !entries.some((b) => b.blockId === old.blockId && b.selected),
    ),
    days: decisions?.walkDates.map((date) => new Date(date).getUTCDay()) ?? [],
    source: { tripId: plan.tripId, revision: plan.revision, ...(linked ? { eventBlockId: linked.block.blockId } : {}) },
  };
}

export function reviseCall(text: string, draft: WalkSession, options: WalkingOption[]): WalkDraft | null {
  if (text.length > 500 || draft.hotelEvent?.kind !== 'call') return null;
  const normalized = text
    .trim()
    .toLowerCase()
    .replace(/ё/gu, 'е')
    .replace(/\s+/gu, ' ')
    .replace(/[.!?]+$/u, '');
  const match =
    /^(?:(?:созвон перенесли|перенеси созвон) на )(\d\d:\d\d)\s*[-–—]\s*(\d\d:\d\d)(?:(?:\. перестрой поездку, но |,? )(?:сохрани|оставь) (.+))?$/u.exec(
      normalized,
    );
  if (
    !match ||
    ![match[1], match[2]].every((value) => /^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(value)) ||
    match[1] >= match[2]
  )
    return null;
  const places = match[3]
    ? readPlaces('оставь ' + match[3], options)
    : { pinned: [] as string[], excluded: [] as string[] };
  if (!places || places.excluded.length || places.pinned.some((id) => draft.excluded.includes(id))) return null;
  return {
    original: draft.original,
    target: draft.target,
    pinned: [...new Set([...draft.pinned, ...places.pinned])],
    excluded: draft.excluded,
    hotelEvent: { ...draft.hotelEvent, start: match[1], end: match[2] },
  };
}

@Component({
  selector: 'app-trips-saved-rebuild',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TripWalkRebuildComponent, TripMeetingComponent, TripHotelWalkComponent, TripWalkComparisonComponent],
  templateUrl: './trips-saved-rebuild.component.html',
  styleUrl: './trips-saved-rebuild.component.scss',
})
export class TripsSavedRebuildComponent {
  readonly saved = input.required<SavedTripOption>();
  readonly blocked = input(false);
  readonly completed = output<RevisionResult>();
  readonly editor = inject(TripsStateService);
  private readonly api = inject(TripsOptionApiService);
  private readonly history = inject(TripsSavedOptionsApiService);
  readonly session = signal<Session | null>(null);
  readonly message = signal('');
  readonly checked = signal(false);
  readonly calendarReviewed = signal(false);
  readonly typing = signal(false);
  readonly textIssue = signal('');
  readonly marked = computed(() => this.session()?.entries.filter((b) => b.selected) ?? []);
  private readonly stalePlan = signal<TripWorkspacePlan | null>(null);
  readonly stale = computed(() => this.stalePlan() !== null && this.stalePlan() === this.editor.baseline());
  readonly canMove = computed(() => {
    const s = this.session(),
      i = s?.draft.original;
    return (
      !!s &&
      i !== undefined &&
      s.draft.target === i &&
      s.draft.phase === 'review' &&
      !!s.draft.outcomes?.[i]?.reason &&
      (!!s.meeting || !!s.hotelWalk || !s.draft.candidate) &&
      this.marked().some((b) => !b.walkAfter) &&
      !!this.saved().decisions &&
      JSON.stringify(s.calendarEvent) === JSON.stringify(s.draft.hotelEvent)
    );
  });
  readonly after = computed(() => this.marked().find((b) => b.walkAfter));
  readonly priceBasisChanged = computed(() => {
    const brief = this.session()?.plan.brief,
      prior = this.prior();
    return !!brief && !!prior && (brief.adults !== prior.flight.adults || brief.currency !== prior.price.currency);
  });
  readonly savedEvening = computed(() => {
    const s = this.session(),
      prior = this.prior(),
      second = this.after();
    const marks = this.saved().decisions?.hotelBlocks;
    if (
      !s ||
      !prior?.evening ||
      !second ||
      this.priceBasisChanged() ||
      !marks?.some((m) => m.walkAfter && m.blockId === second.blockId && m.date === second.date) ||
      JSON.stringify(s.calendarEvent) !== JSON.stringify(s.draft.hotelEvent)
    )
      return null;

    // The stored condition names the second meeting. The hotel-walk request
    // names the first as its starting condition and the second separately.
    const first = this.marked().find(
      (b) =>
        b.date === second.date &&
        b.end <= second.start &&
        marks.some((old) => old.blockId === b.blockId && old.date === b.date),
    );
    if (!first) return null;
    const request = {
      secondBlockId: second.blockId,
      bufferMinutes: prior.evening.requiredBufferMinutes,
      baggage: 'room',
      replaceWalkAfter: true,
    } as const;
    const calendar = s.entries.map((b) => ({ ...b, walkAfter: b.blockId === first.blockId }));
    const estimate = eveningWalk({ entry: second, calendar, request }, prior, s.draft, s.days.includes(0));
    return { first, request, estimate, prior };
  });
  mark(id: string, selected: boolean) {
    const s = this.session();
    if (!s || this.busy() || s.draft.phase !== 'edit') return;
    this.calendarReviewed.set(false);
    this.session.set({
      ...s,
      entries: s.entries.map((b) => (b.blockId === id ? { ...b, selected, walkAfter: selected && b.walkAfter } : b)),
    });
  }
  chooseAfter(id: string) {
    const s = this.session();
    if (!s || this.busy() || s.draft.phase !== 'edit') return;
    this.calendarReviewed.set(false);
    this.session.set({ ...s, entries: s.entries.map((b) => ({ ...b, walkAfter: b.selected && b.blockId === id })) });
  }
  parseRequest(field: HTMLInputElement) {
    const s = this.session(),
      prior = this.prior();
    if (!s || !prior || this.busy()) return;
    const options = [...s.options, prior];
    const move = laterWalk(field.value, s.draft, options, s.entries);
    if (move) {
      this.calendarReviewed.set(false);
      this.discardText(field);
      this.message.set('');
      this.session.set({ ...s, entries: move.entries, draft: { ...s.draft, pinned: move.pinned } });
      return;
    }
    const draft = reviseCall(field.value, s.draft, options);
    if (!draft) {
      this.textIssue.set(
        'Не удалось понять просьбу целиком. Проверьте время, запись в календаре и места или отмените ввод, чтобы заполнить форму.',
      );
      return;
    }
    this.discardText(field);
    this.edit(draft);
  }
  discardText(field: HTMLInputElement) {
    field.value = '';
    this.typing.set(false);
    this.textIssue.set('');
  }
  readonly busy = signal(false);
  readonly action = signal<Action | null>(null);
  readonly uncertain = this.editor.revisionUncertain;
  readonly expired = signal(false);
  readonly amount = displayAmount;
  readonly hasAlternative = computed(() => this.session()?.draft.outcomes?.some((outcome) => !!outcome.card));
  readonly prior = computed(() => this.saved().preview.option);
  readonly locked = computed(
    () =>
      this.blocked() ||
      this.stale() ||
      this.editor.dirty() ||
      this.editor.mutationBlocked() ||
      !!this.editor.pending() ||
      !!this.editor.stayInput(),
  );
  readonly needsReview = computed(
    () => !this.saved().decisions || (!!this.prior()?.hotelEvent && !this.saved().eventBlockId),
  );
  readonly usable = computed(() => {
    const s = this.session();
    if (!s || this.editor.baseline() !== s.plan) return false;
    // Refreshing the list invalidates a preview ticket, not the command already sent.
    return (
      this.editor.revisionWriting() ||
      this.uncertain() ||
      (!this.locked() && this.editor.isBriefTicketCurrent(s.ticket))
    );
  });
  private epoch = 0;
  private readonly cancel = new Subject<void>();
  constructor() {
    effect(() => {
      const s = this.session();
      if (s && !this.usable() && !this.editor.revisionWriting()) untracked(() => this.close());
    });
    effect((onCleanup) => {
      const selection = this.session()?.draft.candidate?.selection;
      const delay = selection ? Date.parse(selection.expiresAtUtc) - Date.now() : 0;
      this.expired.set(delay <= 0);
      if (delay > 0) {
        const timer = setTimeout(() => this.expired.set(true), Math.min(delay, 2147483647));
        onCleanup(() => clearTimeout(timer));
      }
    });
    inject(DestroyRef).onDestroy(() => {
      this.epoch++;
      this.cancel.next();
      this.uncertain.set(false);
      this.editor.revisionWriting.set(false);
    });
  }

  private readonly trigger = viewChild<ElementRef<HTMLButtonElement>>('rebuildButton');
  private readonly injector = inject(Injector);
  cancelReview() {
    this.close();
    afterNextRender(() => this.trigger()?.nativeElement.focus(), { injector: this.injector });
  }

  close() {
    if (this.editor.revisionWriting()) return;
    this.epoch++;
    this.cancel.next();
    this.session.set(null);
    this.busy.set(false);
    this.action.set(null);
    this.uncertain.set(false);
    this.checked.set(false);
    this.calendarReviewed.set(false);
    this.typing.set(false);
    this.textIssue.set('');
    this.message.set('');
  }

  async start() {
    const plan = this.editor.baseline(),
      ticket = this.editor.captureBriefTicket();
    if (!plan || !ticket || this.locked() || this.busy() || this.session()) return;
    const epoch = ++this.epoch;
    const identity = this.editor.auth.identityEpoch();
    const current = () =>
      epoch === this.epoch &&
      this.editor.baseline() === plan &&
      this.editor.isBriefTicketCurrent(ticket) &&
      !this.locked();
    this.busy.set(true);
    this.message.set('Проверяем варианты на сохранённые даты…');
    try {
      const token = await this.editor.auth.accessToken();
      if (!current()) return;
      const discovery = await firstValueFrom(this.api.comparisonAvailability(token).pipe(takeUntil(this.cancel)));
      if (!current()) return;
      if (discovery.profileId !== 'compare-spb-options') throw new TripsContractError();
      const response = await firstValueFrom(
        this.api.compare(plan.brief, discovery, token).pipe(takeUntil(this.cancel)),
      );
      if (!current()) return;
      const cards = response.items,
        options = cards.flatMap((c) => (c.preview.option ? [c.preview.option] : []));
      if (!options.length) {
        this.message.set(
          'Для сохранённых параметров нет подходящих рейсов и проживания. Исходная поездка не изменилась.',
        );
        return;
      }
      const initial = savedDraft(this.saved(), plan, options);
      if (!initial) {
        this.message.set(
          'Не удаётся однозначно определить событие в старом календаре. Проверьте записи. План не изменён.',
        );
        return;
      }
      this.session.set({ plan, ticket, discovery, cards, options, ...initial });
      this.message.set('');
    } catch (error) {
      if (epoch === this.epoch && this.denied(error, identity)) return;
      if (current()) this.failure(error);
    } finally {
      if (epoch === this.epoch) this.busy.set(false);
    }
  }
  weekday(date: string) {
    return new Date(date).getUTCDay();
  }
  label(date: string) {
    return new Date(date).toLocaleDateString('ru-RU', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    });
  }
  toggleDay(day: number) {
    const s = this.session();
    if (!s || this.busy() || s.draft.phase !== 'edit') return;
    this.session.set({ ...s, days: s.days.includes(day) ? s.days.filter((x) => x !== day) : [...s.days, day] });
  }
  edit(draft: WalkDraft) {
    const s = this.session();
    if (!s || this.busy() || this.uncertain()) return;
    this.action.set(null);
    this.message.set('');
    this.session.set({ ...s, draft: { ...draft, phase: 'edit', places: s.draft.places } });
  }
  inspect(index: number) {
    const s = this.session(),
      candidate = s?.draft.outcomes?.[index]?.card;
    if (!candidate || !s || this.busy() || this.uncertain()) return;
    this.action.set(null);
    this.message.set('');
    this.session.set({ ...s, draft: { ...s.draft, target: index, candidate } });
  }
  resetMeeting() {
    const s = this.session();
    if (!s || this.busy() || this.uncertain()) return;
    this.action.set(null);
    this.message.set('');
    this.session.set({ ...s, meeting: undefined, draft: { ...s.draft, candidate: undefined } });
  }
  chooseMeeting() {
    const s = this.session(),
      card = s?.meeting?.response.items[0];
    if (!s || !card || this.busy() || !this.usable() || this.uncertain()) return;
    this.session.set({ ...s, draft: { ...s.draft, candidate: card } });
  }
  async acceptAlternative(choice: TripWalkAlternative) {
    const review = this.session()?.meeting;
    if (!review?.response.alternatives?.includes(choice)) return;
    await this.suggest(alternativeRequest(review, choice), { accepted: choice });
  }
  backToAlternatives() {
    const s = this.session();
    if (!s?.meeting || this.busy() || this.uncertain()) return;
    this.action.set(null);
    this.message.set('');
    this.session.set({ ...s, meeting: s.meeting.previous ?? s.meeting, draft: { ...s.draft, candidate: undefined } });
  }
  readonly excludedNames = computed(() => {
    const draft = this.session()?.draft;
    return draft?.places.filter((p) => draft.excluded.includes(p.id)).map((p) => p.name) ?? [];
  });
  backFromHotelWalk() {
    const s = this.session();
    if (!s || (!s.hotelWalk && !s.comparison) || this.busy() || this.uncertain()) return;
    this.action.set(null);
    this.message.set('');
    this.session.set({
      ...s,
      hotelWalk: undefined,
      comparison: s.hotelWalk || s.draft.candidate ? s.comparison : undefined,
      draft: { ...s.draft, candidate: undefined },
    });
  }
  async compareWalks(baggage: 'estimate' | 'carry') {
    const s = this.session(),
      meeting = s?.meeting;
    if (
      !s ||
      !meeting ||
      s.hotelWalk ||
      meeting.accepted ||
      meeting.response.outcome !== 'noMatch' ||
      s.draft.candidate
    )
      return;
    await this.suggest(
      {
        secondBlockId: meeting.entry.blockId,
        bufferMinutes: meeting.request.bufferMinutes,
        replaceWalkAfter: true,
        baggage,
      },
      { compare: true },
    );
  }

  async suggest(
    proposal: TripMeetingFlexibility | HotelWalkChoice,
    { accepted, compare }: { accepted?: TripWalkAlternative; compare?: boolean } = {},
  ) {
    const s = this.session(),
      i = s?.draft.original;
    if (!s || i === undefined || !this.canMove() || !this.usable() || this.busy() || this.uncertain()) return;
    const blocks = this.marked(),
      request = walkRequest(s.options[i], s.draft, s.days);
    const hotelWalk = 'baggage' in proposal;
    const blockId = hotelWalk ? proposal.secondBlockId : proposal.blockId;
    if (!request || !blocks.some((b) => !b.walkAfter && b.blockId === blockId)) return;
    if (!hotelWalk && proposal.releasedPin) request.pinned = request.pinned.filter((id) => id !== proposal.releasedPin);
    if (s.hotelWalk && s.draft.candidate) this.session.set({ ...s, draft: { ...s.draft, candidate: undefined } });
    const source = {
      ...s.source,
      hotelBlockIds: blocks.map((b) => b.blockId),
      walkAfterBlockId: this.after()?.blockId,
    };
    const epoch = ++this.epoch,
      identity = this.editor.auth.identityEpoch();
    const current = () => epoch === this.epoch && this.usable();
    this.busy.set(true);
    this.action.set(null);
    this.message.set(compare ? 'Сверяем время прогулки с календарём…' : 'Проверяем время возвращения и остальные дни…');
    try {
      const token = await this.editor.auth.accessToken();
      if (!current()) return;
      const prior = this.prior();
      if (!prior) throw new TripsContractError();
      const check = async (choice: TripMeetingFlexibility | HotelWalkChoice) => {
        const walk = { ...request, source: { ...source, ...walkPreference(choice) } };
        const response = await firstValueFrom(
          this.api.rebuild(s.plan.brief, walk, s.discovery, token).pipe(takeUntil(this.cancel)),
        );
        const card = response.items[0];
        if (
          card &&
          (!samePackage(
            s.cards[i],
            card,
            blocks.map((b) => b.date),
          ) ||
            (card.selection &&
              s.cards.some(
                (c) =>
                  c.selection?.tripId === card.selection?.tripId ||
                  c.selection?.selectionToken === card.selection?.selectionToken,
              )))
        )
          throw new TripsContractError();
        if ('baggage' in choice && choice.baggage !== 'room' && card?.preview.option)
          checkHotelWalk(card.preview.option, prior, s.entries, choice);
        return response;
      };
      const response = await check(proposal);
      if (!current()) return;
      const card = response.items[0];
      if (hotelWalk && proposal.baggage === 'room') {
        const option = card?.preview.option;
        if (!option) {
          this.message.set('Вечерняя прогулка не прошла проверку календаря. Поездка не изменена.');
          return;
        }
        const estimate = s.meeting && eveningWalk(s.meeting, prior, s.draft, s.days.includes(0));
        if (
          !matchesEvening(option, prior, estimate) ||
          !fitsHotelBlocks(
            option,
            blocks.map((b) => ({ ...b, walkAfter: b.blockId === proposal.secondBlockId })),
          )
        )
          throw new TripsContractError();
        this.session.set({ ...s, draft: { ...s.draft, candidate: card } });
        this.message.set('');
        return;
      }
      if (hotelWalk) {
        if (compare && proposal.baggage !== 'hotel') {
          // Keep the two checks on one revision. Only a fresh single-day
          // request can supply the candidate for saving.
          const blocked = s.days.includes(6)
            ? 'Прогулка в субботу обязательна. Воскресенье оставим без изменений.'
            : prior.days[1].stops.length
              ? 'В воскресенье уже есть прогулка. Заменять её не будем.'
              : null;
          const sunday = blocked ? null : await check({ ...proposal, afterCheckout: true });
          if (!current()) return;
          this.session.set({
            ...s,
            comparison: {
              request: proposal,
              evening: s.meeting && eveningWalk(s.meeting, prior, s.draft, s.days.includes(0)),
              days: [
                { option: response.items[0]?.preview.option, issue: hotelWalkIssue(response, false) },
                sunday
                  ? { option: sunday.items[0]?.preview.option, issue: hotelWalkIssue(sunday, true) }
                  : { issue: blocked ?? undefined },
              ],
            },
            draft: { ...s.draft, candidate: undefined },
          });
        } else {
          this.session.set({
            ...s,
            hotelWalk: { request: proposal, response },
            draft: { ...s.draft, candidate: proposal.baggage === 'estimate' ? undefined : card },
          });
        }
        this.message.set('');
        return;
      }
      const meeting = meetingReview(
        proposal,
        response,
        s.entries,
        prior,
        s.calendarEvent,
        accepted ? s.meeting : undefined,
        accepted,
      );
      this.session.set({
        ...s,
        meeting,
        draft: { ...s.draft, candidate: proposal.delayMinutes === undefined ? undefined : card },
      });
      this.message.set('');
    } catch (error) {
      if (epoch === this.epoch && this.denied(error, identity)) return;
      if (current()) this.failure(error);
    } finally {
      if (epoch === this.epoch) this.busy.set(false);
    }
  }
  async calculate() {
    const s = this.session();
    if (
      !s ||
      !this.usable() ||
      this.typing() ||
      this.busy() ||
      s.draft.phase !== 'edit' ||
      eventIssue(s.draft.hotelEvent)
    )
      return;
    if (s.outdated.length && !this.calendarReviewed()) {
      this.message.set('Проверьте изменённые записи календаря и подтвердите условия прогулки.');
      return;
    }
    if (this.needsReview() && !this.checked()) {
      this.message.set('Подтвердите проверку условий старого плана.');
      return;
    }
    const epoch = ++this.epoch;
    const identity = this.editor.auth.identityEpoch();
    const blocks = this.marked(),
      after = this.after();
    const source = {
      ...s.source,
      ...(blocks.length ? { hotelBlockIds: blocks.map((b) => b.blockId) } : {}),
      ...(after ? { walkAfterBlockId: after.blockId } : {}),
    };
    const evening = this.savedEvening();
    const requests = s.options.map((option, index) => {
      const request = walkRequest(option, s.draft, s.days);
      if (!request) throw new TripsContractError();
      if (evening && index === s.draft.original)
        return { ...request, source: { ...source, walkAfterBlockId: evening.first.blockId, evening: evening.request } };
      return { ...request, source };
    });
    this.busy.set(true);
    this.message.set('');
    this.session.set({ ...s, draft: { ...s.draft, phase: 'loading' } });
    const current = () => epoch === this.epoch && this.usable();
    try {
      const token = await this.editor.auth.accessToken();
      if (!current()) return;
      const responses = await firstValueFrom(
        forkJoin(requests.map((w) => this.api.rebuild(s.plan.brief, w, s.discovery, token))).pipe(
          takeUntil(this.cancel),
        ),
      );
      if (!current()) return;
      const seen = s.cards.map((c) => c.selection);
      const outcomes = responses.map((response, index) => {
        const repeat = evening && index === s.draft.original;
        if (repeat && response.outcome !== 'options') {
          const timing = evening.estimate?.schedule;
          return {
            reason:
              evening.estimate?.issue ??
              (timing && 0 > timing.margin
                ? `Вернётесь в ${clock(timing.back)}. До 20:00 не хватает ${-timing.margin} мин.`
                : 'Сохранённая вечерняя прогулка не подходит при этих условиях. Проверьте календарь и места.'),
          };
        }
        if (response.outcome !== 'options')
          return {
            reason:
              calendarConflict(s.options[index], requests[index], blocks, response.reasons) ??
              eventConflict(s.options[index], requests[index], response.reasons, s.plan.brief.pace),
          };
        const card = response.items[0],
          selection = card.selection;
        if (
          !samePackage(
            s.cards[index],
            card,
            blocks.map((b) => b.date),
          ) ||
          !card.preview.option ||
          (repeat && !matchesEvening(card.preview.option, evening.prior, evening.estimate)) ||
          !fitsHotelBlocks(card.preview.option, blocks) ||
          (selection &&
            seen.some(
              (other) => other?.tripId === selection.tripId || other?.selectionToken === selection.selectionToken,
            ))
        )
          throw new TripsContractError();
        seen.push(selection);
        return { card };
      });
      const places = displayedPlaces(
        outcomes.flatMap((r) => (r.card?.preview.option ? [r.card.preview.option] : [])),
        s.draft.places,
      );
      this.session.set({
        ...s,
        draft: {
          ...s.draft,
          phase: 'review',
          outcomes,
          candidate: s.draft.original === undefined ? undefined : outcomes[s.draft.target].card,
          places,
        },
      });
    } catch (error) {
      if (epoch === this.epoch && this.denied(error, identity)) return;
      if (current()) {
        this.session.set(s);
        this.failure(error);
      }
    } finally {
      if (epoch === this.epoch) this.busy.set(false);
    }
  }
  async commit(check = false) {
    if (check && !this.uncertain()) return;
    const s = this.session(),
      choice = s?.draft.candidate?.selection,
      action = this.action();
    if (!s || !choice || !action || !this.usable() || this.busy() || s.draft.phase !== 'review') return;
    if (!this.uncertain() && Date.parse(choice.expiresAtUtc) <= Date.now()) {
      this.expired.set(true);
      return;
    }
    const epoch = ++this.epoch;
    const identity = this.editor.auth.identityEpoch();
    this.busy.set(true);
    this.editor.revisionWriting.set(true);
    this.message.set(check ? 'Проверяем результат сохранения…' : 'Сохраняем выбранную программу…');
    const id = action === 'apply' ? s.plan.tripId : choice.tripId;
    try {
      const token = await this.editor.auth.accessToken();
      if (!this.usable() || epoch !== this.epoch) return;
      if (check) {
        // For apply the issued ID identifies the previous-version copy. The source
        // alone already existed before the write and cannot prove success.
        const receipt = await firstValueFrom(this.history.read(choice.tripId, token).pipe(takeUntil(this.cancel)));
        if (receipt?.createdAs !== (action === 'apply' ? 'previous' : 'copy')) throw new TripsContractError();
      } else {
        await firstValueFrom(
          this.history.revise(choice.selectionToken, action, id, token).pipe(takeUntil(this.cancel)),
        );
      }
      if (epoch !== this.epoch || !this.usable()) return;
      this.uncertain.set(false);
      this.editor.revisionWriting.set(false);
      this.completed.emit({ id, other: action === 'apply' ? choice.tripId : s.plan.tripId, action });
    } catch (error) {
      if (epoch !== this.epoch || this.denied(error, identity)) return;
      if (
        !this.uncertain() &&
        error instanceof HttpErrorResponse &&
        [400, 404, 409, 412, 413, 429].includes(error.status)
      ) {
        this.action.set(null);
        this.failure(error);
      } else {
        this.uncertain.set(true);
        this.message.set('Результат сохранения неизвестен. Проверьте сохранение или повторите то же действие.');
      }
    } finally {
      if (epoch === this.epoch) {
        this.editor.revisionWriting.set(false);
        this.busy.set(false);
      }
    }
  }
  private denied(error: unknown, identity: number) {
    if (!(error instanceof HttpErrorResponse) || (error.status !== 401 && error.status !== 403)) return false;
    this.editor.auth.deny(identity);
    this.editor.revisionWriting.set(false);
    this.close();
    return true;
  }
  private failure(error: unknown) {
    const code = error instanceof HttpErrorResponse ? tripsProblemCode(error) : '';
    if (error instanceof HttpErrorResponse && error.status === 429) {
      this.message.set('Сервис занят. Поездка не изменена. Повторите попытку чуть позже.');
      return;
    }
    if (error instanceof HttpErrorResponse && error.status === 412) {
      // The server already refused this revision. Discard all other selections
      // based on it, including an earlier rounded proposal still on screen.
      this.stalePlan.set(this.editor.baseline());
      this.session.set(null);
      this.action.set(null);
      this.message.set('План изменён в другой вкладке. Перечитайте его перед пересборкой.');
      return;
    }
    this.message.set(
      code === 'Trips.RevisionMismatch'
        ? 'План изменён в другой вкладке. Перечитайте его перед пересборкой.'
        : code === 'Trips.LinkedPlan'
          ? 'К поездке привязаны заказы. Пересборка доступна для поездок без заказов.'
          : code === 'Trips.CapacityExceeded'
            ? 'Для новой версии нужно свободное место в списке поездок.'
            : code === 'Trips.CalendarConflict'
              ? 'Проверьте записи календаря. Изменения не применены.'
              : error instanceof HttpErrorResponse && error.status === 404
                ? 'Поездка или пересборка больше недоступна.'
                : 'Не удалось проверить программу. Исходная поездка не изменена. Повторите расчёт.',
    );
  }
}
