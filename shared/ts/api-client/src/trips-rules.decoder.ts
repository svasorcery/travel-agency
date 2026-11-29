import { tripBound, tripGuid, tripRecord, tripText } from './trips.decoder';
import type { TripBriefEvidence, TripBriefField } from './trips-brief.types';
import { briefList, briefMember, briefSpans, decodeBriefField, failBrief } from './trips-brief-field.codec';

export const tripRulesSlots = [
  'originId',
  'destinationId',
  'startDate',
  'endDate',
  'adults',
  'interests',
  'pace',
] as const;
export type TripRulesSlot = (typeof tripRulesSlots)[number];
const dates = ['startDate', 'endDate'] as const;
const issueSlots = {
  unsupportedOrigin: ['originId'],
  originConflict: ['originId'],
  unsupportedDestination: ['destinationId'],
  destinationConflict: ['destinationId'],
  adultConflict: ['adults'],
  adultBounds: ['adults'],
  unsupportedPartySize: ['adults'],
  partyComposition: ['adults'],
  unsupportedChildren: ['adults'],
  paceConflict: ['pace'],
  unsupportedMoney: [],
  unsupportedAction: [],
  unsupportedBooking: [],
  yearMissing: dates,
  invalidDate: dates,
  dateFormatAmbiguous: dates,
  dateConflict: dates,
  weekdayDateConflict: dates,
  reversedDates: dates,
  dateBounds: dates,
  durationBounds: dates,
  dateDurationConflict: dates,
  unsupportedDateExpression: dates,
  incompleteDatePair: dates,
} satisfies Record<string, readonly TripRulesSlot[]>;
type IssueCode = keyof typeof issueSlots;
const issueCodes = Object.keys(issueSlots) as IssueCode[];
export interface TripRulesRequest {
  requestId: string;
  rulesVersion: 1;
  text: string;
}
export interface TripRulesCandidate {
  requestId: string;
  rulesVersion: 1;
  fields: Record<TripRulesSlot, TripBriefField>;
  issues: { code: IssueCode; slots: TripRulesSlot[]; evidence: TripBriefEvidence[] }[];
}
export function decodeTripRulesAvailability(raw: unknown) {
  const fields = tripRecord(raw, ['mode', 'rulesVersion', 'profileId']);
  if (fields['mode'] !== 'rules' || fields['rulesVersion'] !== 1 || fields['profileId'] !== 'spb-option') failBrief();
  return { mode: 'rules', rulesVersion: 1, profileId: 'spb-option' } as const;
}
export function tripRulesRequest(raw: unknown): TripRulesRequest {
  const fields = tripRecord(raw, ['requestId', 'rulesVersion', 'text']);
  const text = tripText(fields['text'], 1000, true);
  if (fields['rulesVersion'] !== 1 || !text.trim() || new TextEncoder().encode(text).byteLength > 4096) failBrief();
  const result = { requestId: tripGuid(fields['requestId']), rulesVersion: 1, text } as const;
  tripBound(result, 8192);
  return result;
}
export function decodeTripRulesCandidate(raw: unknown, request: TripRulesRequest): TripRulesCandidate {
  tripBound(raw, 16384);
  const value = tripRecord(raw, ['requestId', 'rulesVersion', 'fields', 'issues']);
  if (value['rulesVersion'] !== 1 || tripGuid(value['requestId']) !== request.requestId) failBrief();
  const fields = tripRecord(value['fields'], [...tripRulesSlots]);
  const decoded = {} as TripRulesCandidate['fields'];
  for (const key of tripRulesSlots) {
    const field = decodeBriefField(fields[key], key, request.text);
    if (
      field.state === 'extracted' &&
      ((key === 'originId' && field.value !== 'moscow') ||
        (key === 'destinationId' && field.value !== 'saint-petersburg'))
    )
      failBrief();
    decoded[key] = field;
  }
  const issues = briefList(value['issues'], issueCodes.length, (item) => {
    const issue = tripRecord(item, ['code', 'slots', 'evidence']);
    const code = briefMember(issue['code'], issueCodes);
    const slots = briefList(issue['slots'], 7, (slot) => briefMember(slot, tripRulesSlots));
    const evidence = briefSpans(issue['evidence'], request.text);
    const expected = issueSlots[code];
    if (!evidence.length || expected.length !== slots.length || !expected.every((slot) => slots.includes(slot)))
      failBrief();
    return { code, slots, evidence };
  });
  if (new Set(issues.map((issue) => issue.code)).size !== issues.length) failBrief();
  return { requestId: request.requestId, rulesVersion: 1, fields: decoded, issues };
}
