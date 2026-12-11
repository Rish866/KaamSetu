import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { friendlyError, labelize, timeAgo } from '../lib/format';
import { supabase } from '../lib/supabase';
import { colors } from '../theme';
import { Banner, Chips, Field, Row, SectionHead, StateView, unwrap, useLoad } from './kit';
import { Card, Metric, Pill, PrimaryButton } from './ui';

// Admin → Business Operations → Listings (migration 202612140001). One queue from a CRM contact to a published job:
// prepare a permission link → send it yourself from Zoho → the employer confirms details and permission → you approve
// → KaamSetu publishes the job under a verified company and invites the employer to manage it.
type Details = { company?: string; legal_name?: string; title: string; city: string; locality?: string; salary_min?: number; salary_max?: number;
  salary_period?: string; shift?: string; work_mode?: string; employment_type?: string; vacancies?: number; fill_by?: string; skills?: string[]; description?: string };
type Listing = { id: string; email: string; opening_id: string | null; company: string; lead_status: string; status: string; proposal: Details; confirmed: Details | null;
  permission: { name: string; designation: string; work_email: string; at: string } | null; expires_at: string; last_link_at: string; reminder_count: number;
  reminder_due: boolean; email_verified: boolean; personal_domain: boolean; deadline: string | null; overdue: boolean; owner: string | null; job_public: boolean; invitation: string | null; note: string | null; updated_at: string };
type Contact = { email: string; company: string; status: string; role: string; location: string; openings: { id: string; title: string; location: string }[] };
type State = { today: string; listings: Listing[]; contacts: Contact[] };
type Prepared = { url: string; to: string; subject: string; text: string; expires_at: string };

const cities = ['Mumbai', 'Navi Mumbai', 'Thane', 'Pune'].map((c) => ({ id: c, label: c }));
const views = [{ id: 'queue', label: 'Needs action' }, { id: 'all', label: 'All listings' }, { id: 'new', label: 'Ask an employer' }];
const tone = (s: string) => (s === 'published' ? 'teal' : s === 'confirmed' ? 'saffron' : ['declined', 'withheld', 'expired'].includes(s) ? 'coral' : 'neutral') as 'teal' | 'saffron' | 'coral' | 'neutral';
const money = (d: Details) => (d.salary_min ? `₹${d.salary_min.toLocaleString('en-IN')}–${(d.salary_max ?? d.salary_min).toLocaleString('en-IN')} ${d.salary_period === 'annual' ? 'a year' : 'a month'}` : 'salary not set');
const ist = (s: string) => new Date(s).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function EmployerListings({ focus }: { focus?: string } = {}) {
  const st = useLoad(async () => unwrap(await supabase.rpc('ops_listing_state')) as unknown as State, []);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [view, setView] = useState('queue');
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const s = st.data;

  async function act(body: Record<string, unknown>, ok: string) {
    const { data, error } = await supabase.rpc('ops_listing_action', { p: body });
    if (error) { setMsg({ tone: 'error', text: friendlyError(error) }); return null; }
    setMsg({ tone: 'success', text: ok }); await st.reload(); return data ?? true;
  }
  async function link(body: Record<string, unknown>) {
    const r = await act({ action: 'link', ...body }, 'Permission email prepared. Send it yourself from Zoho Mail.');
    if (r && typeof r === 'object') setPrepared(r as unknown as Prepared);
  }
  const queue = (s?.listings ?? []).filter((l) => ['confirmed', 'awaiting', 'expired'].includes(l.status));
  const count = (f: (l: Listing) => boolean) => (s?.listings ?? []).filter(f).length;

  return <>
    {msg && <Banner tone={msg.tone}>{msg.text}</Banner>}
    {prepared && <Card style={{ gap: 6 }}>
      <SectionHead title="Send this from Zoho Mail" sub={`To ${prepared.to}. The link works until ${ist(prepared.expires_at)} IST and is shown only now.`} />
      <Text selectable style={styles.mono}>{`Subject: ${prepared.subject}\n\n${prepared.text}`}</Text>
      <PrimaryButton label="Done, hide it" variant="ghost" onPress={() => setPrepared(null)} />
    </Card>}
    <StateView loading={st.loading} error={st.error} onRetry={st.reload}>
      {s && <>
        <View style={styles.metrics}>
          <Metric label="Waiting for employer" value={`${count((l) => l.status === 'awaiting')}`} icon="hourglass-outline" />
          <Metric label="Confirmed, needs your approval" value={`${count((l) => l.status === 'confirmed')}`} icon="checkmark-done-outline" />
          <Metric label="Reminders due" value={`${count((l) => l.reminder_due)}`} icon="alarm-outline" />
          <Metric label="Published" value={`${count((l) => l.status === 'published')}`} icon="briefcase-outline" />
        </View>
        <Chips options={views} selected={[view]} onToggle={setView} />
        {view === 'new' && <Ask contacts={s.contacts} onLink={link} />}
        {view !== 'new' && (view === 'queue' ? queue : s.listings).length === 0 && <Card><Text style={styles.muted}>Nothing here. Use “Ask an employer” after they reply with interest.</Text></Card>}
        {view !== 'new' && (view === 'queue' ? queue : s.listings).slice().sort((a, b) => Number(b.id === focus) - Number(a.id === focus)).map((l) => <ListingCard key={l.id} l={l} act={act} onLink={link} focused={l.id === focus} />)}
      </>}
    </StateView>
  </>;
}

function Ask({ contacts, onLink }: { contacts: Contact[]; onLink: (b: Record<string, unknown>) => Promise<void> }) {
  const [q, setQ] = useState(''); const [c, setC] = useState<Contact | null>(null); const [opening, setOpening] = useState<string | null>(null);
  const [f, setF] = useState<Record<string, string>>({ title: '', city: 'Navi Mumbai', locality: '', salary_min: '', salary_max: '', shift: '' });
  const hits = contacts.filter((x) => !q || `${x.company} ${x.email}`.toLowerCase().includes(q.toLowerCase())).slice(0, 8);
  const pick = (x: Contact) => { setC(x); const o = x.openings[0]; setOpening(o?.id ?? null); setF({ ...f, title: o?.title ?? x.role,
    city: cities.find((k) => (o?.location ?? x.location).toLowerCase().includes(k.id.toLowerCase()))?.id ?? f.city }); };
  return <Card style={{ gap: 10 }}>
    <SectionHead title="Ask an employer for permission to publish" sub="Use this after the employer replied with interest. KaamSetu prepares the email and a private link; you send it from Zoho." />
    {!c ? <>
      <Field label="Find the employer contact" value={q} onChangeText={setQ} placeholder="Company or email" autoCapitalize="none" />
      <Row>{hits.map((x) => <PrimaryButton key={x.email} label={`${x.company} · ${labelize(x.status)}`} variant="ghost" onPress={() => pick(x)} />)}</Row>
    </> : <>
      <Row><Text style={styles.title}>{c.company}</Text><Text style={styles.muted}>{c.email}</Text><PrimaryButton label="Change" variant="ghost" onPress={() => setC(null)} /></Row>
      {c.openings.length > 0 && <Chips label="Opening" options={[...c.openings.map((o) => ({ id: o.id, label: `${o.title} · ${o.location}` })), { id: '', label: 'Another role' }]}
        selected={[opening ?? '']} onToggle={(id) => { setOpening(id || null); const o = c.openings.find((x) => x.id === id); if (o) setF({ ...f, title: o.title }); }} />}
      <Field label="Job title" value={f.title} onChangeText={(title) => setF({ ...f, title })} />
      <Chips label="City" options={cities} selected={[f.city]} onToggle={(city) => setF({ ...f, city })} />
      <Row><Field label="Area (optional)" value={f.locality} onChangeText={(locality) => setF({ ...f, locality })} />
        <Field label="Shift (if known)" value={f.shift} onChangeText={(shift) => setF({ ...f, shift })} /></Row>
      <Row><Field label="Salary from, ₹ a month (if known)" value={f.salary_min} onChangeText={(salary_min) => setF({ ...f, salary_min })} keyboardType="number-pad" />
        <Field label="Salary to, ₹ a month" value={f.salary_max} onChangeText={(salary_max) => setF({ ...f, salary_max })} keyboardType="number-pad" /></Row>
      <Text style={styles.muted}>The employer can correct every detail before confirming.</Text>
      <PrimaryButton label="Prepare permission email" icon="mail-outline" disabled={!f.title.trim()}
        onPress={() => onLink({ email: c.email, opening_id: opening, proposal: { company: c.company, salary_period: 'monthly', ...f } })} />
    </>}
  </Card>;
}

function ListingCard({ l, act, onLink, focused }: { l: Listing; act: (b: Record<string, unknown>, ok: string) => Promise<unknown>; onLink: (b: Record<string, unknown>) => Promise<void>; focused?: boolean }) {
  const d = l.confirmed ?? l.proposal;
  const [reason, setReason] = useState('');
  return <Card style={[{ gap: 8 }, focused && { borderColor: colors.saffron, borderWidth: 2 }]}>
    <Row><Pill tone={tone(l.status)}>{labelize(l.status)}</Pill><Text style={styles.title}>{d.title}</Text><Text style={styles.muted}>{l.company}</Text>
      {l.reminder_due && <Pill tone="saffron">Reminder due</Pill>}{l.overdue && <Pill tone="coral">Decision overdue</Pill>}</Row>
    <Text style={styles.muted}>{[d.city, d.locality, money(d), d.shift, d.vacancies ? `${d.vacancies} vacancies` : null, d.fill_by ? `hire by ${d.fill_by}` : null].filter(Boolean).join(' · ')}</Text>
    <Text style={styles.muted}>Owner: {l.owner ?? '—'} · {l.email}{l.deadline ? ` · deadline ${ist(l.deadline)} IST` : ''} · updated {timeAgo(l.updated_at)}</Text>
    {l.permission && <Text style={styles.muted}>Permission: {l.permission.name}, {l.permission.designation} ({l.permission.work_email}) on {ist(l.permission.at)} IST</Text>}
    {l.status === 'confirmed' && <Pill tone={l.email_verified ? 'teal' : 'saffron'}>{l.email_verified ? 'Work email verified by sign-in' : `Waiting for ${l.permission?.work_email} to sign in and verify`}</Pill>}
    {l.confirmed?.description && <Text style={styles.body}>{l.confirmed.description}</Text>}
    {l.status === 'published' && <Text style={styles.muted}>{l.job_public ? 'Live on KaamSetu' : 'Not visible (job closed or company suspended)'} · company invitation {l.invitation ?? 'accepted or expired'}</Text>}
    {l.note && <Text style={styles.muted}>Note: {l.note}</Text>}
    {l.status === 'confirmed' && l.email_verified && <Publish l={l} act={act} />}
    {(l.status === 'awaiting' || l.status === 'expired') && <PrimaryButton label={l.status === 'expired' ? 'Send a new link' : 'Prepare reminder (new link)'} variant="secondary"
      onPress={() => onLink({ email: l.email, proposal: l.proposal, opening_id: l.opening_id })} />}
    {['awaiting', 'confirmed'].includes(l.status) && <Row><Field label="Reason to withhold" value={reason} onChangeText={setReason} maxLength={300} />
      <PrimaryButton label="Withhold" variant="ghost" disabled={reason.trim().length < 5} onPress={() => act({ action: 'withhold', id: l.id, reason }, 'Withheld.')} /></Row>}
  </Card>;
}

function Publish({ l, act }: { l: Listing; act: (b: Record<string, unknown>, ok: string) => Promise<unknown> }) {
  const [checked, setChecked] = useState(false); const [note, setNote] = useState('');
  const [idType, setIdType] = useState(l.personal_domain ? 'gstin' : ''); const [idValue, setIdValue] = useState('');
  return <View style={{ gap: 8 }}>
    <Text style={styles.muted}>The link and sign-in prove the email, not the authority of the person. Check it yourself (for example call the number on the company website) before publishing.</Text>
    <Chips options={[{ id: 'yes', label: `I checked that ${l.permission?.name ?? 'this person'} may hire for ${l.company} and allow this publication` }]} selected={checked ? ['yes'] : []} onToggle={() => setChecked(!checked)} />
    <Field label="How you checked (shown in the company verification record)" value={note} onChangeText={setNote} maxLength={300} />
    {l.personal_domain && <Text style={styles.muted}>{l.email.split('@')[1]} is a personal mail domain, so it cannot verify the business. Enter the GSTIN or CIN of the company.</Text>}
    <Row><Chips label={l.personal_domain ? 'Business identifier (required)' : 'Business identifier (optional)'} options={[...(l.personal_domain ? [] : [{ id: '', label: 'None' }]), { id: 'gstin', label: 'GSTIN' }, { id: 'cin', label: 'CIN' }]}
      selected={[idType]} onToggle={setIdType} />
      {idType !== '' && <Field label={idType === 'cin' ? 'CIN' : 'GSTIN'} value={idValue} onChangeText={setIdValue} autoCapitalize="characters" />}</Row>
    <PrimaryButton label="Approve and publish" icon="checkmark" disabled={!checked || note.trim().length < 10 || (l.personal_domain && !idValue.trim())}
      onPress={() => act({ action: 'publish', id: l.id, authority: true, authority_note: note, identifier_type: idType || null, identifier_value: idValue || null },
        'Published. The person who gave permission can now accept company ownership from their employer home.')} />
  </View>;
}

const styles = StyleSheet.create({
  metrics: { flexDirection: 'row', gap: 12, flexWrap: 'wrap' }, title: { color: colors.ink, fontSize: 16, fontWeight: '900' },
  muted: { color: colors.inkSoft, fontSize: 14, lineHeight: 20, flexShrink: 1 }, body: { color: colors.ink, fontSize: 14, lineHeight: 21 },
  mono: { color: colors.ink, fontSize: 13, lineHeight: 20, backgroundColor: '#F2F4F8', padding: 12, borderRadius: 8 },
});
