import test from 'node:test';
import assert from 'node:assert/strict';
import { matchesSignature } from '../../src/lib/file-signature.ts';

const PDF = 'application/pdf';
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const b = (...x: (number | string)[]) => new Uint8Array(x.flatMap((v) => (typeof v === 'string' ? [...v].map((c) => c.charCodeAt(0)) : [v])));

test('real files of each allowed type pass', () => {
  assert.ok(matchesSignature(b('%PDF-1.7\n'), PDF));
  assert.ok(matchesSignature(b(0x50, 0x4b, 0x03, 0x04, 0x14, 0), DOCX));
  assert.ok(matchesSignature(b(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a, 0), 'image/png'));
  assert.ok(matchesSignature(b(0xff, 0xd8, 0xff, 0xe0), 'image/jpeg'));
  assert.ok(matchesSignature(b('RIFF', 0x24, 0, 0, 0, 'WEBPVP8 '), 'image/webp'));
  assert.ok(matchesSignature(b('%PDF-1.4').buffer, PDF), 'accepts an ArrayBuffer');
});

test('a Windows program renamed to .pdf or .docx is refused', () => {
  const exe = b('MZ', 0x90, 0, 3, 0, 0, 0, 4, 0, 0, 0, 0xff, 0xff);
  assert.equal(matchesSignature(exe, PDF), false);
  assert.equal(matchesSignature(exe, DOCX), false);
  assert.equal(matchesSignature(exe, 'image/png'), false);
});

test('mismatched, truncated, empty and unknown types are refused', () => {
  assert.equal(matchesSignature(b('%PDF-1.7'), 'image/png'), false);
  assert.equal(matchesSignature(b('%PD'), PDF), false);
  assert.equal(matchesSignature(new Uint8Array(), PDF), false);
  assert.equal(matchesSignature(b('RIFF', 0, 0, 0, 0, 'WAVE'), 'image/webp'), false, 'RIFF but not WEBP');
  assert.equal(matchesSignature(b(' %PDF-1.7'), PDF), false, 'same rule as the worker: header at byte 0');
  assert.equal(matchesSignature(b('%PDF-1.7'), 'application/x-msdownload'), false);
});
