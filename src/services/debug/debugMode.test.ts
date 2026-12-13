import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearLlmExchanges,
  clearWireEvents,
  getLlmExchanges,
  getWireEvents,
  patchLlmExchange,
  recordWireEvent,
  upsertLlmExchange,
} from './debugMode';

describe('debugMode wire & LLM payload logger', () => {
  beforeEach(() => {
    clearWireEvents();
    clearLlmExchanges();
  });

  it('records bounded wire events in chronological order and clears cleanly', () => {
    recordWireEvent({ direction: 'out', type: 'HELLO', peerId: 'p1', bytes: 120 });
    recordWireEvent({ direction: 'in', type: 'SYNC_SNAPSHOT', peerId: 'p1', bytes: 4200 });

    const events = getWireEvents();
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ direction: 'out', type: 'HELLO', bytes: 120 });
    expect(events[1]).toMatchObject({ direction: 'in', type: 'SYNC_SNAPSHOT', bytes: 4200 });

    clearWireEvents();
    expect(getWireEvents()).toHaveLength(0);
  });

  it('records and patches full LLM prompt payloads & raw responses for debug inspection', () => {
    upsertLlmExchange({
      id: 'job-1',
      timestamp: 1000,
      mode: 'respond',
      provider: 'horde',
      model: 'Test-12B',
      runnerName: 'Host',
      compactMode: false,
      estimatedTokens: 450,
      includedEntries: 4,
      recalledCount: 1,
      requestPayload: {
        prompt: 'Campaign: Test\nGM:',
        messages: [{ role: 'system', content: 'Campaign: Test' }],
        stopSequences: ['\n###'],
        params: { maxLength: 420 },
      },
    });

    patchLlmExchange('job-1', {
      rawResponse: 'The door swings open.\nDIRECTOR:\nPHASE: loot_round',
      durationMs: 1250,
      parsedResult: { valid: true, prose: 'The door swings open.' },
    });

    const list = getLlmExchanges();
    expect(list).toHaveLength(1);
    expect(list[0].requestPayload.prompt).toContain('Campaign: Test');
    expect(list[0].rawResponse).toContain('PHASE: loot_round');
    expect(list[0].parsedResult?.valid).toBe(true);
    expect(list[0].durationMs).toBe(1250);
  });
});
