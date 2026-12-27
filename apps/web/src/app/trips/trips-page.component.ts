import { DOCUMENT } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  HostListener,
  Injector,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  saintPetersburgItineraryV2,
  type TripBlock,
  type TripBrief,
  type TripCurrency,
  type TripInterest,
  type TripItineraryComputed,
  type TripItineraryEvidence,
  type TripManualStay,
  type TripPace,
  tripCurrencies,
  tripDate,
  tripDates,
  tripInterests,
  tripItineraryDataOffer,
  tripMoney,
  tripPaces,
  tripPlanStays,
  tripText,
} from '@travel/api-client';
import { RailSearchComponent } from '../rail/rail-search.component';
import type { RailSelection } from '../rail/rail-state';
import { normalizeTripExpense } from './trip-expense-input';
import { TripsBriefReviewComponent } from './trips-brief-review.component';
import { projectTripFlightCalendar } from './trips-flight-calendar';
import { TripsFlightCalendarCardsComponent } from './trips-flight-calendar-cards.component';
import { TripsFlightLinksComponent } from './trips-flight-links.component';
import { TripsFlightLinksStateService } from './trips-flight-links-state.service';
import { projectTripHotelCalendar } from './trips-hotel-calendar';
import { TripsHotelLinkComponent } from './trips-hotel-link.component';
import { TripsHotelLinkStateService } from './trips-hotel-link-state.service';
import { TripsItineraryStateService } from './trips-itinerary-state.service';
import { TripsOptionPreviewComponent } from './trips-option-preview.component';
import { projectRailIntention } from './trips-rail-projection';
import { type ApplyRuleReview, TripsRulesReviewComponent } from './trips-rules-review.component';
import { TripsSavedOptionComponent } from './trips-saved-option.component';
import type { RevisionResult } from './trips-saved-rebuild.component';
import { type TripsSavedFoundation, TripsStateService } from './trips-state.service';

const labels: Record<TripInterest, string> = {
  architecture: 'Архитектура',
  culture: 'Культура',
  food: 'Еда',
  nature: 'Природа',
  history: 'История',
};
@Component({
  selector: 'app-trips-page',
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
    RailSearchComponent,
    TripsBriefReviewComponent,
    TripsRulesReviewComponent,
    TripsOptionPreviewComponent,
    TripsSavedOptionComponent,
    TripsFlightLinksComponent,
    TripsFlightCalendarCardsComponent,
    TripsHotelLinkComponent,
  ],
  providers: [TripsFlightLinksStateService, TripsHotelLinkStateService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './trips-page.component.html',
  styleUrl: './trips-page.component.scss',
})
export class TripsPageComponent {
  readonly state = inject(TripsStateService);
  private readonly flightLinks = inject(TripsFlightLinksStateService);
  readonly flightsInCalendar = computed(() =>
    projectTripFlightCalendar(this.state.buffer()?.brief ?? null, this.flightLinks.calendarCards()),
  );
  readonly hotelLink = inject(TripsHotelLinkStateService);
  readonly hotelInCalendar = computed(() =>
    projectTripHotelCalendar(this.state.buffer()?.days ?? [], this.hotelLink.confirmed()),
  );
  readonly itinerary = inject(TripsItineraryStateService);
  readonly itineraryDataOffers = computed(() => {
    const city = this.state.baseline()?.destination.destinationId ?? '';
    const legacy = tripItineraryDataOffer(city);
    if (!legacy) return [];
    if (city !== 'saint-petersburg') return [{ url: legacy, label: 'Данные и условия использования' }];

    const availability = this.itinerary.availability();
    if (availability.kind === 'ready' && availability.value.destinationId === city) {
      const release = availability.value;
      const url = tripItineraryDataOffer(city, release);
      return url ? [{ url, label: `Данные пакета v${release.datasetVersion}` }] : [];
    }
    return [
      { url: legacy, label: 'Данные пакета v1' },
      { url: saintPetersburgItineraryV2.offer, label: 'Данные пакета v2' },
    ];
  });
  readonly auth = this.state.auth;
  readonly availability = this.state.availability;
  readonly optionPreview = viewChild(TripsOptionPreviewComponent);
  readonly rules = viewChild(TripsRulesReviewComponent);
  readonly allowOption = () => {
    const rules = this.rules();
    return !rules?.active() || (rules.allowed() && rules.confirmation()?.brief === this.briefDraft());
  };
  readonly applyRuleReview: ApplyRuleReview = (ticket, previous, value) => {
    if (!this.state.isBriefTicketCurrent(ticket) || this.state.selectedId() || this.briefDraft() !== previous)
      return null;
    this.transferBrief(value);
    return this.briefDraft() === value ? this.state.captureBriefTicket() : null;
  };
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly destroy = inject(DestroyRef);
  readonly currencies = tripCurrencies;
  readonly interests = tripInterests;
  readonly paces = tripPaces;
  readonly interestLabels = labels;
  readonly paceLabels: Record<TripPace, string> = { relaxed: 'Спокойный', balanced: 'Умеренный', active: 'Активный' };
  readonly deleteConfirmation = signal(false);
  private readonly railFoundation = signal<TripsSavedFoundation | null>(null);
  readonly railTargetDay = signal('');
  readonly railMessage = signal('');
  readonly railOpen = computed(() => {
    const foundation = this.railFoundation();
    return foundation !== null && this.state.isSavedFoundationCurrent(foundation);
  });
  // Key the single picker by the existing opaque ticket; reopening cannot retain its prior output binding.
  readonly railFoundations = computed(() => (this.railOpen() ? [this.railFoundation()!] : []));
  readonly railDays = computed(() => (this.railOpen() ? this.railFoundation()!.plan.days.map((day) => day.date) : []));
  private readonly briefReview = viewChild(TripsBriefReviewComponent);
  readonly briefDraft = signal<TripBrief | null>(null);
  readonly errorField = signal<string | null>(null);
  readonly tripPlanStays = tripPlanStays;
  readonly stayNights = computed(() =>
    this.nightsLabel((this.state.buffer()?.manualStays ?? []).reduce((total, stay) => total + this.nights(stay), 0)),
  );
  private nights(stay: TripManualStay): number {
    return tripDates(stay.checkInDate, stay.checkOutDate).length - 1;
  }
  stayNightsLabel(stay: TripManualStay): string {
    return this.nightsLabel(this.nights(stay));
  }
  private nightsLabel(count: number): string {
    const last = count % 10;
    const word = count >= 11 && count <= 13 ? 'ночей' : last === 1 ? 'ночь' : last < 5 ? 'ночи' : 'ночей';
    return `${count} ${word}`;
  }
  readonly timeZone = computed(
    () =>
      this.state.baseline()?.destination.timeZone ??
      this.availability.catalogue()?.items.find((x) => x.destinationId === this.state.buffer()?.brief.destinationId)
        ?.timeZone ??
      'местное время',
  );
  readonly briefDirty = computed(() => {
    const current = this.state.buffer();
    return current !== null && JSON.stringify(current.brief) !== JSON.stringify(this.briefDraft());
  });
  readonly computedPreview = computed<TripItineraryComputed | null>(() => {
    const preview = this.itinerary.preview();
    return preview && preview.outcome !== 'unsupported' ? preview : null;
  });
  readonly dataFiles = computed(() => {
    const preview = this.computedPreview();
    if (!preview) return [];
    const offer = tripItineraryDataOffer(preview.destinationId, preview.candidateVersion === 2 ? preview : undefined);
    if (!offer || preview.derivedDataOffer !== offer) return [];
    const slash = offer.lastIndexOf('/'),
      directory = offer.slice(0, slash + 1),
      manifest = offer.slice(slash + 1);
    return [
      { name: 'Манифест пакета', path: manifest },
      { name: 'Данные мест и маршрутов', path: manifest.replace('.manifest.json', '.json') },
      { name: 'Основания пешей модели', path: 'walking-evidence.json' },
      { name: 'Входные данные воспроизведения', path: 'input-manifest.json' },
      { name: 'Состав пакета', path: 'inventory.json' },
      { name: 'Условия и указание авторства', path: 'ATTRIBUTION.txt' },
      ...(preview.destinationId === 'saint-petersburg'
        ? [{ name: 'Исключённые участки маршрутов', path: 'preparation-profile.json' }]
        : []),
    ].map((file) => ({ ...file, url: directory + file.path }));
  });
  private briefSource: TripBrief | null = null;
  private routeEpoch = 0;
  private focusIntent = 0;
  private destroyed = false;
  private openingSavedOption = false;
  readonly revisionResult = signal<RevisionResult | null>(null);
  async revised(result: RevisionResult) {
    this.revisionResult.set(result);
    if (this.state.selectedId() === result.id) await this.enterPlan(result.id);
    else await this.openSavedOption(result.id);
    if (this.state.selectedId() === result.id) this.focus('revision-result');
  }
  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      this.deleteConfirmation.set(false);
      this.errorField.set(null);
      void this.enterPlan(params.get('id'));
    });
    effect(() => {
      const buffer = this.state.buffer();
      untracked(() => {
        if (buffer?.brief !== this.briefSource) {
          const prior = this.briefSource;
          this.briefSource = buffer?.brief ?? null;
          if (!buffer) this.briefDraft.set(null);
          else if (prior === null || JSON.stringify(prior) !== JSON.stringify(buffer.brief))
            this.briefDraft.set(structuredClone(buffer.brief));
        }
      });
    });
    effect(() => {
      const foundation = this.railFoundation();
      if (foundation && !this.state.isSavedFoundationCurrent(foundation))
        untracked(() => {
          this.railFoundation.set(null);
          this.railTargetDay.set('');
          this.railMessage.set(
            'Выбор поезда закрыт: состояние плана изменилось. Сохраните или сверьте план и откройте поиск снова.',
          );
        });
    });
    this.destroy.onDestroy(() => {
      this.railFoundation.set(null);
      this.destroyed = true;
      this.routeEpoch++;
      this.briefDraft.set(null);
      this.itinerary.leave();
      this.state.leave();
    });
  }
  openRail(): void {
    if (this.destroyed || this.briefDirty()) return;
    const foundation = this.state.captureSavedFoundation();
    if (!foundation) return;
    this.state.invalidateBriefTickets();
    this.railFoundation.set(foundation);
    this.railTargetDay.set('');
    this.railMessage.set('');
    const intent = ++this.focusIntent;
    this.focus('rail-origin', intent, () => this.railOpen());
  }
  closeRail(): void {
    this.railFoundation.set(null);
    this.railTargetDay.set('');
    this.focus('open-rail');
  }
  chooseRail(selection: RailSelection, expectedFoundation: TripsSavedFoundation): void {
    const foundation = this.railFoundation(),
      date = this.railTargetDay();
    if (
      !foundation ||
      foundation !== expectedFoundation ||
      !this.state.isSavedFoundationCurrent(foundation) ||
      this.briefDirty() ||
      !selection.isCurrent()
    ) {
      this.railMessage.set('Выбор устарел. Откройте поиск снова после сверки плана.');
      return;
    }
    const day = foundation.plan.days.find((value) => value.date === date);
    if (!day) {
      this.railMessage.set('Выберите день плана для намерения. Дата отправления задаётся отдельно.');
      return;
    }
    if (day.blocks.length >= 8) {
      this.railMessage.set('В выбранном дне уже 8 блоков. Выберите другой день или измените план вручную.');
      return;
    }
    let block: TripBlock;
    try {
      block = projectRailIntention(selection);
    } catch {
      this.railMessage.set(
        'Сведения об этом рейсе не помещаются в заметку: до 500 символов. Выберите другой результат или напишите намерение вручную.',
      );
      return;
    }
    if (!selection.isCurrent() || !this.state.appendSavedFoundation(foundation, date, block, selection.isCurrent)) {
      this.railMessage.set(
        'Перенос не выполнен: основа изменилась или полный план превышает ограничения текста и 128 КиБ. Выберите другой результат или измените план вручную.',
      );
      return;
    }
    this.railFoundation.set(null);
    this.railTargetDay.set('');
    this.railMessage.set(
      'Вымышленное историческое намерение добавлено в редактор. Проверьте текст и отдельно нажмите «Сохранить».',
    );
    this.focus(`block-${block.blockId}`);
  }
  private hasUnsavedChanges(): boolean {
    return (
      this.state.dirty() ||
      this.briefDirty() ||
      !!this.rules()?.unsaved() ||
      this.briefReview()?.flow.unsaved() === true
    );
  }
  canLeave(): boolean {
    if (this.state.revisionWriting()) return false;
    if (this.openingSavedOption) return true;
    if (this.state.revisionUncertain()) {
      return (
        this.document.defaultView?.confirm(
          'Результат сохранения программы неизвестен. Покинуть план и отказаться от восстановления?',
        ) === true
      );
    }
    if (this.state.optionSave.phase()) {
      const leave =
        this.document.defaultView?.confirm('Покинуть восстановление? Исходное сохранение ещё могло завершиться.') ===
        true;
      if (leave) this.state.optionSave.clear();
      return leave;
    }
    if (!this.hasUnsavedChanges()) return true;
    const discard =
      this.document.defaultView?.confirm(
        'Есть несохранённые изменения в плане или разборе. Покинуть план и удалить их?',
      ) === true;
    if (discard) {
      this.briefReview()?.flow.leave();
      this.rules()?.changeMode(false);
    }
    return discard;
  }
  @HostListener('window:beforeunload', ['$event']) beforeUnload(event: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges() || this.state.optionSave.phase() || this.state.revisionLocked()) {
      event.preventDefault();
      event.returnValue = '';
    }
  }
  @HostListener('window:pagehide') clearOptionOperation(): void {
    this.state.optionSave.clear();
  }
  focusOptionAction(): void {
    const target = this.optionPreview()?.comparisonAvailability() ? 'trip-option-compare' : 'trip-option-preview';
    this.focus(target, ++this.focusIntent, () => !!this.rules()?.active() && this.allowOption());
  }
  async openSavedOption(id: string): Promise<void> {
    this.openingSavedOption = true;
    try {
      await this.router.navigate(['/trips', id]);
    } finally {
      this.openingSavedOption = false;
    }
  }
  async recoverOption(check: boolean): Promise<void> {
    const scope = this.state.itineraryContext();
    const id = await this.state.optionSave.recover(check);
    if (id && scope === this.state.itineraryContext()) await this.openSavedOption(id);
  }
  async login(): Promise<void> {
    if (await this.auth.beginLogin(this.router.url)) await this.enterPlan(this.route.snapshot.paramMap.get('id'));
  }
  async refreshPlan(): Promise<void> {
    await Promise.all([this.state.refreshDetail(), this.hotelLink.refresh()]);
  }
  async logout(): Promise<void> {
    this.briefReview()?.flow.leave();
    this.rules()?.pagehide();
    this.briefDraft.set(null);
    await this.state.logout();
  }
  transferBrief(value: TripBrief): void {
    if (!this.briefDraft() || this.state.pending() || this.state.mutationBlocked() || this.state.optionSave.phase())
      return;
    this.state.touch(JSON.stringify(value) !== JSON.stringify(this.state.buffer()?.brief));
    this.briefDraft.set(value);
  }
  patchBrief<K extends keyof TripBrief>(key: K, value: TripBrief[K]): void {
    if (this.state.optionSave.phase() || this.state.revisionLocked()) return;
    const b = this.briefDraft();
    if (b) {
      this.rules()?.markManual(key);
      const next = { ...b, [key]: value };
      this.state.touch(JSON.stringify(next) !== JSON.stringify(this.state.buffer()?.brief));
      this.briefDraft.set(next);
    }
  }
  toggleInterest(interest: TripInterest, checked: boolean): void {
    const b = this.briefDraft();
    if (b)
      this.patchBrief('interests', checked ? [...b.interests, interest] : b.interests.filter((x) => x !== interest));
  }
  applyBrief(): boolean {
    const b = this.briefDraft();
    if (!b) return false;
    const success = this.state.changeBrief(b);
    const current = this.state.buffer();
    const hasBlocks = current?.days.some((day) => day.blocks.length);
    const field =
      this.stayIssueFocus() ??
      (hasBlocks && b.destinationId !== current?.brief.destinationId
        ? 'trip-destination'
        : hasBlocks && b.currency !== current?.brief.currency
          ? 'trip-currency'
          : 'trip-start');
    this.errorField.set(success ? null : field);
    if (!success) this.focus(field);
    return success;
  }
  title(value: string): void {
    const d = this.state.buffer();
    if (!d || this.state.revisionLocked() || this.state.optionSave.phase()) return;
    const editTitle = () => this.state.edit({ ...d, title: value });
    const rules = this.rules();
    const update = () => (rules ? rules.changeTitle(editTitle) : editTitle());
    const preview = this.optionPreview();
    if (preview) preview.changeTitle(update);
    else update();
  }
  async submit(): Promise<void> {
    if (this.state.optionSave.phase() || this.state.revisionLocked()) return;
    if (this.state.stayInputDirty()) {
      this.state.validation('Примените или отмените изменения проживания перед сохранением плана.');
      this.focus('stay-apply');
      return;
    }
    if (this.briefDirty() && !this.applyBrief()) return;
    if (this.state.selectedId()) await this.state.save();
    else await this.state.create();
    const stayIssue = this.stayIssueFocus();
    if (stayIssue && this.state.status() === 'conflict') {
      this.focus(stayIssue);
    } else if (this.state.status() === 'invalid') {
      const field = this.validationTarget();
      this.errorField.set(field);
      this.focus(field);
    } else if (
      !this.state.dirty() &&
      !this.briefDirty() &&
      this.state.selectedId() &&
      this.route.snapshot.paramMap.get('id') !== this.state.selectedId()
    ) {
      await this.router.navigate(['/trips', this.state.selectedId()]);
    }
  }
  private stayIssueFocus(): string | null {
    const target = this.state.stayIssueTarget();
    if (target !== 'stay-edit') return target;
    if (this.state.stayInput()) return 'stay-checkOutDate';
    const checkIn = this.state.excludedStayCheckIns()[0] ?? this.state.buffer()?.manualStays[0]?.checkInDate;
    return checkIn ? `stay-edit-${checkIn}` : 'stay-add';
  }
  openStay(checkIn?: string): void {
    this.state.openStayForm(checkIn);
    this.errorField.set(null);
    this.focus('stay-placeName');
  }
  cancelStay(): void {
    const original = this.state.editedStayCheckIn();
    this.state.clearStayForm();
    this.errorField.set(null);
    this.focus(original ? `stay-edit-${original}` : 'stay-add');
  }
  applyStay(): void {
    const input = this.state.stayInput();
    if (!input) return;
    const field = this.state.applyStayForm();
    if (field) {
      this.errorField.set('stay-' + field);
      this.focus('stay-' + field);
      return;
    }
    this.errorField.set(null);
    this.focus(`stay-edit-${input.checkInDate}`);
  }
  removeStay(checkIn: string): void {
    this.state.removeManualStay(checkIn);
    this.errorField.set(null);
    this.focus('stay-add');
  }
  stayDayLabel(stay: TripManualStay, date: string): string | null {
    if (date === stay.checkInDate) return 'Заезд';
    if (date === stay.checkOutDate) return 'Выезд';
    return date > stay.checkInDate && date < stay.checkOutDate ? 'Проживание' : null;
  }
  block(block: TripBlock, key: 'title' | 'note' | 'startTime' | 'endTime', value: string): void {
    this.state.updateBlock(block.blockId, { [key]: value === '' && key !== 'title' ? null : value });
  }
  estimate(block: TripBlock, value: string, currency: TripCurrency): void {
    this.state.updateBlock(block.blockId, { estimate: value === '' ? null : { amount: value, currency } });
  }
  addBlock(date: string): void {
    this.state.addBlock(date);
    const last = this.state
      .buffer()
      ?.days.find((x) => x.date === date)
      ?.blocks.at(-1);
    if (last) this.focus('block-' + last.blockId);
  }
  removeBlock(blockId: string, date: string): void {
    this.state.removeBlock(blockId);
    this.focus('add-' + date);
  }
  reorder(blockId: string, date: string, index: number): void {
    this.state.moveBlock(blockId, date, index);
    this.focus('block-' + blockId);
  }
  move(blockId: string, date: string): void {
    this.state.moveBlock(blockId, date, 8);
    this.focus('block-' + blockId);
  }
  async newPlan(): Promise<void> {
    if (!this.canLeave()) return;
    if (this.route.snapshot.paramMap.has('id')) await this.router.navigate(['/trips']);
    else {
      this.state.newPlan();
      await this.itinerary.activate();
    }
  }
  async deletePlan(): Promise<void> {
    await this.state.deletePlan();
    this.deleteConfirmation.set(false);
    if (this.state.selectedId() === null) await this.router.navigate(['/trips']);
  }
  resetBriefDraft(): void {
    const brief = this.state.buffer()?.brief ?? null;
    this.briefSource = brief;
    this.briefDraft.set(brief ? structuredClone(brief) : null);
    this.state.touch(false);
    this.errorField.set(null);
  }
  useCurrentServer(): void {
    this.state.useCurrentServer();
    this.resetBriefDraft();
  }
  async enterPlan(id: string | null): Promise<void> {
    this.focusIntent++;
    const epoch = ++this.routeEpoch;
    const identity = this.auth.identityEpoch();
    await this.state.enter(id);
    if (!this.destroyed && epoch === this.routeEpoch && identity === this.auth.identityEpoch())
      await this.itinerary.activate();
  }
  async refreshItineraryAvailability(): Promise<void> {
    const intent = ++this.focusIntent;
    const context = this.state.itineraryContext(),
      draft = this.state.buffer(),
      brief = this.briefDraft();
    await this.itinerary.refreshAvailability();
    const availability = this.itinerary.availability(),
      status = this.itinerary.status();
    const focusCurrent = () =>
      !this.destroyed &&
      context === this.state.itineraryContext() &&
      draft === this.state.buffer() &&
      brief === this.briefDraft() &&
      availability === this.itinerary.availability() &&
      status === this.itinerary.status() &&
      this.itinerary.pending() === null;
    if (
      intent === this.focusIntent &&
      focusCurrent() &&
      ['unavailable', 'unauthenticated', 'forbidden', 'disabled', 'unsupported'].includes(availability.kind)
    )
      this.focus('itinerary-status', intent, focusCurrent);
  }
  async generateItinerary(): Promise<void> {
    if (!this.itinerary.canGenerate()) return;
    this.state.invalidateBriefTickets();
    const intent = ++this.focusIntent;
    const foundation = this.state.captureEmptyFoundation();
    await this.itinerary.generate();
    if (intent !== this.focusIntent || !foundation || !this.state.isEmptyFoundationCurrent(foundation)) return;
    const preview = this.itinerary.preview(),
      status = this.itinerary.status();
    const focusCurrent = () =>
      this.state.isEmptyFoundationCurrent(foundation) &&
      preview === this.itinerary.preview() &&
      status === this.itinerary.status() &&
      this.itinerary.pending() === null;
    if (preview) this.focus('itinerary-preview-title', intent, focusCurrent);
    else if (this.itinerary.pending() === null) this.focus('itinerary-status', intent, focusCurrent);
  }
  async adoptItinerary(): Promise<void> {
    if (!this.itinerary.canAdopt()) return;
    this.state.invalidateBriefTickets();
    const intent = ++this.focusIntent;
    const focusCurrent = this.itinerary.captureAdoptionErrorFocusGuard();
    const adopted = await this.itinerary.adopt();
    if (intent !== this.focusIntent || this.destroyed) return;
    if (adopted) {
      const first = this.state.buffer()?.days.flatMap((day) => day.blocks)[0];
      if (first) this.focus(`block-${first.blockId}`, intent);
    } else if (focusCurrent && focusCurrent()) this.focus('itinerary-status', intent, focusCurrent);
  }
  dismissItinerary(): void {
    const intent = ++this.focusIntent;
    this.itinerary.dismiss();
    this.focus('generate-itinerary', intent);
  }
  itineraryMessage(): string {
    const availability = this.itinerary.availability().kind;
    const status = this.itinerary.status();
    const messages = {
      generating: 'Подбираем остановки. Редактор доступен; правки отменят это предложение.',
      'checking-adoption': 'Проверяем основу и пакет перед переносом. Редактор доступен.',
      candidate: 'Остановки заполнены. Выполнимость не проверена.',
      partial: 'Заполнено частично. Проверьте непокрытые пожелания и неизвестные.',
      empty: 'Подходящих остановок нет. Ручной редактор доступен.',
      unsupported: 'Основа не поддерживается для этого предложения.',
      staged:
        'Остановки перенесены в редактор как ваши намерения. Их можно изменить; для записи на сервер отдельно нажмите «Сохранить».',
      stale: 'Предложение устарело: основа или пакет изменились. Нужен новый явный расчёт.',
      expired: 'Срок предложения истёк. Перенос недоступен; нужен новый явный расчёт.',
      busy: 'Расчёт занят. Повторить можно отдельным действием позже.',
      deadline: 'Время расчёта истекло. Повторить можно отдельным действием.',
      conflict: 'Сначала сверьте план с сервером. Предложение не перенесено.',
      uncertain: 'Результат сохранения неизвестен. Сначала сверьте план с сервером.',
      disabled: 'Прогулочные предложения выключены. Ручной редактор доступен.',
      unauthenticated: 'Для предложений нужно подтвердить вход.',
      forbidden: 'Нет доступа к прогулочным предложениям.',
      unavailable: 'Предложение сейчас недоступно. Ручной редактор доступен.',
    };
    if (status !== 'idle') return messages[status] ?? '';
    return {
      unknown: 'Доступность предложений ещё не проверена.',
      checking: 'Проверяем доступность прогулочных предложений…',
      ready: 'Можно предложить остановки для сохранённой пустой основы.',
      disabled: messages.disabled,
      unauthenticated: messages.unauthenticated,
      forbidden: messages.forbidden,
      unavailable: messages.unavailable,
      unsupported: 'Для этого города пока нет прогулочных предложений. Ручной редактор доступен.',
    }[availability];
  }
  interestNames(values: string[]): string {
    return values.map((value) => labels[value as TripInterest] ?? value).join(', ') || 'Нет';
  }
  dayInterestCoverage(route: TripItineraryComputed, day: TripItineraryComputed['days'][number]) {
    const selected = new Set([...route.coveredInterests, ...route.unmetInterests]);
    const topics = new Set(day.blocks.flatMap((stop) => stop.tags));
    return {
      hasSelection: selected.size > 0,
      covered: tripInterests.filter((interest) => selected.has(interest) && topics.has(interest)),
      unmet: tripInterests.filter((interest) => selected.has(interest) && !topics.has(interest)),
    };
  }
  explanation(value: string): string {
    return (
      (
        {
          insufficientEligibleStops: 'Недостаточно подходящих остановок для выбранного темпа',
          unmetInterests: 'Часть пожеланий не покрыта',
          noEligibleStops: 'Нет подходящих остановок',
          searchLimited: 'Поиск остановлен на заданном пределе; это не доказательство отсутствия маршрута',
          arrivalScheduleNotPlanned: 'Расписание прибытия и отъезда не учтено',
          indoorReservationsNotPlanned: 'Входы в помещения и бронирования не спланированы',
          interdayTransfersNotPlanned: 'Переезды между днями не спланированы',
          totalCostUnknown: 'Полная стоимость неизвестна; соответствие бюджету не проверено',
          transferNotPlanned: 'Дорога из города отправления не спланирована',
          calibrationNotEvaluated: 'Калибровка пешей модели не проводилась',
          humanQualityNotEvaluated: 'Качество маршрута людьми не оценивалось',
          openingHoursUnknown: 'Часы доступа неизвестны',
          openingHoursExpiredOrNotApplicable: 'Нет актуальных часов доступа для даты поездки',
          walkingModelled: 'Пешие переходы рассчитаны по карте',
          destinationUnsupported: 'Для этого города пока нет прогулочных предложений',
          dateRangeUnsupported: 'Поддерживается поездка на 1–3 дня',
          historicalDatesUnsupported: 'Прошедшие даты не поддерживаются',
          horizonUnsupported: 'Даты вне поддерживаемого периода',
        } as Record<string, string>
      )[value] ?? value
    );
  }
  evidenceFor(preview: TripItineraryComputed, id: string | null): TripItineraryEvidence | undefined {
    return preview.evidence.find((evidence) => evidence.id === id);
  }
  distance(millimetres: string): string {
    return (Math.round(Number(millimetres) / 100000) / 10).toLocaleString('ru-RU', { maximumFractionDigits: 1 });
  }
  private validationTarget(): string {
    const d = this.state.buffer();
    if (!d) return 'trip-title';
    try {
      tripText(d.title, 100);
    } catch {
      return 'trip-title';
    }
    if (!Number.isInteger(d.brief.adults) || d.brief.adults < 1 || d.brief.adults > 9) return 'trip-adults';
    try {
      if (d.brief.totalBudget !== null) tripMoney(d.brief.totalBudget);
    } catch {
      return 'trip-budget';
    }
    if (d.expenseEstimates) {
      for (const kind of ['meals', 'transfers'] as const) {
        try {
          normalizeTripExpense(d.expenseEstimates[kind]);
        } catch {
          return 'trip-expense-' + kind;
        }
      }
    }
    for (const day of d.days)
      for (const b of day.blocks) {
        try {
          tripText(b.title, 100);
        } catch {
          return 'block-' + b.blockId;
        }
        try {
          if (b.note !== null) tripText(b.note, 500, true);
        } catch {
          return 'note-' + b.blockId;
        }
        if (
          (b.startTime === null) !== (b.endTime === null) ||
          (b.startTime !== null &&
            (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(b.startTime) ||
              !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(b.endTime!) ||
              b.endTime! <= b.startTime))
        )
          return 'start-' + b.blockId;
        try {
          if (b.estimate !== null) tripMoney(b.estimate.amount);
        } catch {
          return 'estimate-' + b.blockId;
        }
      }
    return 'trip-title';
  }
  confirmDelete(): void {
    this.deleteConfirmation.set(true);
    this.focus('confirm-delete');
  }
  cancelDelete(): void {
    this.deleteConfirmation.set(false);
    this.focus('delete-plan');
  }
  private focus(id: string, intent = ++this.focusIntent, valid: () => boolean = () => true): void {
    if (intent !== this.focusIntent || this.destroyed) return;
    afterNextRender(
      () => {
        if (intent === this.focusIntent && !this.destroyed && valid()) this.document.getElementById(id)?.focus();
      },
      { injector: this.injector },
    );
  }
}
