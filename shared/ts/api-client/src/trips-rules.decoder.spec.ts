import { parseTripBriefJson } from './trips-brief.decoder';
import {
  decodeTripRulesAvailability,
  decodeTripRulesCandidate,
  tripRulesRequest,
  tripRulesSlots,
} from './trips-rules.decoder';

const request = { requestId: '11111111-1111-4111-8111-111111111111', rulesVersion: 1 as const, text: '🗺Москва' };
const evidence = [{ start: 2, end: 7 }];
const missing = { state: 'missing', value: null, evidence: [], alternatives: [] };
const fields = Object.fromEntries(tripRulesSlots.map((key) => [key, missing]));
const response = { requestId: request.requestId, rulesVersion: 1, fields, issues: [] };
describe('Rule-based candidate version 1', () => {
  it('requires the exact explicitly disclosed local profile and bounds input before transport', () => {
    const discovery = { mode: 'rules', rulesVersion: 1, profileId: 'spb-option' };
    expect(decodeTripRulesAvailability(discovery)).toEqual(discovery);
    for (const data of [
      { ...discovery, mode: 'model' },
      { ...discovery, rulesVersion: 2 },
      { ...discovery, processorId: 'local' },
    ])
      expect(() => decodeTripRulesAvailability(data)).toThrow();
    expect(tripRulesRequest({ ...request, text: '🗺'.repeat(1000) }).text.length).toBe(2000);
    for (const data of [
      { ...request, text: 'а'.repeat(1001) },
      { ...request, text: '\ud800' },
      { ...request, text: ' ' },
      { ...request, extra: true },
    ])
      expect(() => tripRulesRequest(data)).toThrow();
  });
  it('preserves five typed states, alternatives, issue slots and original UTF-16 ranges', () => {
    const fs = {
      ...fields,
      originId: { state: 'extracted', value: 'moscow', alternatives: [], evidence },
      pace: { state: 'ambiguous', value: null, alternatives: ['relaxed', 'active'], evidence },
      adults: { state: 'unsupported', value: null, alternatives: [], evidence },
      startDate: { state: 'invalid', value: null, alternatives: [], evidence },
      interests: { state: 'extracted', value: [], alternatives: [], evidence },
    };
    const input = { ...response, fields: fs, issues: [{ code: 'paceConflict', slots: ['pace'], evidence }] };
    expect(decodeTripRulesCandidate(input, request)).toEqual(input);
  });
  it('rejects mismatched requests, unsupported schema, field/value combinations and split surrogate ranges', () => {
    const mutate = (field: string, state: string, value: unknown, ev = evidence) => ({
      ...response,
      fields: { ...fields, [field]: { state, value, evidence: ev, alternatives: [] } },
    });
    for (const data of [
      { ...response, requestId: '22222222-2222-4222-8222-222222222222' },
      { ...response, rulesVersion: 2 },
      { ...response, text: request.text },
      { ...response, fields: { ...fields, durationDays: missing } },
      mutate('originId', 'extracted', 'kaliningrad'),
      mutate('adults', 'extracted', '2'),
      mutate('pace', 'missing', null),
      mutate('startDate', 'extracted', '2026-02-29'),
      mutate('originId', 'extracted', 'moscow', [{ start: 1, end: 2 }]),
      mutate('adults', 'unsupported', null, [{ start: 2, end: 9 }]),
      { ...response, issues: [{ code: 'unrecognized', slots: ['adults'], evidence }] },
      { ...response, issues: [{ code: 'paceConflict', slots: [], evidence }] },
      { ...response, issues: [{ code: 'unsupportedDestination', slots: ['adults'], evidence }] },
    ])
      expect(() => decodeTripRulesCandidate(data, request)).toThrow();
    expect(() => parseTripBriefJson('{"rulesVersion":1,"rulesVersion":1}', 16384)).toThrow();
    expect(() => parseTripBriefJson(' '.repeat(16384) + '{}', 16384)).toThrow();
  });
});
