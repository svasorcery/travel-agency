import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { TripOptionPreview } from '@travel/api-client';
import { displayAmount, optionCosts } from './trip-option-comparison';

@Component({
  selector: 'app-trip-option-comparison-summary',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dl>
      <div>
        <dt>Перелёт и проживание</dt>
        <dd>
          @if (costs().incomplete) {
            <strong>Полная цена неизвестна</strong>
          } @else {
            <strong>
              @for (total of costs().totals; track total.currency) {
                {{ amount(total.amount, total.currency) }}{{ $last ? '' : ' + ' }}
              }
            </strong> за всю группу
          }
        </dd>
      </div>
      @if (option().days[0]; as arrivalDay) {
        <div>
          <dt>В день прилёта</dt>
          <dd>
            @if (arrivalDay.stops[0]; as firstStop) {
              <strong>Первая точка в {{ firstStop.start }}</strong>
            } @else {
              <strong>Прогулки в плане нет</strong>
            }
          </dd>
        </div>
      }
    </dl>
  `,
  styles: `
    :host {
      display: block;
    }
    dl {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr));
      gap: 0.75rem 1rem;
      margin-block: 0.75rem 1rem;
      padding: 0.75rem;
      border-radius: 6px;
      background: oklch(0.96 0.015 165);
    }
    dt {
      font-weight: 550;
    }
    dd {
      margin: 0.2rem 0 0;
      line-height: 1.5;
      overflow-wrap: anywhere;
    }
  `,
})
export class TripOptionComparisonSummaryComponent {
  readonly option = input.required<NonNullable<TripOptionPreview['option']>>();
  readonly costs = computed(() => optionCosts(this.option()));
  readonly amount = displayAmount;
}
