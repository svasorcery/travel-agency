import {
  type TripBrief,
  type TripOptionAvailability,
  type TripRulesCandidate,
  type TripRulesSlot,
  tripBrief,
  tripCurrencies,
  tripDates,
  tripMoney,
} from '@travel/api-client';

export const ruleRows = ['originId', 'destinationId', 'dates', 'adults', 'interests', 'pace', 'budget'] as const;
export type RuleRow = (typeof ruleRows)[number];
export type Choice = 'phrase' | 'form' | 'correct' | 'none';
export type Choices = Partial<Record<RuleRow, Choice>>;
export type BriefPatch = Partial<TripBrief>;
export const rowNames: Record<RuleRow, string> = {
  originId: 'Откуда',
  destinationId: 'Куда',
  dates: 'Даты поездки',
  adults: 'Взрослые',
  interests: 'Интересы',
  pace: 'Темп',
  budget: 'Общий бюджет',
};
export const valueLabels: Record<string, string> = {
  'saint-petersburg': 'Санкт-Петербург',
  moscow: 'Москва',
  kaliningrad: 'Калининград',
  architecture: 'Архитектура',
  culture: 'Культура',
  nature: 'Природа',
  food: 'Еда',
  history: 'История',
  relaxed: 'Спокойный',
  balanced: 'Умеренный',
  active: 'Активный',
};
const stateLabels = {
  extracted: 'Распознано',
  missing: 'Не указано',
  ambiguous: 'Неоднозначно',
  invalid: 'Некорректно',
  unsupported: 'Вне условий примера',
};
const rowKeys = (row: RuleRow): TripRulesSlot[] =>
  row === 'dates' ? ['startDate', 'endDate'] : row === 'budget' ? [] : [row];
export function rowPatch(row: RuleRow, brief: TripBrief): BriefPatch {
  if (row === 'dates') return { startDate: brief.startDate, endDate: brief.endDate };
  if (row === 'budget') return { totalBudget: brief.totalBudget, currency: brief.currency };
  return { [row]: brief[row] };
}
function label(value: unknown): string {
  if (Array.isArray(value)) return value.map(label).join(', ') || 'Без предпочтений';
  if (value === null || value === undefined || value === '') return 'Не указано';
  return valueLabels[String(value)] ?? String(value);
}
export function formatRow(row: RuleRow, brief: BriefPatch): string {
  if (row === 'dates') return label(brief.startDate) + ' — ' + label(brief.endDate);
  if (row === 'budget')
    return brief.totalBudget ? brief.totalBudget + ' ' + brief.currency : 'Без ограничения · ' + brief.currency;
  return label(brief[row]);
}
export function inspectRow(row: RuleRow, candidate?: TripRulesCandidate, text = '') {
  const keys = rowKeys(row);
  const fields = candidate ? keys.map((key) => candidate.fields[key]) : [];
  const issues =
    candidate?.issues.filter((i) =>
      row === 'budget' ? i.code === 'unsupportedMoney' : i.slots.some((k) => keys.includes(k)),
    ) ?? [];
  const proposal =
    candidate && fields.length && fields.every((f) => f.state === 'extracted') && !issues.length
      ? (Object.fromEntries(keys.map((key) => [key, candidate.fields[key].value])) as BriefPatch)
      : null;
  const blocked = issues.length > 0 || fields.some((field) => field.state !== 'extracted' && field.state !== 'missing');
  const requiresChange =
    blocked && (row === 'originId' || row === 'destinationId' || issues.some((i) => i.code === 'unsupportedChildren'));
  const spans = [...fields.flatMap((f) => f.evidence), ...issues.flatMap((i) => i.evidence)];
  const quotes = [...new Set(spans.map((s) => text.slice(s.start, s.end)))];
  const weekendOnly =
    row === 'dates' &&
    issues.length === 1 &&
    issues[0].code === 'unsupportedDateExpression' &&
    quotes.length === 1 &&
    /^(?:на )?выходные$/iu.test(quotes[0].trim());
  const states = weekendOnly
    ? 'Выходные · точные даты выбираете вы'
    : [...new Set(fields.map((f) => stateLabels[f.state]))].join(', ');
  const alternatives = fields.flatMap((f) => f.alternatives.map(label));
  return { row, proposal, blocked, requiresChange, quotes, states: states || 'Не указано', alternatives };
}
export function rowProblem(row: RuleRow, patch: BriefPatch, profile: TripOptionAvailability): string | null {
  switch (row) {
    case 'originId':
      return patch.originId === 'moscow' ? null : 'Укажите отправление из Москвы.';
    case 'destinationId':
      return patch.destinationId === 'saint-petersburg'
        ? null
        : 'Направление примера — из Москвы в Санкт-Петербург и обратно.';
    case 'adults':
      return patch.adults === 1 || patch.adults === 2 ? null : 'Для одной комнаты укажите одного или двух взрослых.';
    case 'dates': {
      try {
        const dates = tripDates(patch.startDate ?? '', patch.endDate ?? '');
        const today = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Europe/Moscow',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(new Date(profile.asOfUtc));
        const limit = new Date(Date.parse(today + 'T00:00:00Z') + 30 * 86400000).toISOString().slice(0, 10);
        if (dates[0] < today || dates[dates.length - 1] > limit)
          return 'Даты исторического примера должны попадать в период ' + today + ' — ' + limit + '.';
        return dates.length === 2 || dates.length === 3 ? null : 'Укажите два или три календарных дня включительно.';
      } catch {
        return 'Укажите точные даты начала и конца по порядку.';
      }
    }
    case 'budget':
      try {
        if (!patch.currency || !tripCurrencies.includes(patch.currency)) return 'Проверьте валюту.';
        if (patch.totalBudget !== null) tripMoney(patch.totalBudget);
        return null;
      } catch {
        return 'Проверьте сумму и валюту вручную.';
      }
    default:
      return null;
  }
}
export function briefProblem(brief: TripBrief, profile: TripOptionAvailability): string | null {
  for (const row of ruleRows) {
    const problem = rowProblem(row, brief, profile);
    if (problem) return problem;
  }
  try {
    tripBrief(brief);
    return null;
  } catch {
    return 'Проверьте структурированные поля поездки.';
  }
}
