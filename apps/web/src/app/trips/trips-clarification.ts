import type { TripBrief, TripOptionAvailability, TripRulesCandidate } from '@travel/api-client';
import { tripInterests } from '@travel/api-client';
import type { TripCondition } from './trips-conditions';
import {
  type BriefPatch,
  type Choice,
  type Choices,
  formatRow,
  inspectRow,
  type RuleRow,
  rowPatch,
  rowProblem,
  ruleRows,
} from './trips-rules-review';

type Evidence = ReturnType<typeof inspectRow>;
interface Decision {
  evidence?: Evidence;
  choice?: Choice;
  edit?: BriefPatch;
  accepted?: boolean;
  source?: Choice;
}
export interface ReviewField extends Decision {
  previous?: Decision;
}
export type ReviewFields = Partial<Record<RuleRow, ReviewField>>;

export const questions: Record<RuleRow, string> = {
  originId: 'Откуда вылетаете?',
  destinationId: 'Куда хотите поехать?',
  dates: 'Когда вылетаете и возвращаетесь?',
  adults: 'Сколько взрослых поедет?',
  interests: 'Что хотите посмотреть?',
  pace: 'Какой темп прогулок выбрать?',
  budget: 'Как учесть бюджет?',
};

export function sameValue(a: BriefPatch, b: BriefPatch): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function formFields(draft: TripBrief, sources: Choices = {}): ReviewFields {
  // Don't infer that the user chose the creation form's default values.
  const filled: Record<RuleRow, boolean> = {
    originId: !!draft.originId,
    destinationId: draft.destinationId !== 'saint-petersburg',
    dates: !!(draft.startDate || draft.endDate),
    adults: draft.adults !== 1,
    interests: draft.interests.length > 0,
    pace: draft.pace !== 'balanced',
    budget: draft.totalBudget !== null,
  };
  const fields: ReviewFields = {};
  for (const row of ruleRows) {
    if (sources[row] || filled[row]) fields[row] = { source: sources[row] ?? 'form', accepted: true };
  }
  return fields;
}

function selected(field: Decision, current: BriefPatch) {
  if (field.choice === 'phrase') return field.evidence?.proposal;
  if (field.choice === 'correct') return field.edit;
  if (field.choice === 'none') return { ...current, totalBudget: null };
  if (field.choice === 'form' || field.accepted) return current;
  return field.evidence?.proposal;
}

// Bare answers have meaning only while that exact question is on screen.
// The one-shot parser treats a bare city as a destination and bare numbers as missing.
function contextualAnswer(candidate: TripRulesCandidate, text: string, asked?: RuleRow): TripRulesCandidate {
  const answer = text.trim().toLowerCase().replace(/[.!]$/, '');
  const start = text.indexOf(text.trim());
  const evidence = [{ start, end: start + answer.length }];
  if (asked === 'originId' && answer === 'москва') {
    return {
      ...candidate,
      fields: {
        ...candidate.fields,
        originId: { state: 'extracted', value: 'moscow', evidence, alternatives: [] },
        destinationId: { state: 'missing', value: null, evidence: [], alternatives: [] },
      },
      issues: candidate.issues.filter((issue) => issue.code !== 'unsupportedDestination'),
    };
  }
  if (asked === 'adults' && candidate.fields.adults.state === 'missing') {
    const count = ['1', 'один', 'одна'].includes(answer) ? 1 : ['2', 'два', 'двое'].includes(answer) ? 2 : null;
    if (count)
      return {
        ...candidate,
        fields: {
          ...candidate.fields,
          adults: { state: 'extracted', value: count, evidence, alternatives: [] },
        },
      };
  }
  return candidate;
}

function isManual(field: Decision) {
  return field.accepted || field.choice === 'correct' || field.choice === 'form' || field.choice === 'none';
}

export function mergeAnswer(
  fields: ReviewFields,
  draft: TripBrief,
  response: TripRulesCandidate,
  text: string,
  asked?: RuleRow,
  incoming: readonly TripCondition[] = [],
) {
  const candidate = contextualAnswer(response, text, asked);
  const next = { ...fields };
  const correction = /^\s*(?:исправь(?:те)?|замени(?:те)?|поправка|точнее|нет[,!])(?=[\s:,.!]|$)/iu.test(text);
  let understood = false;
  for (const row of ruleRows) {
    const evidence = inspectRow(row, candidate, text);
    // A numeric cap without a currency may be absent from the v1 money issues.
    if (row === 'budget' && incoming.some((c) => c.kind === 'ceiling')) evidence.blocked = true;
    if (!evidence.proposal && !evidence.blocked) continue;
    understood = true;
    const old = fields[row] ?? {};
    const current = rowPatch(row, draft);
    const prior = selected(old, current);
    // A condition supplied *after* concrete dates must be checked against those
    // dates too. Don't replace a pair by an empty "unsupported" proposal.
    if (
      row === 'dates' &&
      prior?.startDate &&
      prior.endDate &&
      !evidence.proposal &&
      incoming.some((c) => c.row === 'dates') &&
      !candidate.issues.some(
        (i) => i.slots.includes('startDate') && !['unsupportedDateExpression', 'incompleteDatePair'].includes(i.code),
      ) &&
      !/\d{4}|\d{1,2}\.\d{1,2}/u.test(text)
    )
      continue;
    if (
      row === 'interests' &&
      prior?.interests?.length &&
      evidence.proposal?.interests?.length &&
      /(?:^|\s)(?:ещё|еще|добавь|также|плюс)(?=\s|,|$)/iu.test(text)
    ) {
      const all = [...prior.interests, ...evidence.proposal.interests];
      evidence.proposal = { interests: tripInterests.filter((i) => all.includes(i)) };
      evidence.quotes = [...new Set([...(old.evidence?.quotes ?? []), ...evidence.quotes])].slice(-5);
      if (!isManual(old) && !old.previous) {
        next[row] = { source: old.source, evidence };
        continue;
      }
    }
    // A previously unsupported direction cannot turn into the supported
    // default merely because a later message mentions the demo city.
    if (
      (row === 'originId' || row === 'destinationId') &&
      old.evidence?.requiresChange &&
      !old.choice &&
      !correction &&
      evidence.proposal
    ) {
      evidence.blocked = true;
      evidence.requiresChange = true;
      evidence.quotes = [...new Set([...old.evidence.quotes, ...evidence.quotes])].slice(0, 5);
      evidence.states = 'Уточните замену города';
      next[row] = { source: old.source, evidence };
      continue;
    }
    if (evidence.proposal) {
      const earlier = old.previous && !old.choice && selected(old.previous, current);
      if (earlier && sameValue(evidence.proposal, earlier)) {
        next[row] = { ...old.previous, evidence };
        continue;
      }
      if (prior && sameValue(evidence.proposal, prior)) {
        if (!earlier || (asked === row && old.previous && !isManual(old.previous))) {
          next[row] = { ...old, evidence, previous: undefined };
          continue;
        }
      }
    }
    // A follow-up never implicitly revokes a manual choice. Keep at most one
    // alternative per row and resolve offsets before discarding the turn text.
    const { previous: alternative, ...decision } = old;
    const retained = alternative && !old.choice ? alternative : prior ? decision : undefined;
    const previous = correction && retained && !isManual(retained) ? undefined : retained;
    next[row] = { source: old.source, evidence, previous };
  }
  return { fields: next, understood };
}

export function reviewRow(row: RuleRow, fields: ReviewFields, draft: TripBrief, profile: TripOptionAvailability) {
  const field = fields[row] ?? {};
  const { choice, edit, previous, source = 'form' } = field;
  const info = field.evidence ?? inspectRow(row);
  const current = rowPatch(row, draft);
  const patch = selected(field, current) ?? current;
  const prior = previous && selected(previous, current);
  const conflict = !choice && !!prior;
  const decided = !!choice || field.accepted;
  const missing = !decided && !info.proposal && (row === 'adults' || row === 'destinationId');
  const required = !decided && (info.blocked || missing || conflict);
  const invalid =
    choice === 'correct' && !edit
      ? 'Введите исправленное значение.'
      : choice === 'correct' && row === 'budget' && info.blocked && patch.totalBudget === null
        ? 'Укажите сумму или выберите «Без бюджета».'
        : rowProblem(row, patch, profile);
  const problem =
    invalid ||
    (required
      ? info.requiresChange
        ? 'Явно измените пожелание для этого примера.'
        : row === 'budget'
          ? 'Подтвердите сумму и валюту или выберите «Без бюджета».'
          : conflict
            ? 'Значения расходятся. Выберите одно.'
            : 'Уточните значение или подтвердите его из формы.'
      : null);
  const needsSelection = !decided && !!info.proposal && !sameValue(info.proposal, current);
  const selectedSource = choice && choice !== 'form' ? choice : source;
  return {
    ...info,
    choice,
    source,
    selectedSource,
    current,
    patch,
    problem,
    needsSelection,
    prior: prior && !info.requiresChange ? formatRow(row, prior) : null,
    canSelectTogether: !!info.proposal && !info.blocked && !previous && !decided && !invalid,
  };
}
