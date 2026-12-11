import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { friendlyError, labelize, timeAgo } from '../lib/format';
import { supabase } from '../lib/supabase';
import { colors } from '../theme';
import { Banner, Chips, Field, Row, SectionHead, StateView, unwrap, useLoad } from './kit';
import { Card, Metric, Pill, PrimaryButton } from './ui';

// Admin → Business Operations → Candidates & closing (migration 202612110001). Suggestions come only from candidates who
// switched on employer discovery. Names and contacts stay hidden until the candidate allows sharing from Notifications.
type Lead = { email: string; company: string; status: string };
type Requirement = { id: string; email: string; company: string; title: string; city: string | null; skills: string[]; min_months: number | null;
  max_months: number | null; salary_max: number | null; notice_max: number | null; vacancies: number; status: string; counts: Record<string, number> };
type Candidate = { headline: string | null; city: string | null; experience_months: number | null; expected_salary: number | null; notice_days: number | null;
  relocation: string | null; skills: string[]; available: boolean; name?: string; email?: string; phone?: string };
type Placement = { id: string; requirement_id: string; stage: string; score: number; reasons: string[]; interview_at: string | null; ctc_annual: number | null;
  joining_date: string | null; note: string | null; updated_at: string; check_due: boolean; invoice: string | null; candidate: Candidate };
type Terms = { email: string; company: string; fee_percent: number; replacement_days: number; payment_days: number; agreed_on: string; note: string | null };
type Invoice = { id: string; number: string; company: string; role: string; candidate_name: string; joining_date: string; ctc_annual: number;
  fee_percent: number; amount_inr: number; due_on: string; status: string; created_at: string };
type State = { today: string; requirements: Requirement[]; placements: Placement[]; terms: Terms[]; invoices: Invoice[] };
type Act = (b: Record<string, unknown>, ok: string) => Promise<unknown>;

const inr = (n: number | null | undefined) => (n == null ? '—' : `₹${Math.round(n).toLocaleString('en-IN')}`);
const years = (m: number | null) => (m == null ? 'experience not given' : `${(m / 12).toFixed(1)} yrs`);
const active = ['suggested', 'asked', 'consented', 'shared', 'interview', 'offer', 'joined'];
const stageTone = (s: string) => (['consented', 'shared', 'interview', 'offer', 'joined', 'retained'].includes(s) ? 'teal'
  : ['declined', 'withdrawn', 'dropped', 'left'].includes(s) ? 'coral' : s === 'asked' ? 'saffron' : 'neutral') as 'teal' | 'coral' | 'saffron' | 'neutral';
const num = (v: string) => (v.trim() === '' ? null : Number(v));

export function Placements({ leads }: { leads: Lead[] }) {
  const st = useLoad(async () => unwrap(await supabase.rpc('ops_placement_state')) as unknown as State, []);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [view, setView] = useState('requirements');
  const s = st.data;

  async function act(body: Record<string, unknown>, ok: string) {
    const { data, error } = await supabase.rpc('ops_placement_action', { p: body });
    if (error) { setMsg({ tone: 'error', text: friendlyError(error) }); return undefined; }
    setMsg({ tone: 'success', text: ok }); await st.reload(); return data ?? true;
  }
  const count = (stage: string[]) => (s?.placements ?? []).filter((p) => stage.includes(p.stage)).length;

  return <>
    {msg && <Banner tone={msg.tone}>{msg.text}</Banner>}
    <StateView loading={st.loading} error={st.error} onRetry={st.reload}>
      {s && <>
        <View style={styles.metrics}>
          <Metric label="Open requirements" value={`${s.requirements.filter((r) => r.status === 'open').length}`} icon="briefcase-outline" />
          <Metric label="Waiting for candidate" value={`${count(['asked'])}`} icon="hourglass-outline" />
          <Metric label="Interviews & offers" value={`${count(['interview', 'offer'])}`} icon="people-outline" />
          <Metric label="Joined" value={`${count(['joined', 'retained'])}`} icon="ribbon-outline" />
          <Metric label="30-day checks due" value={`${s.placements.filter((p) => p.check_due).length}`} icon="calendar-outline" />
        </View>
        <Chips options={[{ id: 'requirements', label: 'Requirements & candidates' }, { id: 'billing', label: 'Fee terms & invoices' }]} selected={[view]} onToggle={setView} />
        {view === 'requirements' && <Requirements state={s} leads={leads} act={act} />}
        {view === 'billing' && <Billing state={s} leads={leads} act={act} />}
      </>}
    </StateView>
  </>;
}

function LeadPicker({ leads, value, onChange }: { leads: Lead[]; value: string; onChange: (v: string) => void }) {
  const usable = leads.filter((l) => !['opted-out', 'bounced'].includes(l.status));
  const hits = usable.filter((l) => !value || `${l.company} ${l.email}`.toLowerCase().includes(value.toLowerCase())).slice(0, 6);
  return <View style={{ gap: 6 }}>
    <Field label="Employer contact (from Leads)" value={value} onChangeText={onChange} autoCapitalize="none" placeholder="Search company or email" />
    {!usable.some((l) => l.email === value) && <Row>{hits.map((l) => <PrimaryButton key={l.email} label={`${l.company} · ${l.email}`} variant="ghost" onPress={() => onChange(l.email)} />)}</Row>}
  </View>;
}

function Requirements({ state, leads, act }: { state: State; leads: Lead[]; act: Act }) {
  const blank = { email: '', title: '', city: '', skills: '', min_months: '', max_months: '', salary_max: '', notice_max: '', vacancies: '1' };
  const [f, setF] = useState(blank);
  const [open, setOpen] = useState<string | null>(null);
  async function save() {
    const ok = await act({ action: 'requirement', email: f.email, title: f.title, city: f.city, skills: f.skills.split(',').map((x) => x.trim()).filter(Boolean),
      min_months: num(f.min_months), max_months: num(f.max_months), salary_max: num(f.salary_max), notice_max: num(f.notice_max), vacancies: num(f.vacancies) ?? 1 },
      'Requirement saved. Use “Find candidates” to see opted-in matches.');
    if (ok) setF(blank);
  }
  return <>
    <Card style={{ gap: 10 }}>
      <SectionHead title="Add a hiring requirement" sub="What the employer told you they need. Matching uses only candidates who chose to be visible to employers." />
      <LeadPicker leads={leads} value={f.email} onChange={(email) => setF({ ...f, email })} />
      <Row><Field label="Role" value={f.title} onChangeText={(title) => setF({ ...f, title })} placeholder="Customer Support Executive" />
        <Field label="City" value={f.city} onChangeText={(city) => setF({ ...f, city })} placeholder="Navi Mumbai" /></Row>
      <Field label="Skills (comma separated)" value={f.skills} onChangeText={(skills) => setF({ ...f, skills })} placeholder="CRM, Customer support" />
      <Row><Field label="Min experience (months)" value={f.min_months} onChangeText={(min_months) => setF({ ...f, min_months })} keyboardType="number-pad" />
        <Field label="Max experience (months)" value={f.max_months} onChangeText={(max_months) => setF({ ...f, max_months })} keyboardType="number-pad" />
        <Field label="Budget, annual ₹" value={f.salary_max} onChangeText={(salary_max) => setF({ ...f, salary_max })} keyboardType="number-pad" />
        <Field label="Max notice (days)" value={f.notice_max} onChangeText={(notice_max) => setF({ ...f, notice_max })} keyboardType="number-pad" />
        <Field label="Vacancies" value={f.vacancies} onChangeText={(vacancies) => setF({ ...f, vacancies })} keyboardType="number-pad" /></Row>
      <PrimaryButton label="Save requirement" icon="add" disabled={!f.email || !f.title.trim()} onPress={save} />
    </Card>
    {state.requirements.length === 0 && <Card><Text style={styles.muted}>No requirements yet.</Text></Card>}
    {state.requirements.map((r) => {
      const list = state.placements.filter((p) => p.requirement_id === r.id);
      return <Card key={r.id} style={{ gap: 8 }}>
        <Row><Text style={styles.title}>{r.title}</Text><Pill tone={r.status === 'open' ? 'teal' : r.status === 'filled' ? 'saffron' : 'neutral'}>{labelize(r.status)}</Pill></Row>
        <Text style={styles.muted}>{r.company} · {r.city ?? 'Any city'} · {r.skills.join(', ') || 'no skills listed'}{r.salary_max ? ` · budget ${inr(r.salary_max)}` : ''}{r.notice_max != null ? ` · notice ≤ ${r.notice_max} days` : ''} · {r.vacancies} vacanc{r.vacancies === 1 ? 'y' : 'ies'}</Text>
        <Text style={styles.muted}>{Object.entries(r.counts).map(([k, v]) => `${labelize(k)} ${v}`).join(' · ') || 'No candidates yet'}</Text>
        <Row>
          {r.status === 'open' && <PrimaryButton label="Find candidates" icon="search" onPress={() => act({ action: 'suggest', id: r.id }, 'Matching finished.')} />}
          <PrimaryButton label={open === r.id ? 'Hide candidates' : `Show candidates (${list.length})`} variant="secondary" onPress={() => setOpen(open === r.id ? null : r.id)} />
          {['open', 'on-hold', 'closed'].filter((x) => x !== r.status).map((x) => <PrimaryButton key={x} label={x === 'open' ? 'Reopen' : labelize(x)} variant="ghost"
            onPress={() => act({ action: 'requirement-status', id: r.id, status: x }, 'Requirement updated.')} />)}
        </Row>
        {open === r.id && <View style={{ gap: 8 }}>
          {list.length === 0 && <Text style={styles.muted}>No matches yet. “Find candidates” checks opted-in profiles again.</Text>}
          {list.map((p) => <PlacementCard key={p.id} p={p} today={state.today} act={act} />)}
        </View>}
      </Card>;
    })}
  </>;
}

function PlacementCard({ p, today, act }: { p: Placement; today: string; act: Act }) {
  const c = p.candidate;
  const [when, setWhen] = useState(''); const [ctc, setCtc] = useState(''); const [joined, setJoined] = useState(today); const [note, setNote] = useState('');
  const [shared, setShared] = useState<Candidate | null>(null); const [history, setHistory] = useState<{ at: string; stage: string; detail: string | null }[] | null>(null);
  const drop = <PrimaryButton label="Drop" variant="ghost" onPress={() => act({ action: 'stage', id: p.id, stage: 'dropped', note: note || undefined }, 'Dropped.')} />;
  async function showHistory() {
    if (history) return setHistory(null);
    const { data } = await supabase.rpc('ops_placement_history', { p_id: p.id });
    setHistory((data ?? []) as unknown as typeof history);
  }
  return <Card style={{ gap: 8 }}>
    <Row><Pill tone={stageTone(p.stage)}>{labelize(p.stage)}</Pill><Text style={styles.title}>{c.name ?? c.headline ?? 'Candidate'}</Text><Text style={styles.muted}>match {p.score}/100</Text>
      {!c.available && <Pill tone="coral">No longer visible to employers</Pill>}{p.check_due && <Pill tone="saffron">30-day check due</Pill>}</Row>
    <Text style={styles.muted}>{[c.headline && c.name ? c.headline : null, c.city, years(c.experience_months), c.expected_salary ? `expects ${inr(c.expected_salary)}/yr` : null,
      c.notice_days != null ? `${c.notice_days} days notice` : null, c.relocation && c.relocation !== 'no' ? `relocation: ${labelize(c.relocation)}` : null].filter(Boolean).join(' · ')}</Text>
    <Text style={styles.muted}>Skills: {c.skills.join(', ') || '—'} · Why: {p.reasons.join(', ') || '—'}</Text>
    {(p.interview_at || p.ctc_annual || p.joining_date) && <Text style={styles.muted}>{[p.interview_at && `Interview ${new Date(p.interview_at).toLocaleString('en-IN')}`,
      p.ctc_annual && `Offer ${inr(p.ctc_annual)}/yr`, p.joining_date && `Joined ${p.joining_date}`].filter(Boolean).join(' · ')}</Text>}
    {p.note && <Text style={styles.muted}>Note: {p.note}</Text>}
    {p.invoice && <Text style={styles.muted}>Invoice {p.invoice}</Text>}
    {shared && <Card style={{ gap: 4 }}><Text style={styles.title}>Share with the employer</Text>
      <Text selectable style={styles.body}>{`${shared.name} · ${shared.email ?? ''}${shared.phone ? ` · ${shared.phone}` : ''}\n${shared.headline ?? ''} · ${shared.city ?? ''} · ${years(shared.experience_months)} · notice ${shared.notice_days ?? '—'} days\nSkills: ${shared.skills.join(', ')}`}</Text>
      <Text style={styles.muted}>The candidate allowed sharing for this employer only. This view is logged.</Text></Card>}
    {p.stage === 'suggested' && <Row><PrimaryButton label="Ask candidate's permission" icon="hand-left-outline" disabled={!c.available}
      onPress={() => act({ action: 'ask', id: p.id }, 'Request sent. The candidate decides from Notifications.')} />{drop}</Row>}
    {p.stage === 'asked' && <Row><Text style={styles.muted}>Waiting for the candidate to allow or decline.</Text>{drop}</Row>}
    {['consented', 'shared', 'interview', 'offer'].includes(p.stage) && <Row>
      <PrimaryButton label="Show details to share" icon="person-outline" variant="secondary" onPress={async () => { const d = await act({ action: 'share', id: p.id }, 'Details shown. Share them only with this employer.'); if (d && typeof d === 'object') setShared(d as Candidate); }} />
      {p.stage !== 'consented' && <>
        <Field label="Interview (YYYY-MM-DD HH:MM)" value={when} onChangeText={setWhen} placeholder={`${today} 11:00`} />
        <PrimaryButton label={p.stage === 'interview' ? 'Reschedule interview' : 'Interview scheduled'} variant="secondary" disabled={!when.trim() || p.stage === 'offer'}
          onPress={() => act({ action: 'stage', id: p.id, stage: 'interview', interview_at: `${when.trim().replace(' ', 'T')}:00+05:30` }, 'Interview saved.')} />
        <Field label="Offered CTC, annual ₹" value={ctc} onChangeText={setCtc} keyboardType="number-pad" />
        <PrimaryButton label="Offer made" variant="secondary" disabled={!ctc.trim() || p.stage === 'offer'} onPress={() => act({ action: 'stage', id: p.id, stage: 'offer', ctc_annual: num(ctc) }, 'Offer saved.')} />
      </>}
      {p.stage === 'offer' && <><Field label="Joining date (YYYY-MM-DD)" value={joined} onChangeText={setJoined} />
        <PrimaryButton label="Joined" icon="checkmark" onPress={() => act({ action: 'stage', id: p.id, stage: 'joined', joining_date: joined }, 'Joining recorded. The 30-day check is due in 30 days.')} /></>}
      {drop}</Row>}
    {p.stage === 'joined' && <Row>
      <PrimaryButton label="Still working after 30 days" icon="ribbon-outline" disabled={!p.check_due} onPress={() => act({ action: 'stage', id: p.id, stage: 'retained' }, '30-day check recorded.')} />
      <PrimaryButton label="Left before 30 days" variant="ghost" onPress={() => act({ action: 'stage', id: p.id, stage: 'left', note: note || undefined }, 'Recorded.')} /></Row>}
    {['joined', 'retained'].includes(p.stage) && !p.invoice && <LinkAndInvoice id={p.id} act={act} />}
    <Row><Field label="Note" value={note} onChangeText={setNote} maxLength={1000} />
      <PrimaryButton label="Save note" variant="ghost" disabled={!note.trim()} onPress={async () => { if (await act({ action: 'note', id: p.id, note }, 'Note saved.')) setNote(''); }} />
      <PrimaryButton label={history ? 'Hide history' : 'History'} variant="ghost" onPress={showHistory} /></Row>
    {history && history.map((e, i) => <Text key={i} style={styles.muted}>{new Date(e.at).toLocaleString('en-IN')} · {labelize(e.stage)}{e.detail ? ` · ${e.detail}` : ''}</Text>)}
    {!active.includes(p.stage) && p.stage !== 'retained' && <Text style={styles.muted}>Closed {timeAgo(p.updated_at)}.</Text>}
  </Card>;
}

function Billing({ state, leads, act }: { state: State; leads: Lead[]; act: Act }) {
  const blank = { email: '', fee_percent: '', replacement_days: '0', payment_days: '15', agreed_on: state.today, note: '', rehire_fee: '' };
  const [f, setF] = useState(blank);
  const [show, setShow] = useState<string | null>(null);
  return <>
    <Card style={{ gap: 10 }}>
      <SectionHead title="Fee terms agreed with an employer" sub="Enter only what the employer accepted in writing. Nothing is charged automatically; invoice drafts use these terms." />
      <LeadPicker leads={leads} value={f.email} onChange={(email) => setF({ ...f, email })} />
      <Row><Field label="Fee, % of annual CTC" value={f.fee_percent} onChangeText={(fee_percent) => setF({ ...f, fee_percent })} keyboardType="decimal-pad" placeholder="8.33 (proposed)" hint="Enter only what the employer agreed in writing." />
        <Field label="Free replacement (days)" value={f.replacement_days} onChangeText={(replacement_days) => setF({ ...f, replacement_days })} keyboardType="number-pad" />
        <Field label="Payment due (days)" value={f.payment_days} onChangeText={(payment_days) => setF({ ...f, payment_days })} keyboardType="number-pad" />
        <Field label="Agreed on (YYYY-MM-DD)" value={f.agreed_on} onChangeText={(agreed_on) => setF({ ...f, agreed_on })} /></Row>
      <Chips options={[{ id: 'yes', label: 'The written terms charge a fee again if the same person is rehired later' }]} selected={f.rehire_fee ? ['yes'] : []}
        onToggle={() => setF({ ...f, rehire_fee: f.rehire_fee ? '' : 'yes' })} />
      <Field label="Where it was agreed in writing (required for invoices)" value={f.note} onChangeText={(note) => setF({ ...f, note })} maxLength={500} />
      <PrimaryButton label="Save terms" icon="save-outline" disabled={!f.email || !f.fee_percent.trim()} onPress={async () => {
        if (await act({ action: 'terms', email: f.email, fee_percent: num(f.fee_percent), replacement_days: num(f.replacement_days), payment_days: num(f.payment_days), agreed_on: f.agreed_on, note: f.note, rehire_fee: Boolean(f.rehire_fee) }, 'Terms saved.')) setF(blank); }} />
    </Card>
    {state.terms.length > 0 && <Card style={{ gap: 6 }}><SectionHead title="Saved terms" />
      {state.terms.map((t) => <Text key={t.email} style={styles.muted}>{t.company} ({t.email}): {t.fee_percent}% of annual CTC · replacement {t.replacement_days} days · pay within {t.payment_days} days · agreed {t.agreed_on}{t.note ? ` · ${t.note}` : ''}</Text>)}</Card>}
    <SectionHead title="Invoice drafts" sub="Prepared from a joined candidate. Check, add GST details if applicable, and send it yourself." />
    {state.invoices.length === 0 && <Card><Text style={styles.muted}>No invoices yet.</Text></Card>}
    {state.invoices.map((i) => <Card key={i.id} style={{ gap: 8 }}>
      <Row><Text style={styles.title}>{i.number} · {i.company}</Text><Pill tone={i.status === 'paid' ? 'teal' : i.status === 'void' ? 'coral' : i.status === 'sent' ? 'saffron' : 'neutral'}>{labelize(i.status)}</Pill></Row>
      <Text style={styles.muted}>{i.candidate_name} · {i.role} · joined {i.joining_date} · CTC {inr(i.ctc_annual)} × {i.fee_percent}% = {inr(i.amount_inr)} (before taxes) · due {i.due_on}</Text>
      <Row><PrimaryButton label={show === i.id ? 'Hide text' : 'Invoice text'} variant="ghost" onPress={() => setShow(show === i.id ? null : i.id)} />
        {i.status === 'draft' && <PrimaryButton label="Mark sent" variant="secondary" onPress={() => act({ action: 'invoice-status', id: i.id, status: 'sent' }, 'Marked as sent.')} />}
        {i.status === 'sent' && <PrimaryButton label="Mark paid" icon="checkmark" onPress={() => act({ action: 'invoice-status', id: i.id, status: 'paid' }, 'Marked as paid.')} />}
        {['draft', 'sent'].includes(i.status) && <PrimaryButton label="Void" variant="ghost" onPress={() => act({ action: 'invoice-status', id: i.id, status: 'void' }, 'Invoice voided.')} />}</Row>
      {show === i.id && <Text selectable style={styles.body}>{`Invoice ${i.number}\nDate: ${i.created_at.slice(0, 10)}\nFrom: Aarvya Global Ventures LLP (KaamSetu)\nTo: ${i.company}\n\nRecruitment fee for ${i.candidate_name}, ${i.role}, joined on ${i.joining_date}.\nAnnual CTC ${inr(i.ctc_annual)} × ${i.fee_percent}% = ${inr(i.amount_inr)}\nTaxes: [FILL IN GST if registered]\nPayment due by ${i.due_on}.\nBank details: [FILL IN]`}</Text>}
    </Card>)}
  </>;
}

type Choice = { application_id: string; job: string; company: string; stage: string; joined_on: string | null };
// A placement is billed through the exact KaamSetu application it corresponds to; with several, choose one (202612170001).
function LinkAndInvoice({ id, act }: { id: string; act: Act }) {
  const [opts, setOpts] = useState<{ linked: string | null; choices: Choice[] } | null>(null);
  async function load() { const { data } = await supabase.rpc('ops_placement_link_options', { p_placement: id }); setOpts(data as unknown as typeof opts); }
  return <View style={{ gap: 6 }}>
    <Row><PrimaryButton label="Prepare invoice draft" icon="document-text-outline" variant="secondary"
      onPress={async () => { const r = await act({ action: 'invoice', id }, 'Invoice draft prepared under Fee terms & invoices.'); if (!r) await load(); }} />
      <PrimaryButton label="Which application?" variant="ghost" onPress={load} /></Row>
    {opts && (opts.choices.length === 0 ? <Text style={styles.muted}>No KaamSetu application at an onboarded employer. Billing needs the hire, joining and day 30 recorded in KaamSetu.</Text>
      : opts.choices.map((c) => <Row key={c.application_id}><Text style={styles.muted}>{c.job} · {c.company} · {labelize(c.stage)}{c.joined_on ? ` · joined ${c.joined_on}` : ''}</Text>
        {opts.linked === c.application_id ? <Pill tone="teal">Linked</Pill>
          : <PrimaryButton label="This one" variant="ghost" onPress={async () => { if (await act({ action: 'link-application', id, application_id: c.application_id }, 'Linked.')) await load(); }} />}</Row>))}
  </View>;
}

const styles = StyleSheet.create({
  metrics: { flexDirection: 'row', gap: 12, flexWrap: 'wrap' }, title: { color: colors.ink, fontSize: 16, fontWeight: '900' },
  muted: { color: colors.inkSoft, fontSize: 14, lineHeight: 20, flexShrink: 1 }, body: { color: colors.ink, fontSize: 14, lineHeight: 21 },
});
