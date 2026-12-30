import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { TripBrief, TripOptionPreview } from '@travel/api-client';
import { displayAmount, optionCosts } from './trip-option-comparison';
import { TripOptionComparisonSummaryComponent } from './trip-option-comparison-summary.component';
import { clock } from './trip-walk-calendar';

export const optionLabels = {
  singleDisplayedMatch: 'По этим условиям показываем один вариант.',
  alternativeMatch: 'Другой вариант по исходным параметрам поездки.',
  directionUnsupported: 'Пример доступен для поездки из Москвы в Санкт-Петербург и обратно.',
  dateRangeUnsupported: 'Для примера выберите два или три календарных дня с одной или двумя ночами.',
  groupUnsupported: 'В одной комнате примера могут разместиться один или два взрослых.',
  horizonUnsupported: 'Выбранные даты выходят за период подбора исторического примера.',
  flightUnavailable: 'На эти даты и состав группы нет перелёта туда и обратно.',
  hotelUnavailable: 'В гостиницах нет номера для всей группы на все ночи поездки.',
  timeIncompatible: 'Время перелёта несовместимо с заездом или выездом из гостиницы.',
  budgetExceeded: 'Известные обязательные расходы превышают указанный бюджет.',
  calendarConflict: 'Время пересекается с записью календаря. Проверьте сохранённую программу.',
  airportTravelBusy:
    'Запись в календаре попадает на дорогу в аэропорт или обратный рейс. Выезд в аэропорт и время вылета сохранили.',
  airportBuffer: 'Перед отправлением в аэропорт нужны 15 свободных минут. В календаре это время занято.',
  departureUnavailable: 'После выезда недостаточно времени до отправления в аэропорт.',
  departureOccupied: 'В воскресенье уже есть прогулка. Перенос заменил бы её, поэтому оставили план без изменений.',
  morningUnavailable: 'До заселения не остаётся времени на прогулку.',
  dropOffBusy: 'Во время сдачи багажа есть запись в календаре.',
  pickupBusy: 'Получение багажа перед заселением пересекается с записью в календаре.',
  checkInBusy: 'Не хватает времени на заселение и подготовку к первой встрече. Нужно по 15 минут на каждое.',
  meetingBuffer: 'Перед второй встречей нет нужного запаса. Проверьте занятые промежутки между встречами.',
  noWalks: 'Ни в один из дней не удалось вместить прогулку.',
  onlyCompatibleOption: 'Только это сочетание перелёта и проживания подошло по заданным условиям.',
  moreInterests: 'Программа охватывает больше выбранных интересов.',
  moreStops: 'В заданном темпе можно посетить больше мест.',
  completeFlightAndStay: 'При равной программе известна полная цена перелёта и проживания.',
  lowerComparablePrice: 'При равной программе и полноте цены это сочетание стоит меньше.',
  equalByStableIds: 'Варианты равноценны. Для воспроизводимости выбран первый по идентификаторам предложений.',
  noWalkingWindow: 'После перелёта, заезда или выезда и дороги времени на прогулку не остаётся.',
  noEligibleStops: 'В доступный интервал не помещается подходящая прогулка.',
  architecture: 'архитектура',
  culture: 'культура',
  nature: 'природа',
  history: 'история',
  food: 'еда',
  flightBase: 'Перелёт туда и обратно',
  hotelBase: 'Проживание за все ночи',
  includedTax: 'Включённые налоги и сборы',
  localFee: 'Местный сбор',
  meals: 'питание',
  transfers: 'трансферы',
};
@Component({
  selector: 'app-trip-option-card',
  standalone: true,
  imports: [TripOptionComparisonSummaryComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './trip-option-card.component.html',
  styleUrl: './trip-option-card.component.scss',
})
export class TripOptionCardComponent {
  readonly result = input.required<TripOptionPreview>();
  readonly brief = input.required<TripBrief>();
  readonly historical = input(false);
  readonly comparisonId = input<string | null>(null);
  readonly heading = input('Москва — Санкт-Петербург — Москва');
  readonly headingId = computed(() =>
    this.comparisonId() ? this.comparisonId() + '-title' : 'trip-option-result-title',
  );
  readonly labels = optionLabels;
  readonly costs = computed(() => {
    const option = this.result().option;
    return option ? { ...optionCosts(option), budget: this.brief().totalBudget } : null;
  });
  localTime(iso: string): string {
    const local = `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
    if (!this.historical()) return local;
    const offset = iso.endsWith('Z') ? '' : iso.slice(-6);
    return `${local} UTC${offset}`;
  }
  readonly clock = clock;
  readonly amount = displayAmount;
}
