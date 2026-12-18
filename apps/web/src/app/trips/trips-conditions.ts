import type { TripInterest, TripPace, TripRulesCandidate } from '@travel/api-client';
import { tripDates, tripMinor, tripMoney } from '@travel/api-client';
import { type BriefPatch, type RuleRow, valueLabels } from './trips-rules-review';

// Conditions have a different lifetime from the most recent field proposal.
// Only finite values, never the message or its offsets, survive confirmation.
type Condition =
  | { kind: 'weekend' | 'weekdays' }
  | { kind: 'startDay' | 'endDay' | 'days' | 'nights' | 'month' | 'party'; value: number }
  | { kind: 'partialDates'; start: string; end: string }
  | { kind: 'excludeInterest'; value: TripInterest }
  | { kind: 'excludePace'; value: TripPace }
  | { kind: 'ceiling'; amount: string; currency: string | null }
  | { kind: 'unsupported'; value: keyof typeof unsupported };

export type TripCondition = Condition & { row: RuleRow; label: string };
export type ConditionConflict = { condition: TripCondition; message: string };

const unsupported = {
  children: 'поездка с детьми',
  direct: 'перелёт без пересадок',
  walking: 'ограничение пеших прогулок',
  train: 'поезд вместо самолёта',
  rooms: 'несколько номеров',
  breakfast: 'проживание с завтраком',
  baggage: 'багаж включён в цену',
  pet: 'поездка с питомцем',
  individualBudget: 'бюджет на человека или за день',
  relativeDates: 'относительные даты',
  otherMoney: 'сумма, которую нужно уточнить вручную',
};
const weekdays = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
const months = [
  'январе',
  'феврале',
  'марте',
  'апреле',
  'мае',
  'июне',
  'июле',
  'августе',
  'сентябре',
  'октябре',
  'ноябре',
  'декабре',
];
const numbers = new Map<string, number>([
  ['один', 1],
  ['одна', 1],
  ['одну', 1],
  ['два', 2],
  ['двое', 2],
  ['две', 2],
  ['три', 3],
  ['трое', 3],
  ['четыре', 4],
  ['пять', 5],
  ['шесть', 6],
  ['семь', 7],
  ['восемь', 8],
  ['девять', 9],
  ['десять', 10],
]);
const numberOf = (word: string) => numbers.get(word) ?? (/^\d{1,3}$/.test(word) ? Number(word) : undefined);

const monthNames = 'января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split(' ');
function calendarConditions(text: string): TripCondition[] {
  const conditions: TripCondition[] = [];
  if (/(?:не (?:на |в )?выходн|(?:по |в |только )будн)/u.test(text)) {
    conditions.push({ row: 'dates', kind: 'weekdays', label: 'только будни' });
  } else if (/(?<!\p{L})выходн(?:ые|ых|ым)(?!\p{L})/u.test(text)) {
    conditions.push({ row: 'dates', kind: 'weekend', label: 'на выходные' });
  }
  for (const match of text.matchAll(
    /(?<![\p{L}\d])(\d{1,3}|[а-я]+) (день|дня|дней|сутки|суток|ночь|ночи|ночей)(?!\p{L})/gu,
  )) {
    const value = numberOf(match[1]);
    if (value)
      conditions.push({
        row: 'dates',
        kind: match[2].startsWith('ноч') ? 'nights' : 'days',
        value,
        label: value + ' ' + match[2],
      });
  }
  if (/(?:на |ровно )неделю(?!\p{L})/u.test(text))
    conditions.push({ row: 'dates', kind: 'days', value: 7, label: 'на неделю' });
  for (const match of text.matchAll(/(?<!\p{L})с (\d{1,2}) по (\d{1,2}) ([а-я]+)(?![\p{L}]| \d{4})/gu)) {
    const month = monthNames.indexOf(match[3]) + 1;
    if (!month) continue;
    const day = (value: string) => String(month).padStart(2, '0') + '-' + value.padStart(2, '0');
    conditions.push({
      row: 'dates',
      kind: 'partialDates',
      start: day(match[1]),
      end: day(match[2]),
      label: 'с ' + match[1] + ' по ' + match[2] + ' ' + monthNames[month - 1],
    });
  }
  const words = new Set(text.split(/[^а-я]+/u));
  for (const [i, month] of months.entries()) {
    if (words.has(month)) conditions.push({ row: 'dates', kind: 'month', value: i + 1, label: 'в ' + month });
  }
  for (const match of text.matchAll(
    /(?<!\p{L})(с|со|в|во|по|до|обратно|возвращение) (?:следующ(?:ую|ий|ее) )?(воскресень[ея]|понедельник[а]?|вторник[а]?|сред[ауы]|четверг[а]?|пятниц[ауы]|суббот[ауы])(?!\p{L})/gu,
  )) {
    const day = ['воскресень', 'понедельник', 'вторник', 'сред', 'четверг', 'пятниц', 'суббот'].findIndex((stem) =>
      match[2].startsWith(stem),
    );
    if (day < 0) continue;
    const prefix = text.slice(0, match.index);
    const end =
      ['по', 'до', 'обратно', 'возвращение'].includes(match[1]) ||
      /(?:обратно|возвращение|вернуться|возвращаемся) $/u.test(prefix);
    conditions.push({
      row: 'dates',
      kind: end ? 'endDay' : 'startDay',
      value: day,
      label: (end ? 'возвращение' : 'вылет') + ' — ' + weekdays[day],
    });
  }
  return conditions;
}

function moneyConditions(text: string, mentioned: boolean): TripCondition[] {
  const conditions: TripCondition[] = [];
  if (
    /(?:на человека|с человека|в день|в сутки|за ночь|за день)/u.test(text) &&
    (mentioned || /бюджет|не дороже|тыс/u.test(text))
  ) {
    return [{ row: 'budget', kind: 'unsupported', value: 'individualBudget', label: unsupported.individualBudget }];
  }
  const limits =
    /(?<!\p{L})(?:не дороже|не больше|не более|максимум|бюджет(?:ом)?(?: до)?|до|уложиться в)\s*[:—-]?\s*(\d{1,9}(?: \d{3})*(?:[.,]\d{1,2})?)\s*(тыс(?:яч[аи]?|\.?)?|к)?\s*(руб(?:лей|ля|ль|\.)?|₽|rub|usd|доллар(?:ов|а)?|\$|евро|eur|€)?(?![\p{L}\d])/gu;
  for (const m of text.matchAll(limits)) {
    const rest = text.slice(m.index + m[0].length).trimStart();
    if (!m[2] && !m[3] && /^[-./]\d/u.test(rest)) continue;
    if (
      !m[2] &&
      !m[3] &&
      (/^(?:дн|ноч|сут|км|час|минут|шаг|взросл|человек|номер|пересад)/u.test(rest) ||
        (m[0].startsWith('до ') && Number(m[1].replaceAll(' ', '')) < 1000))
    )
      continue;
    const raw = m[1].replaceAll(' ', '').replace(',', '.');
    const currency = !m[3] ? null : /^(руб|₽|rub)/u.test(m[3]) ? 'RUB' : /^(евро|eur|€)/u.test(m[3]) ? 'EUR' : 'USD';
    try {
      const decimal = tripMoney(raw.replace(/\.\d$/, (digit) => digit + '0'));
      // One minor unit of a thousand is ten whole currency units.
      const amount = m[2] ? tripMoney(String(tripMinor(decimal) * 10n)) : decimal;
      const label = 'до ' + amount.replace(/\.00$/, '') + (currency ? ' ' + currency : ' (валюта не указана)');
      conditions.push({ row: 'budget', kind: 'ceiling', amount, currency, label });
    } catch {
      conditions.push({ row: 'budget', kind: 'unsupported', value: 'otherMoney', label: unsupported.otherMoney });
    }
  }
  return conditions;
}

function exclusions(text: string): TripCondition[] {
  const conditions: TripCondition[] = [];
  const topics: [TripInterest, RegExp][] = [
    ['architecture', /архитектур(?:а|у|ы|ой)/u],
    ['culture', /культур(?:а|у|ы|ой)/u],
    ['history', /истори(?:я|ю|и|ей)/u],
    ['nature', /природ(?:а|у|ы|ой)/u],
    ['food', /(?<!\p{L})ед(?:а|у|ы|ой)(?!\p{L})/u],
  ];
  const paces: [TripPace, RegExp][] = [
    ['active', /активн/u],
    ['balanced', /умеренн|сбалансированн/u],
    ['relaxed', /спокойн|нетороплив/u],
  ];
  for (const clause of text.split(/[.!?;]|\s+(?:но|зато|а)\s+|,\s*(?=(?:хочу|интересу|нуж|добав))/u)) {
    const excluded =
      clause.match(/(?:^|\s)(?:не (?:хочу|интересует|интересуют|нужны|нужна|нужен)|без|исключи|убери) (.+)/u)?.[1] ??
      clause.match(/^(.+?) не (?:интересует|нравится|нравятся|нужн)/u)?.[1];
    if (!excluded) continue;
    for (const [value, pattern] of topics) {
      if (pattern.test(excluded))
        conditions.push({
          row: 'interests',
          kind: 'excludeInterest',
          value,
          label: 'исключить интерес «' + valueLabels[value] + '»',
        });
    }
    for (const [value, pattern] of paces) {
      if (pattern.test(excluded))
        conditions.push({
          row: 'pace',
          kind: 'excludePace',
          value,
          label: 'исключить темп «' + valueLabels[value] + '»',
        });
    }
  }
  return conditions;
}

export function conditionsInTurn(source: string, issues: TripRulesCandidate['issues']): TripCondition[] {
  const text = source.toLowerCase().replaceAll('ё', 'е').replace(/\s+/g, ' ').trim();
  const has = (code: TripRulesCandidate['issues'][number]['code']) => issues.some((i) => i.code === code);
  const conditions = [
    ...calendarConditions(text),
    ...moneyConditions(text, has('unsupportedMoney')),
    ...exclusions(text),
  ];
  const unavailable = (row: RuleRow, value: keyof typeof unsupported) =>
    conditions.push({ row, kind: 'unsupported', value, label: unsupported[value] });
  if (has('unsupportedChildren') || /(?:с |плюс )(?:сыном|дочкой|дочерью|малышом)/u.test(text))
    unavailable('adults', 'children');
  if (/(?:без пересад|без остановок|прям(?:ой|ым|ые|ыми) (?:рейс|перелет)|не хочу пересад)/u.test(text))
    unavailable('originId', 'direct');
  if (
    /(?:без прогулок|меньше ходить|минимум пешком|мало ходить|не (?:хочу|могу) (?:много |долго )?(?:ходить|гулять)|не больше \d+ (?:км|шагов)|без долгих прогулок)/u.test(
      text,
    )
  )
    unavailable('pace', 'walking');
  if (/(?:на поезде|поездом|только поезд|без (?:самолет|перелет))/u.test(text)) unavailable('originId', 'train');
  if (/(?:два|две|2|три|3) (?:номера|комнаты)/u.test(text)) unavailable('adults', 'rooms');
  if (/(?:с завтраком|завтрак включен|с завтраками)/u.test(text)) unavailable('destinationId', 'breakfast');
  if (/(?:с багажом|багаж включен)/u.test(text)) unavailable('originId', 'baggage');
  if (/(?:с собакой|с кошкой|с питомцем)/u.test(text)) unavailable('adults', 'pet');
  if (has('unsupportedDateExpression') && /(?:сегодня|завтра|праздники|следующ(?:ие|ей|ую))/u.test(text))
    unavailable('dates', 'relativeDates');
  for (const m of text.matchAll(
    /(?<!\p{L})(?:нас|группа из) (\d+|[а-я]+)|(?<![\p{L}\d])(\d+|[а-я]+) (?:человека?|человек|взрослых?)(?!\p{L})/gu,
  )) {
    const value = numberOf(m[1] ?? m[2]);
    if (value && (m[1] || !m[0].includes('взросл') || has('unsupportedPartySize'))) {
      conditions.push({ row: 'adults', kind: 'party', value, label: 'число путешественников — ' + value });
    }
  }
  return conditions;
}

// An explicit change can replace only its own condition. In particular,
// correcting dates or the number of adults cannot withdraw a weekend or child.
export function combineConditions(
  previous: readonly TripCondition[],
  incoming: readonly TripCondition[],
  source = '',
): TripCondition[] | null {
  const text = source.toLowerCase().trim().replace(/\s+/g, ' ');
  const correction = /^(?:исправь(?:те)?|замени(?:те)?|поправка|точнее|передумал[аи]?)(?=[\s:,.!]|$)/u.test(text);
  const anyDays = /^(?:выходные (?:не обязательны|не важны)|можно и в будни|любые дни)[.!]?$/u.test(text);
  const noChildren = /^(?:теперь |едем |поедем )?без детей[.!]?$/u.test(text);
  function replaces(old: TripCondition, current: TripCondition) {
    if (old.kind === 'weekend' || old.kind === 'weekdays')
      return current.kind === 'weekend' || current.kind === 'weekdays';
    return (
      old.kind === current.kind &&
      ['days', 'nights', 'party', 'month', 'startDay', 'endDay', 'partialDates', 'ceiling'].includes(old.kind)
    );
  }
  const next = previous.filter((old) => {
    if (anyDays && old.kind === 'weekend') return false;
    if (noChildren && old.kind === 'unsupported' && old.value === 'children') return false;
    return !correction || !incoming.some((current) => replaces(old, current));
  });
  for (const condition of incoming) {
    if (anyDays && (condition.kind === 'weekend' || condition.kind === 'weekdays')) continue;
    if (!next.some((c) => c.row === condition.row && c.kind === condition.kind && c.label === condition.label))
      next.push(condition);
    if (next.length > 24) return null;
  }
  return next;
}

function conditionProblem(rule: TripCondition, patch: BriefPatch): string | null {
  switch (rule.kind) {
    case 'unsupported':
      return 'Демо не может учесть условие «' + rule.label + '».';
    case 'excludeInterest':
      return patch.interests?.includes(rule.value)
        ? 'В предпочтениях остался исключённый интерес «' + valueLabels[rule.value] + '».'
        : null;
    case 'excludePace':
      return patch.pace === rule.value ? 'Сейчас выбран исключённый темп «' + valueLabels[rule.value] + '».' : null;
    case 'party':
      if (rule.value > 2) return 'В примере доступно размещение только для одного или двух взрослых.';
      return patch.adults === rule.value
        ? null
        : 'Ранее указано путешественников — ' + rule.value + '. Сейчас взрослых — ' + patch.adults + '.';
    case 'ceiling':
      if (!patch.totalBudget)
        return 'Укажите общий бюджет и валюту вручную. Сумма из сообщения не переносится автоматически.';
      if (rule.currency && patch.currency !== rule.currency)
        return 'Валюта отличается от указанной. Демо не пересчитывает валюты.';
      try {
        return tripMinor(tripMoney(patch.totalBudget)) > tripMinor(rule.amount)
          ? 'Указанный вручную бюджет выше ограничения «' + rule.label + '».'
          : null;
      } catch {
        return 'Проверьте сумму в форме.';
      }
  }
  if (!patch.startDate || !patch.endDate) return null;
  let dates: string[];
  try {
    dates = tripDates(patch.startDate, patch.endDate);
  } catch {
    return null;
  }
  const days = dates.map((date) => new Date(date + 'T00:00:00Z').getUTCDay());
  const span =
    patch.startDate + ' (' + weekdays[days[0]] + ') — ' + patch.endDate + ' (' + weekdays[days[days.length - 1]] + ')';
  switch (rule.kind) {
    case 'weekend':
      return days.includes(6) && days.includes(0)
        ? null
        : span + '. Для поездки на выходные нужны суббота и воскресенье.';
    case 'weekdays':
      return days.some((day) => day === 0 || day === 6) ? span + '. Вы просили только будни.' : null;
    case 'startDay':
    case 'endDay':
      return days[rule.kind === 'startDay' ? 0 : days.length - 1] === rule.value
        ? null
        : span + '. Условие «' + rule.label + '» не выполнено.';
    case 'partialDates':
      return patch.startDate.slice(5) === rule.start && patch.endDate.slice(5) === rule.end
        ? null
        : span + '. Вы просили «' + rule.label + '».';
    case 'month':
      return dates.every((d) => Number(d.slice(5, 7)) === rule.value)
        ? null
        : span + '. Вы хотели поехать ' + rule.label + '.';
    case 'days':
    case 'nights': {
      const nights = rule.kind === 'nights';
      const count = dates.length - (nights ? 1 : 0);
      return count === rule.value
        ? null
        : 'Вы просили «' + rule.label + '». По выбранным датам ' + (nights ? 'ночей' : 'дней') + ' — ' + count + '.';
    }
  }
}

export function conditionConflicts(conditions: readonly TripCondition[], brief: BriefPatch): ConditionConflict[] {
  return conditions.flatMap((condition) => {
    const message = conditionProblem(condition, brief);
    return message ? [{ condition, message }] : [];
  });
}
