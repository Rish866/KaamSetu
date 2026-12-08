import React, { useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { supabase } from '../lib/supabase';
import { friendlyError, labelize, timeAgo } from '../lib/format';
import { colors } from '../theme';
import { Banner, Chips, Field, Row, SectionHead, StateView, unwrap, useLoad } from './kit';
import { Card, Pill, PrimaryButton } from './ui';

type Feed = {id: string; provider: string; slug: string; company: string; careers_url: string; active: boolean;
  last_success: string | null; last_error: string | null; next_scan: string};
type Opening = {id: string; company: string; title: string; location: string; source: string; posted_on: string | null;
  last_seen: string; closed_at: string | null; active: boolean; recently_checked: boolean; contact_email: string | null; contact_source: string | null;
  draft_id: string | null; draft_state: string | null; lead_status: string | null};
type SourcingState = {feeds: Feed[]; openings: Opening[]};
type SourcingAction = (body: Record<string, unknown>, message: string) => Promise<boolean>;
const providers = [{id: 'greenhouse', label: 'Greenhouse'}, {id: 'lever', label: 'Lever'}];
const filters = [{id: 'fresh', label: 'Last 30 days'}, {id: 'undated', label: 'Date unverified'}, {id: 'inactive', label: 'Other openings'}, {id: 'feeds', label: 'Manage feeds'}];
const newFeed = {provider: 'greenhouse', slug: '', company: '', careers_url: ''};

export function EmployerSourcing({ today, paused, onDraftPrepared }: {today: string; paused: boolean; onDraftPrepared: () => Promise<void>}) {
  const sourcing = useLoad(async () => unwrap(await supabase.rpc('ops_sourcing_state')) as unknown as SourcingState, []);
  const [tab, setTab] = useState('fresh');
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
    <Chips options={filters} selected={[tab]} onToggle={setTab} />
    <StateView loading={sourcing.loading} error={sourcing.error} onRetry={sourcing.reload}>
      {sourcing.data && (tab === 'feeds' ? <Feeds feeds={sourcing.data.feeds} act={act} busy={busy} /> : <>
        {sourcing.data.feeds.length === 0 && <Card><Text style={styles.muted}>Add a published employer career feed to start daily sourcing.</Text></Card>}
        {sourcing.data.feeds.length > 0 && !sourcing.data.openings.some(o => category(o) === tab) && <Card><Text style={styles.muted}>No openings in this view.</Text></Card>}
        {sourcing.data.openings.filter(o => category(o) === tab).map(o => <OpeningCard key={o.id} opening={o} act={act}
          canPrepare={tab !== 'inactive' && !paused && !busy} />)}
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

function OpeningCard({ opening, act, canPrepare }: {opening: Opening; act: SourcingAction; canPrepare: boolean}) {
  const [editing, setEditing] = useState(false);
  const [contact, setContact] = useState({email:'',contact_source:'',posted_on:''});
  return <Card style={styles.gap}>
    <View><Text style={styles.title}>{opening.title}</Text><Text style={styles.muted}>{opening.company} · {opening.location}</Text></View>
    <Text style={styles.muted}>{opening.posted_on ? `Posted ${opening.posted_on}` : 'Posting date unavailable'} · Checked {timeAgo(opening.last_seen)}</Text>
    <Row><Text style={styles.link} onPress={() => Linking.openURL(opening.source)}>Open original listing</Text>
      {opening.closed_at && <Pill>No longer listed</Pill>}{!opening.active && <Pill>Feed paused</Pill>}</Row>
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
