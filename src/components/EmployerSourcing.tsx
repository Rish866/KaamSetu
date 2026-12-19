import React, { useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { supabase } from '../lib/supabase';
import { friendlyError, labelize, timeAgo } from '../lib/format';
import { leadScore } from '../lib/leadRanking';
import { colors } from '../theme';
import { Banner, Chips, Field, Row, SectionHead, StateView, unwrap, useLoad } from './kit';
import { Card, Pill, PrimaryButton } from './ui';

type Feed = {id: string; provider: string; slug: string; company: string; careers_url: string; active: boolean;
  last_success: string | null; last_error: string | null; next_scan: string};
type Opening = {id: string; feed_id: string; company: string; title: string; location: string; source: string; posted_on: string | null; industry?: string | null;
  last_seen: string; closed_at: string | null; active: boolean; recently_checked: boolean; contact_email: string | null; contact_source: string | null;
  draft_id: string | null; draft_state: string | null; lead_status: string | null; provider?: string};
type Intake = {id: string; url: string; company: string; provider: string; created_at: string; opening_id: string | null; title: string | null; status: string};
type EmployerContact = {id: string; feed_id: string; company: string; channel: string; email: string | null; form_url: string | null;
  source_url: string; published_role: string | null; verification: string; checked_on: string; lead_status: string | null};
type SourcingState = {feeds: Feed[]; openings: Opening[]; intakes?: Intake[]; contacts?: EmployerContact[]};
const contactChannels = [{id: 'hiring-inbox', label: 'Hiring inbox'}, {id: 'general-inbox', label: 'General inbox'}, {id: 'contact-form', label: 'Contact form'}];
type SourcingAction = (body: Record<string, unknown>, message: string) => Promise<boolean>;
const providers = [{id: 'greenhouse', label: 'Greenhouse'}, {id: 'lever', label: 'Lever'}];
const filters = [{id: 'fresh', label: 'Last 30 days'}, {id: 'undated', label: 'Date unverified'}, {id: 'inactive', label: 'Other openings'}, {id: 'add', label: 'Add a vacancy'}, {id: 'feeds', label: 'Manage feeds'}];
const intakeLabel: Record<string, string> = {waiting: 'Waiting for the next check (up to 15 minutes)', imported: 'Imported', closed: 'No longer listed', 'not-found': 'Not found in Mumbai, Navi Mumbai, Thane or Pune', retrying: 'Feed unavailable, retrying'};
const newFeed = {provider: 'greenhouse', slug: '', company: '', careers_url: ''};
// Mirrors scripts/workers/industry.mjs (the worker-side taxonomy).
const industryLabels: Record<string, string> = {
  'manufacturing-industrial': 'Manufacturing / Industrial',
  'logistics-warehouse': 'Logistics / Warehouse',
  'sales-business-development': 'Sales / Business Development',
  'retail-hospitality': 'Retail / Hospitality',
  'it-bpo': 'IT / BPO',
  'finance-accounts': 'Finance / Accounts',
  healthcare: 'Healthcare',
  'construction-trades': 'Construction / Trades',
  other: 'Other',
};
const industryOf = (opening: Opening) => opening.industry && industryLabels[opening.industry] ? opening.industry : 'unclassified';

export function EmployerSourcing({ today, paused, onDraftPrepared }: {today: string; paused: boolean; onDraftPrepared: () => Promise<void>}) {
  const sourcing = useLoad(async () => unwrap(await supabase.rpc('ops_sourcing_state')) as unknown as SourcingState, []);
  const [tab, setTab] = useState('fresh');
  const [industry, setIndustry] = useState('all');
  const [ranked, setRanked] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{tone: 'success' | 'error'; text: string} | null>(null);
  const earliest = new Date(Date.parse(today) - 30 * 86400000).toISOString().slice(0,10);

  async function act(body: Record<string, unknown>, success: string) {
    if (busy) return false;
    setBusy(true);
    try {
      unwrap(await supabase.rpc('ops_sourcing_action',{p:body}));
      if (body.action === 'prepare') await onDraftPrepared();
      setMessage({tone:'success',text:success});
      await sourcing.reload();
      return true;
    } catch (error) {
      setMessage({tone:'error',text:friendlyError(error as {message?: string})});
      return false;
    } finally { setBusy(false); }
  }

  function category(opening: Opening) {
    if (!opening.active || opening.closed_at || !opening.recently_checked) return 'inactive';
    if (!opening.posted_on) return 'undated';
    return opening.posted_on >= earliest && opening.posted_on <= today ? 'fresh' : 'inactive';
  }

  return <View style={styles.gap}>
    <Row><SectionHead title="Employer sourcing" sub="Daily checks of employer job feeds in Mumbai, Navi Mumbai, Thane and Pune." />
      <PrimaryButton label={sourcing.refreshing ? 'Refreshing…' : 'Refresh sourcing'} variant="ghost" onPress={sourcing.reload} /></Row>
    {message && <Banner tone={message.tone}>{message.text}</Banner>}
    <Chips options={filters} selected={[tab]} onToggle={(id) => { setTab(id); setIndustry('all'); }} />
    {sourcing.data && tab !== 'feeds' && tab !== 'add' && (() => {
      const inTab = sourcing.data.openings.filter(o => category(o) === tab);
      const counts = new Map<string, number>();
      for (const opening of inTab) counts.set(industryOf(opening), (counts.get(industryOf(opening)) ?? 0) + 1);
      if (counts.size < 2) return null;
      const options = [{id: 'all', label: `All industries (${inTab.length})`},
        ...[...counts.entries()].sort((a, b) => b[1] - a[1])
          .map(([id, count]) => ({id, label: `${industryLabels[id] ?? 'Unclassified'} (${count})`}))];
      return <Chips label="Industry" options={options} selected={[industry]} onToggle={setIndustry} />;
    })()}
    <StateView loading={sourcing.loading} error={sourcing.error} onRetry={sourcing.reload}>
      {sourcing.data && (tab === 'feeds' ? <Feeds feeds={sourcing.data.feeds.filter(f => f.provider !== 'manual')} act={act} busy={busy} />
        : tab === 'add' ? <AddVacancy intakes={sourcing.data.intakes ?? []} act={act} busy={busy} today={today} /> : <>
        {sourcing.data.feeds.length === 0 && <Card><Text style={styles.muted}>Add a published employer career feed to start daily sourcing.</Text></Card>}
        {sourcing.data.feeds.length > 0 && !sourcing.data.openings.some(o => category(o) === tab && (industry === 'all' || industryOf(o) === industry)) && <Card><Text style={styles.muted}>No openings in this view.</Text></Card>}
        {tab === 'fresh' && <Chips label="Order" options={[{id: 'ranked', label: 'Best leads first'}, {id: 'recent', label: 'Most recent first'}]}
          selected={[ranked ? 'ranked' : 'recent']} onToggle={id => setRanked(id === 'ranked')} />}
        {(() => {
          const visible = sourcing.data.openings.filter(o => category(o) === tab && (industry === 'all' || industryOf(o) === industry));
          const counts = new Map<string, number>();
          for (const o of sourcing.data.openings) if (!o.closed_at) counts.set(o.feed_id, (counts.get(o.feed_id) ?? 0) + 1);
          const scored = visible.map(o => ({o, ...leadScore(o, counts.get(o.feed_id) ?? 1,
            (sourcing.data?.contacts ?? []).filter(c => c.feed_id === o.feed_id), today)}));
          if (ranked && tab === 'fresh') scored.sort((a, b) => b.score - a.score);
          return scored.map(({o, score, reasons}) => <OpeningCard key={o.id} opening={o} act={act} score={score} reasons={reasons}
            contacts={(sourcing.data?.contacts ?? []).filter(c => c.feed_id === o.feed_id)}
            canPrepare={tab !== 'inactive' && !paused && !busy} />);
        })()}
      </>)}
    </StateView>
  </View>;
}

function Feeds({ feeds, act, busy }: {feeds: Feed[]; act: SourcingAction; busy: boolean}) {
  const [form, setForm] = useState(newFeed);
  return <>
    <Card style={styles.gap}>
      <SectionHead title="Add a career feed" sub="Use a Greenhouse or Lever board linked by the employer. The board name is the first part of its job-board path." />
      <Chips label="Career feed provider" options={providers} selected={[form.provider]} onToggle={provider => setForm({...form,provider})} />
      <Row><Field label="Employer name" value={form.company} onChangeText={company => setForm({...form,company})} />
        <Field label="Board name" value={form.slug} placeholder="company-name" onChangeText={slug => setForm({...form,slug})} autoCapitalize="none" /></Row>
      <Field label="Employer careers source (https://)" value={form.careers_url} autoCapitalize="none" onChangeText={careers_url => setForm({...form,careers_url})} />
      <PrimaryButton label="Add career feed" disabled={busy || !form.company.trim() || !form.slug.trim() || !form.careers_url.trim()}
        onPress={async () => { if (await act({action:'add-feed',...form},'Feed added. The worker will check it on its next run.')) setForm(newFeed); }} />
    </Card>
    {feeds.map(feed => <Card key={feed.id} style={styles.gap}>
      <Row><Text style={styles.title}>{feed.company}</Text><Pill tone={feed.active ? 'teal' : 'neutral'}>{feed.active ? 'Active' : 'Paused'}</Pill></Row>
      <Text style={styles.muted}>{labelize(feed.provider)} · {feed.slug} · {feed.last_success ? `Checked ${timeAgo(feed.last_success)}` : 'First check pending'}</Text>
      {feed.last_error && <Text style={styles.muted}>{feed.last_error} Next attempt {new Date(feed.next_scan).toLocaleString('en-IN', {timeZone:'Asia/Kolkata'})} IST.</Text>}
      <Row><Text style={styles.link} onPress={() => Linking.openURL(feed.careers_url)}>Original careers source</Text>
        <PrimaryButton label={feed.active ? 'Pause feed' : 'Enable feed'} variant="secondary" disabled={busy}
          onPress={() => act({action:'set-feed', id:feed.id, active:!feed.active},feed.active ? 'Feed paused.' : 'Feed enabled.')} /></Row>
    </Card>)}
  </>;
}

function AddVacancy({ intakes, act, busy, today }: {intakes: Intake[]; act: SourcingAction; busy: boolean; today: string}) {
  const [url, setUrl] = useState(''); const [company, setCompany] = useState('');
  const blank = {url:'',company:'',title:'',location:'',posted_on:today};
  const [m, setM] = useState(blank);
  return <>
    <Card style={styles.gap}>
      <SectionHead title="Paste a Greenhouse or Lever job link" sub="KaamSetu registers the employer's public board and confirms the job on the next check, with its city and posting date." />
      <Field label="Job link (https://)" value={url} onChangeText={setUrl} autoCapitalize="none" placeholder="https://jobs.lever.co/company/…" />
      <Field label="Employer name (for a new board)" value={company} onChangeText={setCompany} />
      <PrimaryButton label="Add job link" disabled={busy || !url.trim()} onPress={async () => { if (await act({action:'intake-url',url,company},'Link saved. It is checked within 15 minutes.')) { setUrl(''); setCompany(''); } }} />
    </Card>
    <Card style={styles.gap}>
      <SectionHead title="Add a vacancy from the employer’s own page" sub="Use the employer's careers page or job post. Job-board sites (LinkedIn, Naukri, Indeed) are not accepted as sources without their permission." />
      <Row><Field label="Employer" value={m.company} onChangeText={company => setM({...m,company})} /><Field label="Job title" value={m.title} onChangeText={title => setM({...m,title})} /></Row>
      <Row><Field label="Location" value={m.location} onChangeText={location => setM({...m,location})} placeholder="Vashi, Navi Mumbai" />
        <Field label="Posted on (YYYY-MM-DD, if shown)" value={m.posted_on} onChangeText={posted_on => setM({...m,posted_on})} /></Row>
      <Field label="Job page (https://)" value={m.url} onChangeText={u => setM({...m,url:u})} autoCapitalize="none" />
      <PrimaryButton label="Add vacancy" disabled={busy || !m.url.trim() || !m.company.trim() || !m.title.trim() || !m.location.trim()}
        onPress={async () => { if (await act({action:'intake-manual',...m},'Vacancy added. It is listed under Last 30 days or Date unverified.')) setM(blank); }} />
    </Card>
    {intakes.length > 0 && <Card style={styles.gap}><SectionHead title="Recent job links" />
      {intakes.map(i => <View key={i.id}><Text style={styles.title}>{i.title ?? i.company}</Text>
        <Text style={styles.muted}>{intakeLabel[i.status] ?? labelize(i.status)} · {timeAgo(i.created_at)}</Text>
        <Text style={styles.link} onPress={() => Linking.openURL(i.url)}>{i.url}</Text></View>)}
    </Card>}
  </>;
}

function OpeningCard({ opening, contacts, act, canPrepare, score, reasons }: {opening: Opening; contacts: EmployerContact[]; act: SourcingAction; canPrepare: boolean; score?: number; reasons?: string[]}) {
  const [recording, setRecording] = useState(false);
  const blankContact = {channel: 'hiring-inbox', email: '', form_url: '', source_url: '', published_role: ''};
  const [evidence, setEvidence] = useState(blankContact);
  const [editing, setEditing] = useState(false);
  const [contact, setContact] = useState({email:'',contact_source:'',posted_on:''});
  return <Card style={styles.gap}>
    <View><Text style={styles.title}>{opening.title}</Text><Text style={styles.muted}>{opening.company} · {opening.location}</Text></View>
    <Text style={styles.muted}>{opening.posted_on ? `Posted ${opening.posted_on}` : 'Posting date unavailable'} · Checked {timeAgo(opening.last_seen)}</Text>
    {score !== undefined && reasons && <Row><Pill tone={score >= 60 ? 'teal' : 'neutral'}>Lead score {score}</Pill>
      <Text style={styles.muted}>{reasons.join(' · ')}</Text></Row>}
    <Row><Text style={styles.link} onPress={() => Linking.openURL(opening.source)}>Open original listing</Text>
      <Pill tone="neutral">{industryLabels[industryOf(opening)] ?? 'Unclassified'}</Pill>
      {opening.closed_at && <Pill>No longer listed</Pill>}{!opening.active && <Pill>Feed paused</Pill>}</Row>
    {opening.provider === 'manual' && !opening.closed_at && <Row><Pill tone="neutral">Added by hand</Pill>
      <PrimaryButton label="Still listed (re-checked today)" variant="ghost" onPress={() => act({action:'reconfirm',id:opening.id},'Re-check recorded.')} />
      <PrimaryButton label="Mark closed" variant="ghost" onPress={() => act({action:'close-manual',id:opening.id},'Vacancy closed. Its draft is withheld.')} /></Row>}
    {contacts.map(c => <View key={c.id} style={styles.gap}>
      <Row><Text style={styles.muted}>{labelize(c.channel)}: {c.email ?? c.form_url}{c.published_role ? ` · ${c.published_role}` : ''}</Text>
        <Pill tone={c.verification === 'verified' ? 'teal' : 'neutral'}>{labelize(c.verification)}</Pill>
        {c.lead_status && <Pill tone="neutral">CRM: {labelize(c.lead_status)}</Pill>}</Row>
      <Text style={styles.muted}>Checked {c.checked_on}</Text>
      <Row><Text style={styles.link} onPress={() => Linking.openURL(c.source_url)}>Published source</Text>
        {c.verification !== 'verified' && <PrimaryButton label="Mark verified" variant="ghost"
          onPress={() => act({action:'verify-contact',id:c.id,state:'verified'},'Contact verified against its published source.')} />}
        {c.verification === 'verified' && <PrimaryButton label="Mark stale" variant="ghost"
          onPress={() => act({action:'verify-contact',id:c.id,state:'stale'},'Contact marked stale. Re-check its source before use.')} />}
        {!opening.draft_id && canPrepare && c.email && c.verification === 'verified' && <PrimaryButton label="Draft introduction to this contact" variant="secondary"
          onPress={() => act({action:'prepare',id:opening.id,contact_id:c.id,posted_on:opening.posted_on ?? ''},'Lead saved. The English introduction is under Review.')} />}
        <PrimaryButton label="Delete" variant="ghost" onPress={() => act({action:'delete-contact',id:c.id},'Contact evidence deleted.')} /></Row>
    </View>)}
    {recording ? <>
      <Text style={styles.muted}>Record only a contact the employer’s own page publishes. Never guess an address.</Text>
      <Chips label="Contact channel" options={contactChannels} selected={[evidence.channel]} onToggle={channel => setEvidence({...evidence,channel})} />
      {evidence.channel === 'contact-form'
        ? <Field label="Official contact form (https://)" value={evidence.form_url} autoCapitalize="none" onChangeText={form_url => setEvidence({...evidence,form_url})} />
        : <Field label="Published business email" value={evidence.email} keyboardType="email-address" autoCapitalize="none" onChangeText={email => setEvidence({...evidence,email})} />}
      <Field label="Page publishing that contact (https://)" value={evidence.source_url} autoCapitalize="none" onChangeText={source_url => setEvidence({...evidence,source_url})} />
      <Field label="Published role or name (optional)" value={evidence.published_role} onChangeText={published_role => setEvidence({...evidence,published_role})} />
      <Row><PrimaryButton label="Save contact evidence" disabled={!evidence.source_url.trim() || (evidence.channel === 'contact-form' ? !evidence.form_url.trim() : !evidence.email.trim())}
        onPress={async () => { if (await act({action:'record-contact',feed_id:opening.feed_id,...evidence},'Contact evidence saved. Verify it against the source before drafting.')) { setRecording(false); setEvidence(blankContact); } }} />
      <PrimaryButton label="Cancel" variant="ghost" onPress={() => setRecording(false)} /></Row>
    </> : <PrimaryButton label="Record published contact" variant="ghost" onPress={() => setRecording(true)} />}
    {opening.draft_id ? <>
      <Text style={styles.muted}>Draft: {labelize(opening.draft_state ?? 'recorded')} · CRM: {labelize(opening.lead_status ?? 'recorded')} · {opening.contact_email}</Text>
      {opening.contact_source && <Text style={styles.link} onPress={() => Linking.openURL(opening.contact_source!)}>Published business contact source</Text>}
    </> : canPrepare && (editing ? <>
      <Field label="Published business email" value={contact.email} keyboardType="email-address" autoCapitalize="none" onChangeText={email => setContact({...contact,email})} />
      <Field label="Page publishing that contact (https://)" value={contact.contact_source} autoCapitalize="none" onChangeText={contact_source => setContact({...contact,contact_source})} />
      {!opening.posted_on && <Field label="Posting date shown on the original listing (YYYY-MM-DD)" value={contact.posted_on} onChangeText={posted_on => setContact({...contact,posted_on})} />}
      <Row><PrimaryButton label="Save lead and draft introduction" disabled={!contact.email.trim() || !contact.contact_source.trim() || (!opening.posted_on && !contact.posted_on.trim())}
        onPress={async () => { if (await act({action:'prepare',id:opening.id,...contact},'Lead saved. The English introduction is under Review.')) setEditing(false); }} />
      <PrimaryButton label="Cancel" variant="ghost" onPress={() => setEditing(false)} /></Row>
    </> : <PrimaryButton label="Add to CRM" variant="secondary" onPress={() => setEditing(true)} />)}
  </Card>;
}

const styles = StyleSheet.create({gap:{gap:10}, title:{color:colors.ink,fontSize:16,fontWeight:'900'},
  muted:{color:colors.inkSoft,fontSize:14,lineHeight:20},link:{color:colors.teal,fontSize:13,fontWeight:'700'}});
