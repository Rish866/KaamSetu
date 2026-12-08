import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { renderVideo } from './video.mjs';
import { operationsAuth } from './auth.mjs';

const source = fileURLToPath(new URL('.', import.meta.url));
const auth = operationsAuth();
const folder = resolve(process.env.KAAMSETU_OPS_DATA || join(source, '.runtime'));
mkdirSync(folder, { recursive: true });
const db = new DatabaseSync(join(folder, 'operations.sqlite'), { timeout: 5000 });
db.exec(
  'PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS controls (id INTEGER PRIMARY KEY CHECK(id=1), paused INTEGER NOT NULL); INSERT OR IGNORE INTO controls VALUES (1,0);' +
  'CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, kind TEXT NOT NULL, payload TEXT NOT NULL, state TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, ready INTEGER NOT NULL, lease INTEGER NOT NULL DEFAULT 0, result TEXT, error TEXT, created INTEGER NOT NULL);' +
  'CREATE TABLE IF NOT EXISTS crm (email TEXT PRIMARY KEY, company TEXT NOT NULL, role TEXT NOT NULL, location TEXT NOT NULL, source TEXT NOT NULL, observed TEXT NOT NULL, status TEXT NOT NULL DEFAULT \'new\', next_followup TEXT);' +
  'CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY, kind TEXT NOT NULL, day TEXT NOT NULL, name TEXT NOT NULL, units REAL NOT NULL, rupees REAL NOT NULL);' +
  'CREATE TABLE IF NOT EXISTS publications (task TEXT, channel TEXT, state TEXT, remote TEXT, PRIMARY KEY(task,channel));' +
  'CREATE TABLE IF NOT EXISTS events (at INTEGER NOT NULL, action TEXT NOT NULL, subject TEXT NOT NULL);'
);
const agents = JSON.parse(readFileSync(join(source, 'agents.json')));
const get = (sql, ...params) => db.prepare(sql).get(...params);
const all = (sql, ...params) => db.prepare(sql).all(...params);
const run = (sql, ...params) => db.prepare(sql).run(...params);
const day = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date());
const event = (action, subject) => run('INSERT INTO events VALUES (?,?,?)', Date.now(), action, subject);

function field(value, max = 200, optional = false) {
  const clean = typeof value === 'string' ? value.trim() : '';
  if ((!clean && !optional) || clean.length > max || /[\u0000-\u0008\u000b-\u001f]/.test(clean)) {
    throw new Error('A required field is missing, invalid or too long.');
  }
  return clean;
}

function calendarDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || new Date(value + 'T00:00:00Z').toJSON()?.slice(0,10) !== value) {
    throw new Error('Enter a valid date.');
  }
  return value;
}

function enqueue(kind, payload, id = randomUUID()) {
  const now = Date.now();
  run('INSERT OR IGNORE INTO tasks (id,kind,payload,state,ready,created) VALUES (?,?,?,\'queued\',?,?)',
    id, kind, JSON.stringify(payload), now, now);
  return id;
}

function summary() {
  return {
    tasks: all('SELECT state, count(*) AS count FROM tasks GROUP BY state'),
    employerLeads: all('SELECT status, count(*) AS count FROM crm GROUP BY status'),
    dueFollowups: get("SELECT count(*) AS count FROM crm WHERE status != 'opted-out' AND next_followup <= ?", day()).count,
    metrics: all('SELECT kind, name, sum(units) AS units, round(sum(rupees),2) AS rupees FROM records GROUP BY kind,name ORDER BY kind,name'),
    topics: all("SELECT role,location,source,observed FROM crm WHERE status!='opted-out' AND observed BETWEEN date(?,'-7 days') AND ? ORDER BY observed DESC LIMIT 8",day(),day()),
  };
}

async function handle(task) {
  const input = JSON.parse(task.payload);
  if (task.kind === 'video') return renderVideo(input, join(folder, task.id));
  if (task.kind === 'report') return { date: input.date, timezone: 'Asia/Kolkata', ...summary() };
  if (task.kind === 'outreach') {
    const lead = get("SELECT * FROM crm WHERE email=? AND status != 'opted-out'", input.email);
    if (!lead) throw new Error('Lead is missing or opted out.');
    if (input.follow && (lead.status !== 'contacted' || lead.next_followup !== input.follow)) {
      return { stale: true };
    }
    return {
      to: lead.email, source: lead.source,
      subject: (input.follow ? 'Following up on your ' : 'Free KaamSetu listing for ') + lead.role + ' opening in ' + lead.location,
      text: 'Hi ' + lead.company + ' team,\n\n' + (input.follow
        ? 'I’m following up about your ' + lead.role + ' opening in ' + lead.location + '. If it’s still active, we can prepare a free KaamSetu listing and share a preview for your approval.'
        : 'I saw your opening for ' + lead.role + ' in ' + lead.location + '. I’m Rishabh from KaamSetu. Employer accounts and job posts are free during our pilot. If the role is still open, may we prepare a listing from your existing job description for your approval?') +
        '\n\nIf you prefer no further messages, reply and let me know.\n\nRishabh Katiyar\nKaamSetu | Aarvya Global Ventures LLP'
    };
  }
  const agent = agents[input.agent];
  return { agent: agent[0], instruction: agent[1], brief: input.brief, due: input.due, execution: 'Ready to run in Codex',
    skill: '.agents/skills/kaamsetu-' + input.agent + '/SKILL.md' };
}

let busy = false;
async function tick() {
  if (busy || get('SELECT paused FROM controls WHERE id=1').paused) return;
  busy = true;
  try {
    enqueue('report', { date: day() }, 'report-' + day());
    for (const lead of all("SELECT email,next_followup FROM crm WHERE status='contacted' AND next_followup <= ?",day())) {
      const key = createHash('sha256').update(lead.email + '\n' + lead.next_followup).digest('hex');
      enqueue('outreach', {email:lead.email,follow:lead.next_followup},'follow-up-' + key);
    }
    const now = Date.now();
    run("UPDATE tasks SET state='failed', error='Worker lease expired after final attempt' WHERE state='running' AND lease < ? AND attempts >= 3", now);
    const task = get("UPDATE tasks SET state='running', lease=?, attempts=attempts+1 WHERE id=(SELECT id FROM tasks WHERE attempts < 3 AND ((state='queued' AND ready <= ?) OR (state='running' AND lease < ?)) ORDER BY ready,created LIMIT 1) RETURNING *", now + 900000, now, now);
    if (!task) return;
    event('started', task.id);
    try {
      const result = await handle(task);
      const state = result.stale ? 'withheld' : ['outreach','video'].includes(task.kind) ? 'review' : task.kind === 'agent' ? 'ready' : 'completed';
      run('UPDATE tasks SET state=?, result=?, error=NULL WHERE id=? AND lease=?', state, JSON.stringify(result), task.id, task.lease);
      event(state, task.id);
    } catch (error) {
      const terminal = task.attempts >= 3;
      run('UPDATE tasks SET state=?, ready=?, error=? WHERE id=? AND lease=?',
        terminal ? 'failed' : 'queued', Date.now() + task.attempts * 5000, error.message.slice(0, 400), task.id, task.lease);
      event(terminal ? 'failed' : 'retry scheduled', task.id);
    }
  } finally {
    busy = false;
  }
}

const pump = () => tick().catch(() => console.error('Operations worker could not update local state.'));
const timer = setInterval(pump, 1000);
timer.unref();
pump();

function mutate(body) {
  switch (body.action) {
    case 'agent': {
      if (!Object.hasOwn(agents, body.agent)) throw new Error('Unknown agent.');
      return enqueue('agent', { agent: body.agent, brief: field(body.brief, 1500), due: calendarDate(body.due) });
    }
    case 'video': {
      if (!['en','hi','hinglish'].includes(body.language)) throw new Error('Select a supported language.');
      const lines = field(body.script, 1200).split('\n').map(line => line.trim()).filter(Boolean);
      if (lines.length < 2 || lines.length > 8 || lines.some(line => line.length > 90)) {
        throw new Error('Use two to eight lines of at most 90 characters each.');
      }
      return enqueue('video', { title: field(body.title, 70), language: body.language, lines, due: calendarDate(body.due) });
    }
    case 'lead': {
      const email = field(body.email).toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a business email.');
      const url = new URL(field(body.source, 600));
      if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Enter a public HTTPS source.');
      run('INSERT INTO crm (email,company,role,location,source,observed) VALUES (?,?,?,?,?,?) ON CONFLICT(email) DO UPDATE SET company=excluded.company, role=excluded.role, location=excluded.location, source=excluded.source, observed=excluded.observed',
        email,field(body.company),field(body.role),field(body.location),url.href,calendarDate(body.observed));
      event('lead saved', 'CRM');
      return true;
    }
    case 'lead-status': {
      const allowed = ['new','contacted','replied','onboarded','opted-out'];
      if (!allowed.includes(body.status)) throw new Error('Invalid lead status.');
      const email = field(body.email).toLowerCase();
      const follow = body.status !== 'opted-out' && body.follow ? calendarDate(body.follow) : null;
      run("UPDATE crm SET status=?,next_followup=? WHERE email=? AND status!='opted-out'", body.status, follow, email);
      run("UPDATE tasks SET state='withheld' WHERE kind='outreach' AND state IN ('queued','review','approved') AND json_extract(payload,'$.email')=? AND json_extract(payload,'$.follow') IS NOT NULL AND (? != 'contacted' OR json_extract(payload,'$.follow') IS NOT ?)",email,body.status,follow);
      if (body.status === 'opted-out') {
        run("UPDATE tasks SET state='withheld' WHERE kind='outreach' AND state IN ('queued','review','approved') AND json_extract(payload,'$.email')=?", email);
      }
      event('lead status updated', 'CRM');
      return true;
    }
    case 'outreach': {
      const email = field(body.email).toLowerCase();
      if (!get("SELECT 1 FROM crm WHERE email=? AND status!='opted-out'",email)) throw new Error('Lead is missing or opted out.');
      return enqueue('outreach', { email });
    }
    case 'pause': {
      if (!['pause','resume'].includes(body.mode)) throw new Error('Select pause or resume.');
      run('UPDATE controls SET paused=? WHERE id=1', Number(body.mode === 'pause'));
      event(body.mode, 'queue');
      return true;
    }
    case 'review': {
      if (!['approved','withheld'].includes(body.state)) throw new Error('Choose an approval outcome.');
      if (get('SELECT paused FROM controls WHERE id=1').paused) throw new Error('Resume operations before reviewing.');
      const id = field(body.id);
      const changed = run("UPDATE tasks SET state=? WHERE id=? AND state='review'", body.state, id).changes;
      if (!changed) throw new Error('This item is no longer pending review.');
      event(body.state, id);
      return true;
    }
    case 'retry': {
      const id = field(body.id);
      run("UPDATE tasks SET state='queued', attempts=0, ready=?, lease=0, error=NULL WHERE id=? AND state='failed'",Date.now(),id);
      event('manual retry',id);
      return true;
    }
    case 'complete-agent': {
      const id = field(body.id);
      const note = field(body.note,1500);
      if (!run("UPDATE tasks SET state='completed', result=json_set(result,'$.completion',?) WHERE id=? AND kind='agent' AND state='ready'",note,id).changes) {
        throw new Error('This agent task is not awaiting completion.');
      }
      event('agent completion recorded',id);
      return true;
    }
    case 'metric': {
      const units = Number(body.units), rupees = Number(body.rupees || 0);
      if (!['marketing','API','expense'].includes(body.kind) || !Number.isFinite(units) || units < 0 || !Number.isFinite(rupees) || rupees < 0) {
        throw new Error('Enter a category and nonnegative amounts.');
      }
      run('INSERT INTO records VALUES (?,?,?,?,?,?)',randomUUID(),body.kind,calendarDate(body.day),field(body.name),units,rupees);
      return true;
    }
    default: throw new Error('Unknown action.');
  }
}

const port = Number(process.env.KAAMSETU_OPS_PORT || 8790);
const host = '127.0.0.1:' + port;
const origin = auth?.site.origin || 'http://' + host;
const assets = { '/': ['index.html','text/html'], '/ui.mjs': ['ui.mjs','text/javascript'], '/style.css': ['style.css','text/css'] };
const files = { 'video.mp4':'video/mp4', 'thumbnail.jpg':'image/jpeg', 'subtitles.srt':'text/plain', 'caption.txt':'text/plain' };

function send(response, status, body, type = 'application/json') {
  response.writeHead(status, {'Content-Type':type, 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"default-src 'self'; frame-ancestors " + (auth ? "'self'" : "'none'") + "; base-uri 'none'; form-action 'self'"});
  response.end(body);
}

createServer(async (request, response) => {
  try {
    if (request.headers.host !== (auth?.site.host || host) || (request.headers.origin && request.headers.origin !== origin)) {
      return send(response,403,'Forbidden','text/plain');
    }
    const path = new URL(request.url,'http://' + host).pathname;
    if (auth && (path.startsWith('/api/') || path.startsWith('/media/'))) {
      const status = await auth.verify(request.headers.authorization);
      if (status !== 200) {
        return send(response,status,JSON.stringify({ error: status === 503
          ? 'Admin access could not be verified. Try again.' : 'An active KaamSetu admin session is required.' }));
      }
    }
    if (request.method === 'GET') {
      if (Object.hasOwn(assets,path)) {
        const [file,type] = assets[path];
        return send(response,200,readFileSync(join(source,file)),type);
      }
      if (path === '/api/state') {
        return send(response,200,JSON.stringify({
          paused: Boolean(get('SELECT paused FROM controls WHERE id=1').paused), today:day(), agents, busy,
          summary:summary(), leads:all('SELECT * FROM crm ORDER BY observed DESC,company LIMIT 500'),
          tasks:all('SELECT * FROM tasks ORDER BY created DESC LIMIT 100'),
          events:all('SELECT * FROM events ORDER BY rowid DESC LIMIT 15'),
          publications:all('SELECT task,channel,state FROM publications ORDER BY rowid DESC LIMIT 30'),
        }));
      }
      const match = path.match(/^\/media\/([a-f\d-]{36})\/([a-z.]+)$/);
      if (match && Object.hasOwn(files,match[2])) {
        const file = join(folder,match[1],match[2]);
        if (existsSync(file)) return send(response,200,readFileSync(file),files[match[2]]);
      }
    }
    if (request.method === 'POST' && path === '/api/action' && request.headers.origin === origin &&
        request.headers['content-type'] === 'application/json') {
      let raw = '';
      for await (const chunk of request) {
        raw += chunk;
        if (raw.length > 12000) return send(response,413,JSON.stringify({error:'Input too large.'}));
      }
      try {
        return send(response,200,JSON.stringify({ result:mutate(JSON.parse(raw)) }));
      } catch(error) {
        return send(response,400,JSON.stringify({error:error.message}));
      }
    }
    send(response,404,'Not found','text/plain');
  } catch {
    send(response,500,JSON.stringify({error:'Local operations error.'}));
  }
}).listen(port,'127.0.0.1',() => console.log('KaamSetu Operations: http://' + host));
