// Storage bucket limits (migration 202612010001). The Storage API enforces allowed_mime_types (declared Content-Type)
// and file_size_limit on upload; these tests prove the configuration the API reads, and that users cannot loosen it.
// The HTTP-level rejection is exercised against real Storage in e2e/live/storage.spec.ts.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { failure } from './harness.mjs';
import { world } from './fixtures.mjs';

let api, user;
const bucket = async (id) => (await api.q('select public, file_size_limit, allowed_mime_types from storage.buckets where id = $1', [id])).rows[0];
// Storage's acceptance rule for an upload, evaluated on the stored configuration.
const accepted = async (id, mime, size) => {
  const b = await bucket(id);
  return (b.allowed_mime_types === null || b.allowed_mime_types.includes(mime)) && (b.file_size_limit === null || size <= Number(b.file_size_limit));
};
const PDF = 'application/pdf', DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

before(async () => { ({ api } = await world()); user = await api.signUp('candidate', 'Bucket Tester'); });

test('resumes: private, PDF and DOCX only, at most 5 MB', async () => {
  assert.deepEqual(await bucket('resumes'), { public: false, file_size_limit: 5242880, allowed_mime_types: [PDF, DOCX] });
  assert.equal(await accepted('resumes', PDF, 5242880), true);
  assert.equal(await accepted('resumes', DOCX, 1000), true);
  assert.equal(await accepted('resumes', PDF, 5242881), false, 'oversize');
  for (const mime of ['application/x-msdownload', 'application/octet-stream', 'application/msword', 'text/html', 'image/svg+xml'])
    assert.equal(await accepted('resumes', mime, 1000), false, mime);
});

test('profile photos: private, PNG/JPEG/WEBP only, at most 2 MB', async () => {
  assert.deepEqual(await bucket('profile-photos'), { public: false, file_size_limit: 2097152, allowed_mime_types: ['image/png', 'image/jpeg', 'image/webp'] });
  assert.equal(await accepted('profile-photos', 'image/webp', 2097152), true);
  assert.equal(await accepted('profile-photos', 'image/png', 2097153), false, 'oversize');
  for (const mime of ['image/svg+xml', 'image/gif', 'text/html', PDF]) assert.equal(await accepted('profile-photos', mime, 1000), false, mime);
});

test('the migration repairs a bucket that already existed without limits', async () => {
  await api.q(`update storage.buckets set file_size_limit = null, allowed_mime_types = null, public = true where id in ('resumes', 'profile-photos')`);
  const { readFileSync } = await import('node:fs');
  await api.db.exec(readFileSync(new URL('../../supabase/migrations/202612010001_storage_bucket_limits.sql', import.meta.url), 'utf8'));
  assert.equal((await bucket('resumes')).file_size_limit, 5242880);
  assert.equal((await bucket('profile-photos')).public, false);
  assert.equal(await accepted('resumes', 'application/x-msdownload', 10), false);
});

test('signed-in and anonymous users cannot loosen or replace the limits', async () => {
  // Refused either by privileges (error) or by RLS (0 rows affected, real Supabase); either way nothing changes.
  const blocked = async (who, sql) => {
    let rows = 0; const err = await failure(api.as(who, async (s) => { rows = (await s(sql)).affectedRows ?? 0; }));
    assert.ok(err || rows === 0, `${sql} must be refused (rows: ${rows})`);
  };
  for (const who of [user, null]) {
    await blocked(who, `update storage.buckets set file_size_limit = null, allowed_mime_types = null, public = true where id = 'resumes'`);
    await blocked(who, `insert into storage.buckets (id, name, public) values ('open-' || md5(random()::text), 'x', true)`);
    await blocked(who, `delete from storage.buckets where id in ('resumes', 'profile-photos')`);
  }
  assert.deepEqual(await bucket('resumes'), { public: false, file_size_limit: 5242880, allowed_mime_types: [PDF, DOCX] });
  assert.equal((await bucket('profile-photos')).file_size_limit, 2097152);
  assert.equal((await api.q(`select count(*)::int n from storage.buckets where id like 'open-%'`)).rows[0].n, 0);
});
