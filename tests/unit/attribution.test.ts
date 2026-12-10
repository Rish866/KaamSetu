// Tracked job links: only a well-formed code on the job page is kept; it expires after 30 days.
import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map<string, string>();
(globalThis as unknown as { window: unknown }).window = { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) } };
const { captureRef, clearRef, parseRef, pendingRef } = await import('../../src/lib/attribution.ts');
const job = '0b6c3e1a-2f4d-4a5b-9c8d-112233445566';

test('only an 8-character code with a job id on the job page is accepted', () => {
  assert.deepEqual(parseRef(`https://www.getkaamsetu.in/candidate/job?id=${job}&ref=ab12cd34`), { code: 'ab12cd34', job });
  assert.deepEqual(parseRef(`https://www.getkaamsetu.in/candidate/job.html?id=${job.toUpperCase()}&ref=ab12cd34`), { code: 'ab12cd34', job });
  for (const bad of [`https://www.getkaamsetu.in/?id=${job}&ref=ab12cd34`, `https://www.getkaamsetu.in/candidate/job?id=${job}&ref=AB12CD34`,
    `https://www.getkaamsetu.in/candidate/job?id=nope&ref=ab12cd34`, `https://www.getkaamsetu.in/candidate/job?id=${job}&ref=<script>`, 'not a url'])
    assert.equal(parseRef(bad), null, bad);
});

test('captured codes survive until used and expire after 30 days', () => {
  captureRef(`https://www.getkaamsetu.in/candidate/job?id=${job}&ref=ab12cd34`);
  assert.equal(pendingRef()?.code, 'ab12cd34');
  captureRef('https://www.getkaamsetu.in/login?role=candidate');
  assert.equal(pendingRef()?.code, 'ab12cd34', 'the sign-in redirect does not erase it');
  store.set('kaamsetu.ref', JSON.stringify({ code: 'ab12cd34', job, seen: new Date(Date.now() - 31 * 86400e3).toISOString() }));
  assert.equal(pendingRef(), null);
  clearRef(); assert.equal(store.size, 0);
});
