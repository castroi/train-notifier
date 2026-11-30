import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fetchRoutes } from './client.ts';

describe('fetchRoutes — response bounds', () => {
  const realFetch = globalThis.fetch;
  const env = { url: process.env.RAIL_URL, key: process.env.RAIL_API_KEY };

  beforeEach(() => {
    process.env.RAIL_URL = 'https://rail.test';
    process.env.RAIL_API_KEY = 'test-key';
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
    process.env.RAIL_URL = env.url;
    process.env.RAIL_API_KEY = env.key;
    if (env.url === undefined) delete process.env.RAIL_URL;
    if (env.key === undefined) delete process.env.RAIL_API_KEY;
  });

  function stubTravels(n: number): void {
    const travels = Array.from({ length: n }, () => ({
      departureTime: '2026-06-22T08:00:00',
      arrivalTime: '2026-06-22T09:00:00',
      trains: [],
    }));
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ result: { travels } }), { status: 200 });
  }

  it('drops travels past the cap from an oversized response', async () => {
    stubTravels(5_000);
    const out = await fetchRoutes(1, 2, new Date());
    assert.equal(out.result.travels.length, 400);
  });

  it('leaves a normal-sized response untouched', async () => {
    stubTravels(120);
    const out = await fetchRoutes(1, 2, new Date());
    assert.equal(out.result.travels.length, 120);
  });
});
