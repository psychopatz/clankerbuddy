import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearWireEvents,
  getWireEvents,
  recordWireEvent,
} from './debugMode';

describe('debugMode wire logger', () => {
  beforeEach(() => {
    clearWireEvents();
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
});
