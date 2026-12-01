import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
// @ts-expect-error plain ESM script without types
import { hashInline, withHashes } from '../../scripts/csp-hash.mjs';

const sha = (s: string) => createHash('sha256').update(s).digest('base64');

test('hashes only inline scripts with a body, not external ones', () => {
  const html = '<script src="/a.js"></script><script id="x">globalThis.a=1;</script><script></script>';
  assert.deepEqual(hashInline(html), [sha('globalThis.a=1;')]);
});

test('adds hashes to script-src, replaces old hashes, keeps other directives', () => {
  const out = withHashes("default-src 'self'; script-src 'self' 'sha256-old='; style-src 'self' 'unsafe-inline'", ['b', 'a', 'a']);
  assert.equal(out, "default-src 'self'; script-src 'self' 'sha256-a' 'sha256-b'; style-src 'self' 'unsafe-inline'");
});

test("refuses a policy whose script-src still allows 'unsafe-inline', or has no script-src", () => {
  assert.throws(() => withHashes("script-src 'self' 'unsafe-inline'", ['a']), /unsafe-inline/);
  assert.throws(() => withHashes("default-src 'self'", ['a']), /no script-src/);
});

test('decodes HTML entities from the meta attribute', () => {
  assert.equal(withHashes('script-src &#x27;self&#x27;', ['h']), "script-src 'self' 'sha256-h'");
});
