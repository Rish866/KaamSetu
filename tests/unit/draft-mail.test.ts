// One-tap "Open in email app" and "Copy draft" for approved drafts. Nothing is sent by KaamSetu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyText, draftAsText, mailtoFor } from '../../src/lib/draftMail.ts';

const d = { to: 'careers@harbour-foods.example', subject: 'Recruitment support for Warehouse Supervisor in Taloja, Navi Mumbai',
  text: 'Hi Harbour Foods team,\n\nI saw your opening & would like to help.\n\nIf you prefer no further messages, please let me know.' };

test('mailto carries exactly To, Subject and Body, encoded', () => {
  const u = mailtoFor(d)!;
  assert.ok(u.startsWith('mailto:careers@harbour-foods.example?subject='));
  const q = new URLSearchParams(u.split('?')[1]);
  assert.equal(q.get('subject'), d.subject);
  assert.equal(q.get('body'), d.text.replace(/\n/g, '\r\n'), 'line breaks survive as CRLF');
  assert.ok(!u.includes(' '), 'no raw spaces');
  assert.match(q.get('body')!, /If you prefer no further messages/, 'the opt-out line is kept');
});

test('anything other than one plain address is refused (no extra recipients or headers)', () => {
  for (const to of ['', 'a@b.example,c@d.example', 'a@b.example?cc=x@y.example', 'a@b.example;c@d.example', 'not an email', 'a@b.example&bcc=x@y.z'])
    assert.equal(mailtoFor({ ...d, to }), null, to);
});

test('copy text has the three fields; copying reports when the clipboard is unavailable', async () => {
  assert.equal(draftAsText(d).split('\n')[0], 'To: careers@harbour-foods.example');
  assert.equal(await copyText('x'), false);
  let got = '';
  Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async (t: string) => { got = t; } } }, configurable: true });
  assert.equal(await copyText('hello'), true); assert.equal(got, 'hello');
});
