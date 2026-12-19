import { copyText, draftAsText, mailtoFor } from '../../lib/draftMail';
import { useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { AppShell } from '../../components/AppShell';
import { EmployerComms } from '../../components/EmployerComms';
import { EmployerListings } from '../../components/EmployerListings';
import { JobContent } from '../../components/JobContent';
import { InvitationsCrm } from '../../components/InvitationsCrm';
import { NeedsAction } from '../../components/NeedsAction';
import { ClosingBilling } from '../../components/ClosingBilling';
import { EmployerSourcing } from '../../components/EmployerSourcing';
import { FunnelMetrics } from '../../components/FunnelMetrics';
import { Placements } from '../../components/Placements';
import { Banner, Chips, Field, Row, SectionHead, StateView, unwrap, useLoad } from '../../components/kit';
import { Card, Metric, Pill, PrimaryButton } from '../../components/ui';
import { friendlyError, labelize, timeAgo } from '../../lib/format';
import { supabase } from '../../lib/supabase';
import { colors } from '../../theme';

// Admin → Business Operations. All data and rules live in Supabase (migration 202612090001): this screen only calls
// ops_state() and ops_action(), both refused for anyone who is not a platform admin. The background worker prepares
// reports, follow-up drafts, agent packets and videos every 15 minutes; nothing is sent or published from here.
type Lead = { email: string; company: string; role: string; location: string; source: string; observed: string; status: string; next_followup: string | null };
type Task = { id: string; kind: string; state: string; attempts: number; error: string | null; created_at: string;
  payload: Record<string, unknown>; result: Record<string, unknown> | null };
type State = { paused: boolean; today: string; agents: { key: string; name: string; instruction: string }[];
  summary: { tasks: { state: string; count: number }[]; employerLeads: { status: string; count: number }[]; dueFollowups: number;
    metrics: { kind: string; name: string; units: number; rupees: number }[] };
  leads: Lead[]; tasks: Task[]; events: { at: string; action: string; subject: string }[] };

const statuses = ['new', 'contacted', 'replied', 'onboarded', 'bounced', 'opted-out'];
const languages = [{ id: 'en', label: 'English' }, { id: 'hi', label: 'Hindi' }, { id: 'hinglish', label: 'Hinglish' }];
const metricKinds = [{ id: 'marketing', label: 'Marketing' }, { id: 'API', label: 'API usage' }, { id: 'expense', label: 'Expense' }];
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));

export default function OperationsScreen() {
  const ops = useLoad(async () => unwrap(await supabase.rpc('ops_state')) as unknown as State, []);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const { section: linked, focus: focusParam } = useLocalSearchParams<{ section?: string; focus?: string }>();
  const focus = typeof focusParam === 'string' ? focusParam : undefined;
  const [section, setSection] = useState(typeof linked === 'string' && linked ? linked : 'needs');
  const [seenLink, setSeenLink] = useState(linked);
  if (linked !== seenLink) { setSeenLink(linked); if (typeof linked === 'string' && linked) setSection(linked); }
  const s = ops.data;

  async function act(body: Record<string, unknown>, ok: string) {
    const { error } = await supabase.rpc('ops_action', { p: body });
    if (error) { setMsg({ tone: 'error', text: friendlyError(error) }); return false; }
    setMsg({ tone: 'success', text: ok }); await ops.reload(); return true;
  }
  const count = (st: string) => s?.summary.tasks.find((t) => t.state === st)?.count ?? 0;

  return <AppShell role="Admin" title="Business Operations" subtitle="Employer leads, drafts, content and approvals">
    {msg && <Banner tone={msg.tone}>{msg.text}</Banner>}
    <StateView loading={ops.loading} error={ops.error} onRetry={ops.reload}>
      {s && <>
        <Card style={{ gap: 10 }}>
          <Row><Pill tone={s.paused ? 'coral' : 'teal'}>{s.paused ? 'Paused' : 'Running'}</Pill><Text style={styles.muted}>Today (IST): {s.today}</Text>
            <PrimaryButton label={s.paused ? 'Resume operations' : 'Emergency pause'} variant={s.paused ? 'primary' : 'secondary'} icon={s.paused ? 'play' : 'pause'}
              onPress={() => act({ action: 'pause', mode: s.paused ? 'resume' : 'pause' }, s.paused ? 'Operations resumed.' : 'Operations paused. Nothing new is prepared until you resume.')} />
            <PrimaryButton label={ops.refreshing ? 'Refreshing…' : 'Refresh'} variant="ghost" icon="refresh" onPress={ops.reload} /></Row>
          <Text style={styles.muted}>The worker prepares the daily report, follow-up drafts, agent packets and videos every 15 minutes. Nothing is sent automatically. Send an approved draft yourself from Zoho Mail, then press Mark as sent; replies are tracked in Email & CRM.</Text>
        </Card>
        <View style={styles.metrics}>
          <Metric label="Waiting for your review" value={`${count('review')}`} icon="checkmark-done-outline" />
          <Metric label="Agent packets ready" value={`${count('ready')}`} icon="construct-outline" />
          <Metric label="Follow-ups due" value={`${s.summary.dueFollowups}`} icon="calendar-outline" />
          <Metric label="Employer leads" value={`${s.leads.length}`} icon="business-outline" />
          <Metric label="Failed" value={`${count('failed')}`} icon="alert-circle-outline" />
        </View>
        <Chips options={[['needs', 'Needs action'], ['funnel', 'Funnel'], ['review', 'Review'], ['sourcing', 'Sourcing'], ['leads', 'Leads'], ['email', 'Email & CRM'], ['listings', 'Listings'], ['content', 'Content'], ['invitations', 'Invitations'], ['billing', 'Closing & billing'], ['closing', 'Candidates & closing'], ['new', 'New work'], ['records', 'Costs & activity']].map(([id, label]) => ({ id, label }))} selected={[section]} onToggle={setSection} />
        {section === 'needs' && <NeedsAction onOpen={setSection} />}
        {section === 'funnel' && <FunnelMetrics />}
        {section === 'review' && <Review tasks={s.tasks} paused={s.paused} act={act} focus={focus} onError={(text) => setMsg({ tone: 'error', text })} />}
        {section === 'leads' && <Leads leads={s.leads} today={s.today} act={act} />}
        {section === 'sourcing' && <EmployerSourcing today={s.today} paused={s.paused} onDraftPrepared={ops.reload} />}
        {section === 'email' && <EmployerComms leads={s.leads} onChanged={ops.reload} />}
        {section === 'listings' && <EmployerListings focus={focus} />}
        {section === 'content' && <JobContent />}
        {section === 'invitations' && <InvitationsCrm />}
        {section === 'billing' && <ClosingBilling focus={focus} />}
        {section === 'closing' && <Placements leads={s.leads} />}
        {section === 'new' && <NewWork agents={s.agents} today={s.today} act={act} />}
        {section === 'records' && <Records state={s} act={act} />}
      </>}
    </StateView>
  </AppShell>;
}

type Act = (body: Record<string, unknown>, ok: string) => Promise<boolean>;

function Review({ tasks, paused, act, onError, focus }: { tasks: Task[]; paused: boolean; act: Act; onError: (t: string) => void; focus?: string }) {
  const first = (list: Task[]) => (focus ? [...list.filter((t) => t.id === focus), ...list.filter((t) => t.id !== focus)] : list);
  const review = first(tasks.filter((t) => t.state === 'review')); const ready = tasks.filter((t) => t.state === 'ready'); const failed = tasks.filter((t) => t.state === 'failed');
  const approved = first(tasks.filter((t) => t.state === 'approved' && t.kind === 'outreach')).slice(0, 10);
  const [notes, setNotes] = useState<Record<string, string>>({});
  async function open(path: string) {
    const { data, error } = await supabase.storage.from('ops-media').createSignedUrl(path, 300);
    if (error || !data) return onError(friendlyError(error ?? { message: 'Could not open the file.' }));
    await Linking.openURL(data.signedUrl);
  }
  return <>
    <SectionHead title="Waiting for your review" sub={paused ? 'Resume operations to approve or withhold.' : 'Approve to keep a draft or video, withhold to drop it.'} />
    {review.length === 0 && <Card><Text style={styles.muted}>Nothing to review.</Text></Card>}
    {review.map((t) => <Card key={t.id} style={[{ gap: 8 }, t.id === focus && styles.focused]}>
      <Row><Pill>{labelize(t.kind)}</Pill><Text style={styles.muted}>{timeAgo(t.created_at)}</Text></Row>
      {t.kind === 'outreach' && <Draft r={t.result} />}
      {t.kind === 'video' && <>
        <Text style={styles.title}>{str(t.result?.title)}</Text>
        <Text style={styles.muted}>{labelize(str(t.result?.language))} · {str(t.result?.resolution)} · {Number(t.result?.duration ?? 0).toFixed(1)} s · due {str(t.payload.due)}</Text>
        <Text style={styles.muted}>{str(t.result?.review)}</Text>
        <Row>{((t.result?.files as string[] | undefined) ?? []).map((f) => <PrimaryButton key={f} label={`Open ${f.split('/').pop()}`} variant="secondary" onPress={() => open(f)} />)}</Row>
      </>}
      <Row><PrimaryButton label="Approve" icon="checkmark" disabled={paused} onPress={() => act({ action: 'review', id: t.id, state: 'approved' }, 'Approved.')} />
        <PrimaryButton label="Withhold" variant="secondary" disabled={paused} onPress={() => act({ action: 'review', id: t.id, state: 'withheld' }, 'Withheld.')} /></Row>
    </Card>)}
    {approved.length > 0 && <><SectionHead title="Approved drafts" sub="Open in email app fills To, Subject and Body in your mail app (set Zoho Mail as the default). Check it, press Send there, then press Mark as sent here. That starts reply tracking and schedules the follow-up." />
      {approved.map((t) => <Card key={t.id} style={[{ gap: 8 }, t.id === focus && styles.focused]}><Draft r={t.result} />
        <SendTools t={t} paused={paused} act={act} onError={onError} /></Card>)}</>}
    <SectionHead title="Agent packets" sub="Run the packet in Codex with the named skill, then record what was done." />
    {ready.length === 0 && <Card><Text style={styles.muted}>No packets waiting.</Text></Card>}
    {ready.map((t) => <Card key={t.id} style={{ gap: 8 }}>
      <Text style={styles.title}>{str(t.result?.agent)} · due {str(t.result?.due)}</Text>
      <Text style={styles.body}>{str(t.result?.brief)}</Text>
      <Text style={styles.muted}>{str(t.result?.instruction)} Skill: {str(t.result?.skill)}</Text>
      <Field label="What was done" value={notes[t.id] ?? ''} onChangeText={(v) => setNotes({ ...notes, [t.id]: v })} multiline maxLength={1500} />
      <PrimaryButton label="Mark done" icon="checkmark-done" disabled={!(notes[t.id] ?? '').trim()} onPress={() => act({ action: 'complete-agent', id: t.id, note: notes[t.id] }, 'Recorded.')} />
    </Card>)}
    {failed.length > 0 && <><SectionHead title="Failed" sub="Stopped after three attempts." />
      {failed.map((t) => <Card key={t.id} style={styles.rowCard}><View style={{ flex: 1 }}><Text style={styles.title}>{labelize(t.kind)}</Text><Text style={styles.muted}>{t.error}</Text></View>
        <PrimaryButton label="Retry" variant="secondary" icon="refresh" onPress={() => act({ action: 'retry', id: t.id }, 'Queued again.')} /></Card>)}</>}
  </>;
}

// One tap to the founder's own mail app with the approved draft filled in; KaamSetu sends nothing.
function SendTools({ t, paused, act, onError }: { t: Task; paused: boolean; act: Act; onError: (m: string) => void }) {
  const d = { to: str(t.result?.to), subject: str(t.result?.subject), text: str(t.result?.text) };
  const link = mailtoFor(d);
  const [opened, setOpened] = useState(false); const [copied, setCopied] = useState(false);
  return <View style={{ gap: 6 }}>
    <Row>
      <PrimaryButton label="Open in email app" icon="mail-open-outline" disabled={paused || !link}
        onPress={async () => { try { await Linking.openURL(link!); setOpened(true); } catch { onError('No email app opened. Use Copy draft instead.'); } }} />
      <PrimaryButton label={copied ? 'Copied' : 'Copy draft'} variant="secondary" icon="copy-outline" disabled={paused}
        onPress={async () => { if (await copyText(draftAsText(d))) setCopied(true); else onError('Copying is not available here; select the draft text instead.'); }} />
      <PrimaryButton label="Mark as sent (I sent it myself)" variant={opened || copied ? 'primary' : 'secondary'} icon="checkmark-done" disabled={paused}
        onPress={() => act({ action: 'mark-sent', id: t.id }, 'Marked as sent. Follow-up is scheduled.')} />
    </Row>
    {(opened || copied) && <Text style={styles.muted}>After you press Send in Zoho Mail, press Mark as sent. Nothing has been sent by KaamSetu.</Text>}
  </View>;
}

function Draft({ r }: { r: Record<string, unknown> | null }) {
  if (!r) return null;
  return <View style={{ gap: 4 }}>
    <Text style={styles.muted}>To: {str(r.to)} · source: <Text style={styles.link} onPress={() => Linking.openURL(str(r.source))}>{str(r.source)}</Text></Text>
    <Text style={styles.title}>{str(r.subject)}</Text>
    <Text selectable style={styles.body}>{str(r.text)}</Text>
  </View>;
}

function Leads({ leads, today, act }: { leads: Lead[]; today: string; act: Act }) {
  const blank = { email: '', company: '', role: '', location: '', source: '', observed: today };
  const [f, setF] = useState(blank); const [follow, setFollow] = useState<Record<string, string>>({}); const [filter, setFilter] = useState('all');
  const shown = leads.filter((l) => filter === 'all' || l.status === filter);
  return <>
    <Card style={{ gap: 10 }}><SectionHead title="Add an employer lead" sub="Only organisation contacts the employer published (careers page, job post, company website), with that page as the source." />
      <Row><Field label="Company" value={f.company} onChangeText={(company) => setF({ ...f, company })} /><Field label="Business email" value={f.email} onChangeText={(email) => setF({ ...f, email })} autoCapitalize="none" keyboardType="email-address" /></Row>
      <Row><Field label="Role they are hiring" value={f.role} onChangeText={(role) => setF({ ...f, role })} /><Field label="Location" value={f.location} onChangeText={(location) => setF({ ...f, location })} placeholder="Airoli, Navi Mumbai" /></Row>
      <Row><Field label="Source page (https://)" value={f.source} onChangeText={(source) => setF({ ...f, source })} autoCapitalize="none" /><Field label="Seen on (YYYY-MM-DD)" value={f.observed} onChangeText={(observed) => setF({ ...f, observed })} /></Row>
      <PrimaryButton label="Save lead" icon="add" onPress={async () => { if (await act({ action: 'lead', ...f }, 'Lead saved.')) setF(blank); }} /></Card>
    <Chips options={[{ id: 'all', label: `All (${leads.length})` }, ...statuses.map((st) => ({ id: st, label: `${labelize(st)} (${leads.filter((l) => l.status === st).length})` }))]} selected={[filter]} onToggle={setFilter} />
    {shown.length === 0 && <Card><Text style={styles.muted}>No leads here yet.</Text></Card>}
    {shown.map((l) => <Card key={l.email} style={{ gap: 8 }}>
      <Row><Text style={styles.title}>{l.company}</Text><Pill tone={l.status === 'opted-out' || l.status === 'bounced' ? 'coral' : l.status === 'onboarded' ? 'teal' : 'neutral'}>{labelize(l.status)}</Pill></Row>
      <Text style={styles.muted}>{l.role} · {l.location} · {l.email} · seen {l.observed}{l.next_followup ? ` · follow up ${l.next_followup}` : ''}</Text>
      <Text style={styles.link} onPress={() => Linking.openURL(l.source)}>{l.source}</Text>
      {l.status !== 'opted-out' && <>
        <Row>{statuses.filter((st) => st !== l.status).map((st) => <PrimaryButton key={st} label={labelize(st)} variant={st === 'opted-out' ? 'ghost' : 'secondary'}
          onPress={() => act({ action: 'lead-status', email: l.email, status: st, follow: st === 'contacted' && isDate(follow[l.email] ?? '') ? follow[l.email] : null }, `${l.company}: ${labelize(st)}.`)} />)}</Row>
        <Row><Field label="Follow-up date when contacted (optional)" value={follow[l.email] ?? ''} onChangeText={(v) => setFollow({ ...follow, [l.email]: v })} placeholder="YYYY-MM-DD" />
          <PrimaryButton label="Prepare introduction draft" icon="mail-outline" onPress={() => act({ action: 'outreach', email: l.email }, 'Draft requested. It appears under Review after the next worker run (up to 15 minutes).')} /></Row>
      </>}
    </Card>)}
  </>;
}

function NewWork({ agents, today, act }: { agents: State['agents']; today: string; act: Act }) {
  const [agent, setAgent] = useState(agents[0]?.key ?? ''); const [brief, setBrief] = useState(''); const [due, setDue] = useState(today);
  const [v, setV] = useState({ title: '', language: 'hinglish', script: '', due: today });
  const a = agents.find((x) => x.key === agent);
  return <>
    <Card style={{ gap: 10 }}><SectionHead title="Agent work packet" sub="A brief for Codex with the matching skill. You run it and record the result." />
      <Chips options={agents.map((x) => ({ id: x.key, label: x.name }))} selected={[agent]} onToggle={setAgent} />
      {a && <Text style={styles.muted}>{a.instruction}</Text>}
      <Field label="Brief" value={brief} onChangeText={setBrief} multiline maxLength={1500} placeholder="For example: find 10 Navi Mumbai warehouses hiring this week" />
      <Field label="Due (YYYY-MM-DD)" value={due} onChangeText={setDue} />
      <PrimaryButton label="Queue packet" icon="add" onPress={async () => { if (await act({ action: 'agent', agent, brief, due }, 'Queued. Ready under Review after the next worker run.')) setBrief(''); }} /></Card>
    <Card style={{ gap: 10 }}><SectionHead title="Short video" sub="Original KaamSetu title cards with an offline voice, 1080 × 1920. Rendered by the worker, then waits for your review." />
      <Field label="Title" value={v.title} onChangeText={(title) => setV({ ...v, title })} maxLength={70} />
      <Chips label="Language" options={languages} selected={[v.language]} onToggle={(language) => setV({ ...v, language })} />
      <Field label="Script: 2 to 8 lines, each at most 90 characters" value={v.script} onChangeText={(script) => setV({ ...v, script })} multiline maxLength={1200} />
      <Field label="Due (YYYY-MM-DD)" value={v.due} onChangeText={(d) => setV({ ...v, due: d })} />
      <PrimaryButton label="Queue video" icon="videocam-outline" onPress={async () => { if (await act({ action: 'video', ...v }, 'Video queued. Rendering starts on the next worker run.')) setV({ ...v, title: '', script: '' }); }} /></Card>
  </>;
}

function Records({ state, act }: { state: State; act: Act }) {
  const [m, setM] = useState({ kind: 'expense', name: '', units: '', rupees: '', day: state.today });
  return <>
    <Card style={{ gap: 10 }}><SectionHead title="Record cost or usage" sub="Entered by hand; reports label these as manual." />
      <Chips options={metricKinds} selected={[m.kind]} onToggle={(kind) => setM({ ...m, kind })} />
      <Row><Field label="Name" value={m.name} onChangeText={(name) => setM({ ...m, name })} placeholder="Resend emails" /><Field label="Units" value={m.units} onChangeText={(units) => setM({ ...m, units })} keyboardType="decimal-pad" />
        <Field label="Rupees" value={m.rupees} onChangeText={(rupees) => setM({ ...m, rupees })} keyboardType="decimal-pad" /><Field label="Day (YYYY-MM-DD)" value={m.day} onChangeText={(day) => setM({ ...m, day })} /></Row>
      <PrimaryButton label="Save record" icon="save-outline" onPress={async () => { if (await act({ action: 'metric', kind: m.kind, name: m.name, day: m.day, units: Number(m.units || NaN), rupees: m.rupees ? Number(m.rupees) : 0 }, 'Recorded.')) setM({ ...m, name: '', units: '', rupees: '' }); }} /></Card>
    <Card style={{ gap: 6 }}><SectionHead title="Totals" />
      {state.summary.metrics.length === 0 ? <Text style={styles.muted}>No records yet.</Text>
        : state.summary.metrics.map((x) => <Text key={x.kind + x.name} style={styles.body}>{x.kind} · {x.name}: {x.units} units · ₹{x.rupees}</Text>)}</Card>
    <Card style={{ gap: 6 }}><SectionHead title="Recent activity" />
      {state.events.map((e, i) => <Text key={i} style={styles.muted}>{timeAgo(e.at)} · {e.action} · {e.subject.length > 40 ? `${e.subject.slice(0, 40)}…` : e.subject}</Text>)}</Card>
  </>;
}

const styles = StyleSheet.create({ focused: { borderColor: colors.saffron, borderWidth: 2 },
  metrics: { flexDirection: 'row', gap: 12, flexWrap: 'wrap' }, title: { color: colors.ink, fontSize: 16, fontWeight: '900' },
  muted: { color: colors.inkSoft, fontSize: 14, lineHeight: 20 }, body: { color: colors.ink, fontSize: 15, lineHeight: 22 },
  link: { color: colors.teal, fontSize: 13, fontWeight: '700' }, rowCard: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
});
