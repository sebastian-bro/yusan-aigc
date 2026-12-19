// Unit tests verifying FIFO serialization, error isolation, and per-key independence of runSerializedDbWrite.
import { describe, expect, it } from 'vitest';
import { runSerializedDbWrite } from '../src/index.js';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('runSerializedDbWrite', () => {
  it('executes concurrent tasks strictly in FIFO sequential order for the same lock key', async () => {
    const dbKey = {};
    const events: string[] = [];
    let inFlight = 0;
    let maxInFlight = 0;

    const results = await Promise.all(
      [1, 2, 3, 4].map((id) =>
        runSerializedDbWrite(dbKey, async () => {
          inFlight += 1;
          maxInFlight = Math.max(maxInFlight, inFlight);
          events.push(`start:${id}`);
          await delay(id === 1 ? 25 : 5);
          events.push(`end:${id}`);
          inFlight -= 1;
          return id * 10;
        }),
      ),
    );

    expect(results).toEqual([10, 20, 30, 40]);
    expect(maxInFlight).toBe(1);
    expect(events).toEqual([
      'start:1', 'end:1',
      'start:2', 'end:2',
      'start:3', 'end:3',
      'start:4', 'end:4',
    ]);
  });

  it('does not poison subsequent queued tasks when an earlier task rejects', async () => {
    const dbKey = {};
    const p1 = runSerializedDbWrite(dbKey, async () => {
      await delay(10);
      throw new Error('simulated write failure');
    });
    const p2 = runSerializedDbWrite(dbKey, async () => 'recovered-ok');

    await expect(p1).rejects.toThrow('simulated write failure');
    await expect(p2).resolves.toBe('recovered-ok');

    const p3 = runSerializedDbWrite(dbKey, async () => 'after-idle');
    await expect(p3).resolves.toBe('after-idle');
  });

  it('allows distinct lock keys to run independently in parallel', async () => {
    const keyA = {};
    const keyB = {};
    let maxConcurrent = 0;
    let active = 0;
    const run = async (key: object) =>
      runSerializedDbWrite(key, async () => {
        active += 1;
        maxConcurrent = Math.max(maxConcurrent, active);
        await delay(25);
        active -= 1;
      });

    await Promise.all([run(keyA), run(keyB)]);
    expect(maxConcurrent).toBe(2);
  });
});
