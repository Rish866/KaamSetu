import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const target = process.argv[2] && resolve(process.argv[2]);
if (!target) throw new Error('Choose a new private folder for the snapshot.');
const source = resolve(process.env.KAAMSETU_OPS_DATA || fileURLToPath(new URL('./.runtime',import.meta.url)));
await mkdir(target,{recursive:false});
const live = new DatabaseSync(join(source,'operations.sqlite'),{readOnly:true});
const snapshot = join(target,'operations.sqlite');
try {
  await backup(live,snapshot);
} finally {
  live.close();
}
const db = new DatabaseSync(snapshot,{readOnly:true});
try {
  if (db.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw new Error('Snapshot integrity check failed.');
  if (db.prepare("SELECT 1 FROM tasks WHERE state='running'").get()) {
    throw new Error('A task was active. Pause the queue, allow it to finish and use a fresh snapshot directory.');
  }
  const videos = db.prepare("SELECT id,result FROM tasks WHERE kind='video' AND state IN ('review','approved')").all();
  for (const {id,result} of videos) {
    if (!/^[a-f\d-]{36}$/.test(id)) throw new Error('Unexpected video id.');
    const folder = join(target,id);
    await mkdir(folder);
    for (const filename of ['video.mp4','caption.txt','subtitles.srt','thumbnail.jpg']) {
      await copyFile(join(source,id,filename),join(folder,filename));
    }
    const fingerprint = createHash('sha256').update(await readFile(join(folder,'video.mp4')))
      .update(await readFile(join(folder,'caption.txt'))).digest('hex');
    if (JSON.parse(result).fingerprint !== fingerprint) throw new Error('Snapshot video does not match its approval record.');
  }
  console.log(JSON.stringify({
    employers: db.prepare('SELECT count(*) AS count FROM crm').get().count,
    outreachDrafts: db.prepare("SELECT count(*) AS count FROM tasks WHERE kind='outreach' AND state='review'").get().count,
    videoPackages: videos.length,
  }));
} finally {
  db.close();
}
