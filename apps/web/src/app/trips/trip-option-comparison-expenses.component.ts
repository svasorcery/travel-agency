import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { TripOptionPreview } from '@travel/api-client';
import {
  displayAmount,
  estimatedDifference,
  optionExpenseEstimate,
  type TripExpenseEstimates,
} from './trip-option-comparison';

@Component({
  selector: 'app-trip-option-comparison-expenses',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (hasFields()) {
      <details data-comparison-expenses>
        <summary>Учесть питание и трансфер</summary>
        <p>Оценки на всю группу за поездку. Если расхода нет, введите 0. Оценки действуют в этом сравнении.</p>
        <div class="expense-options">
          @for (row of rows(); track $index; let i = $index) {
            <fieldset data-expense-option>
              <legend>{{ names()[i] }}</legend>
              <div class="expense-fields">
                @for (field of row.fields; track field.kind) {
                  <label>
                    {{ field.label }}, {{ row.currency }}
                    <input
                      #estimate
                      type="text"
                      inputmode="decimal"
                      autocomplete="off"
                      maxlength="18"
                      [attr.data-expense]="field.kind"
                      [value]="field.value"
                      [attr.aria-invalid]="field.invalid ? 'true' : null"
                      [attr.aria-describedby]="field.invalid ? 'trip-expense-error-' + i + '-' + field.kind : null"
                      (input)="edit(i, field.kind, estimate.value)"
                      (keydown.enter)="$event.preventDefault()"
                    />
                  </label>
                  @if (field.invalid) {
                    <small class="error" [id]="'trip-expense-error-' + i + '-' + field.kind">
                      Введите сумму от 0, до двух знаков после запятой.
                    </small>
                  }
                }
              </div>
              <div role="status">
                @if (row.hasEstimate) {
                  <p data-expense-total>
                    {{ row.incomplete ? 'Учтено' : 'Оценка поездки' }}
                    <strong>
                      @for (total of row.totals; track total.currency) {
                        {{ amount(total.amount, total.currency) }}{{ $last ? '' : ' + ' }}
                      }
                    </strong>
                  </p>
                }
              </div>
            </fieldset>
          }
        </div>
        <div role="status">
          @if (difference(); as result) {
            <p data-expense-difference>
              @if (result.cheaper === null) {
                Оценки поездок совпадают.
              } @else {
                {{ names()[result.cheaper] }} · по оценке дешевле на {{ result.amount }}.
              }
            </p>
          }
        </div>
      </details>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    details {
      margin-block: 0.75rem;
      border: 1px solid oklch(0.79 0.02 165);
      border-radius: 6px;
      padding-inline: 0.75rem;
    }
    summary {
      padding-block: 0.75rem;
      line-height: 1.5;
      font-weight: 600;
      cursor: pointer;
    }
    details > p {
      margin: 0 0 0.75rem;
    }
    .expense-options {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 22rem), 1fr));
      gap: 0.75rem;
      padding-block-end: 0.75rem;
    }
    fieldset {
      min-width: 0;
      margin: 0;
      border: 1px solid oklch(0.79 0.02 165);
      border-radius: 6px;
    }
    legend {
      font-weight: 600;
      overflow-wrap: anywhere;
    }
    .expense-fields {
      display: grid;
      gap: 0.5rem;
    }
    label {
      display: grid;
      gap: 0.25rem;
    }
    input {
      box-sizing: border-box;
      width: 100%;
      min-height: 44px;
      padding: 0.45rem 0.65rem;
      border: 1px solid oklch(0.56 0.025 165);
      border-radius: 6px;
      font: inherit;
    }
    input[aria-invalid], .error {
      border-color: oklch(0.48 0.16 27);
      color: oklch(0.43 0.16 27);
    }
    [data-expense-total], [data-expense-difference] {
      margin-block: 0.75rem 0;
      line-height: 1.5;
    }
    [data-expense-difference] {
      margin-block: 0 0.75rem;
      font-weight: 600;
    }
  `,
})
export class TripOptionComparisonExpensesComponent {
  readonly options = input.required<NonNullable<TripOptionPreview['option']>[]>();
  readonly names = input.required<string[]>();
  readonly estimates = input.required<TripExpenseEstimates[]>();
  readonly estimatesChange = output<TripExpenseEstimates[]>();
  readonly rows = computed(() =>
    this.options().map((option, i) => optionExpenseEstimate(option, this.estimates()[i] ?? {})),
  );
  readonly hasFields = computed(() => this.rows().some((row) => row.fields.length > 0));
  readonly difference = computed(() =>
    this.rows().some((row) => row.hasEstimate) ? estimatedDifference(this.rows()) : null,
  );
  readonly amount = displayAmount;

  edit(index: number, kind: keyof TripExpenseEstimates, value: string): void {
    const estimates = this.estimates();
    this.estimatesChange.emit(
      this.options().map((_, i) => (i === index ? { ...estimates[i], [kind]: value } : (estimates[i] ?? {}))),
    );
  }
}
