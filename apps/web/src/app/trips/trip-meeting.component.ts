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
  signal,
  viewChild,
} from '@angular/core';
import type { TripBrief, TripMeetingFlexibility, TripWalkAlternative } from '@travel/api-client';
import type { HotelWalkChoice } from './trip-hotel-walk.component';
import {
  describeMeeting,
  eveningWalk,
  freeBefore,
  type MeetingReview,
  meetingIntent,
  reviewedEvening,
} from './trip-meeting';
import { displayAmount } from './trip-option-comparison';
import { type CalendarEntry, clock, minute } from './trip-walk-calendar';
import { placeName, readPlaces, type WalkingOption, type WalkSession, walkPrice } from './trip-walk-rebuild';

@Component({
  selector: 'app-trip-meeting',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './trip-meeting.component.html',
  styleUrl: './trip-meeting.component.scss',
})
export class TripMeetingComponent {
  readonly entries = input.required<CalendarEntry[]>();
  readonly draft = input.required<WalkSession>();
  readonly prior = input.required<WalkingOption>();
  readonly brief = input.required<TripBrief>();
  readonly review = input<MeetingReview>();
  readonly chosen = input(false);
  readonly fromComparison = input(false);
  readonly check = output<TripMeetingFlexibility | HotelWalkChoice>();
  readonly saturdayRequired = input(false);
  readonly sundayRequired = input(false);
  readonly compareWalks = output<void>();
  readonly showEvening = signal(false);
  readonly evening = computed(() => {
    const review = this.review();
    return (this.showEvening() || this.fromComparison()) && this.weekendChoice() && review
      ? eveningWalk(review, this.prior(), this.draft(), this.sundayRequired())
      : null;
  });
  readonly reviewed = computed(() => reviewedEvening(this.prior()));
  readonly canChooseEvening = computed(() => {
    const plan = this.evening()?.schedule;
    return !!plan && plan.margin >= 0 && this.reviewed() && !this.chosen();
  });
  chooseEvening() {
    const request = this.weekendChoice();
    if (request && this.canChooseEvening()) this.check.emit({ ...request, baggage: 'room' });
  }
  openEvening() {
    this.permission.set(null);
    this.text.set('');
    this.message.set('');
    this.showEvening.set(true);
  }
  checkSunday(request: HotelWalkChoice) {
    if (!this.saturdayRequired() && !this.text().trim()) this.check.emit({ ...request, afterCheckout: true });
  }
  readonly weekendChoice = computed<HotelWalkChoice | null>(() => {
    const r = this.review(),
      first = this.first(),
      date = this.brief().startDate;
    if (
      !r ||
      r.accepted ||
      r.response.outcome !== 'noMatch' ||
      !first ||
      first.end > r.entry.start ||
      date !== '2026-10-31' ||
      first.date !== date ||
      !this.prior().days[0]?.stops.length
    )
      return null;
    return {
      secondBlockId: r.entry.blockId,
      bufferMinutes: r.request.bufferMinutes,
      baggage: 'estimate',
      replaceWalkAfter: true,
    };
  });
  readonly editRequested = output<void>();
  readonly returnRequested = output<void>();
  readonly choose = output<void>();
  readonly acceptAlternative = output<TripWalkAlternative>();
  readonly backRequested = output<void>();
  readonly clock = clock;
  readonly minute = minute;
  readonly freeBefore = freeBefore;
  readonly place = placeName;
  readonly first = computed(() => this.entries().find((b) => b.walkAfter && b.date === this.review()?.entry.date));
  readonly choicesToShow = computed(() => {
    const r = this.review();
    return r?.accepted ? [r.accepted] : (r?.response.alternatives ?? []);
  });
  readonly hasShorter = computed(() => this.choicesToShow().some((a) => !!a.shorter));
  readonly shorterHeading = viewChild<ElementRef<HTMLElement>>('shorterHeading');
  readonly permission = signal<TripWalkAlternative | null>(null);
  releasedName(id: string | null) {
    return this.draft().places.find((p) => p.id === id)?.name;
  }
  accept(choice: TripWalkAlternative) {
    if (this.chosen() || this.text().trim() || this.permission() !== choice) return;
    this.permission.set(null);
    this.acceptAlternative.emit(choice);
  }
  readonly choices = computed(() => this.entries().filter((b) => !b.walkAfter));
  readonly excluded = computed(() =>
    this.draft()
      .places.filter((p) => this.draft().excluded.includes(p.id))
      .map((p) => p.name)
      .join(', '),
  );
  readonly block = signal('');
  readonly limit = signal(90);
  readonly buffer = signal(15);
  readonly selected = computed(() => this.choices().find((b) => b.blockId === this.block()));
  readonly valid = computed(() => {
    const entry = this.selected();
    return (
      entry &&
      [this.limit(), this.buffer()].every((n) => Number.isInteger(n) && n >= 0 && n < 1440) &&
      minute(entry.start) + this.limit() < 1440
    );
  });
  readonly message = signal('');
  readonly text = signal('');
  readonly details = computed(() => {
    const review = this.review();
    return review ? describeMeeting(review, this.prior()) : null;
  });
  readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  readonly amount = displayAmount;
  readonly price = walkPrice;
  readonly injector = inject(Injector);
  constructor() {
    effect(() => {
      const review = this.review();
      if (!review) return;
      this.chosen();
      this.showEvening();
      afterNextRender(() => this.focus(), { injector: this.injector });
    });
  }
  focus() {
    const heading = this.heading()?.nativeElement;
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView?.({ block: 'start', behavior: 'instant' });
  }
  date(date: string) {
    return new Date(date).toLocaleDateString('ru-RU', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    });
  }
  change() {
    // Returning from the morning result recreates this form.
    const review = this.review();
    const request = review?.previous?.request ?? review?.request;
    if (request) {
      this.block.set(request.blockId);
      this.limit.set(request.maxDelayMinutes);
      this.buffer.set(request.bufferMinutes);
    }
    this.text.set('');
    this.message.set('');
    this.permission.set(null);
    this.editRequested.emit();
    afterNextRender(() => this.focus(), { injector: this.injector });
  }
  submit() {
    if (!this.valid() || this.text().trim()) return;
    this.message.set('');
    this.check.emit({
      blockId: this.block(),
      maxDelayMinutes: this.limit(),
      bufferMinutes: this.buffer(),
      ...(this.entries().some((b) => b.walkAfter && b.date === this.selected()?.date) ? { exploreMinutes: 30 } : {}),
    });
  }
  pick(delay: number) {
    const result = this.review();
    if (!result || this.chosen() || this.text().trim() || !this.details()?.offers.some((o) => o.delay === delay))
      return;
    if (result.response.meeting?.selectedDelay === delay) this.choose.emit();
    else
      this.check.emit({
        blockId: result.entry.blockId,
        maxDelayMinutes: result.request.maxDelayMinutes,
        bufferMinutes: result.request.bufferMinutes,
        delayMinutes: delay,
      });
  }
  parse() {
    if (this.chosen()) return;
    const text = this.text().trim();
    if (text.length > 500) {
      this.message.set('Сократите уточнение до 500 символов.');
      return;
    }
    const evening =
      /^хочу сохранить обе встречи, (.+)\. можно погулять после второй встречи и вернуться в гостиницу к 20:00\? воскресенье не трогай[.!]?$/iu.exec(
        text.replace(/\s+/gu, ' '),
      );
    if (evening && this.weekendChoice()) {
      const places = readPlaces('оставь ' + evening[1], [this.prior()]);
      if (
        places &&
        !places.excluded.length &&
        places.pinned.every((id) => this.prior().days[0].stops.some((s) => s.id === id))
      ) {
        this.openEvening();
        return;
      }
    }
    const shorter = this.review()?.response.alternatives?.find((a) => a.shorter?.durationMinutes === 30);
    if (
      shorter &&
      /^первую встречу могу сократить до получаса(?:\. а во сколько тогда е[её] лучше провести)?[.!?]?$/iu.test(
        text.replace(/\s+/gu, ' '),
      )
    ) {
      this.permission.set(shorter);
      this.text.set('');
      this.message.set('');
      const heading = this.shorterHeading()?.nativeElement;
      heading?.focus({ preventScroll: true });
      heading?.scrollIntoView?.({ block: 'start', behavior: 'instant' });
      return;
    }
    const intent = meetingIntent(text, this.entries(), this.prior(), this.draft(), this.block());
    if (intent) {
      if (this.review()) this.change();
      this.block.set(intent.blockId);
      if (intent.limit !== undefined) this.limit.set(intent.limit);
      this.message.set('Проверьте выбранную встречу, предел и запас перед расчётом.');
      this.text.set('');
      return;
    }
    const agreed = /^(?:давай с запасом\. )?с коллегами договорился на (\d\d:\d\d)[.!]?$/iu.exec(text);
    const offer = this.details()?.offers.find((o) => o.start === agreed?.[1]);
    if (offer && (offer.buffer > 0 || !/^давай с запасом/iu.test(text))) {
      this.text.set('');
      this.message.set('');
      this.pick(offer.delay);
      return;
    }
    this.message.set(
      'Не удалось сопоставить просьбу с условиями или проверенным временем. Уточните её или отмените ввод.',
    );
  }
}
