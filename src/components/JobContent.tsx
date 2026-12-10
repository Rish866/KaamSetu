import React, { useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { friendlyError, labelize, timeAgo } from '../lib/format';
import { supabase } from '../lib/supabase';
import { colors } from '../theme';
import { Banner, Chips, Field, Row, SectionHead, StateView, unwrap, useLoad } from './kit';
import { Card, Metric, Pill, PrimaryButton } from './ui';

// Admin → Business Operations → Content (migration 202612150001). Reels and captions from employer-confirmed listings,
// rendered by the cloud video worker, approved in batches, posted by the founder (no social API access yet) and
// counted by the applications each post brought in.
type Job = { listing_id: string; job_id: string; title: string; city: string; company: string };
type Campaign = { id: string; code: string; language: string; channel: string; status: string; title: string; city: string; company: string;
  caption: string; link: string; video_state: string | null; video_error: string | null; files: string[] | null; lines: string[] | null;
  receipt: { url: string; posted_at: string; corrected?: boolean } | null; applications: number; updated_at: string };
type State = { jobs: Job[]; campaigns: Campaign[] };

const languages = [{ id: 'en', label: 'English' }, { id: 'hi', label: 'Hindi' }, { id: 'hinglish', label: 'Hinglish' }];
const channels = [{ id: 'instagram', label: 'Instagram' }, { id: 'linkedin', label: 'LinkedIn' }, { id: 'whatsapp', label: 'WhatsApp' }, { id: 'other', label: 'Other' }];
const tone = (s: string) => (s === 'published' ? 'teal' : s === 'approved' ? 'saffron' : ['withheld', 'retired', 'job closed'].includes(s) ? 'coral' : 'neutral') as 'teal' | 'saffron' | 'coral' | 'neutral';

export function JobContent() {
  const st = useLoad(async () => unwrap(await supabase.rpc('ops_content_state')) as unknown as State, []);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [langs, setLangs] = useState<string[]>(['en', 'hi', 'hinglish']); const [channel, setChannel] = useState('instagram');
  const [picked, setPicked] = useState<string[]>([]);
  const s = st.data;

  async function act(body: Record<string, unknown>, ok: (d: Record<string, number> | null) => string) {
    const { data, error } = await supabase.rpc('ops_content_action', { p: body });
    if (error) { setMsg({ tone: 'error', text: friendlyError(error) }); return false; }
    setMsg({ tone: 'success', text: ok(data as Record<string, number> | null) }); await st.reload(); return true;
  }
  async function open(path: string) {
    const { data, error } = await supabase.storage.from('ops-media').createSignedUrl(path, 300);
    if (error || !data) return setMsg({ tone: 'error', text: friendlyError(error ?? { message: 'Could not open the file.' }) });
    await Linking.openURL(data.signedUrl);
  }
  const ready = (s?.campaigns ?? []).filter((c) => c.status === 'review');

  return <>
    {msg && <Banner tone={msg.tone}>{msg.text}</Banner>}
    <StateView loading={st.loading} error={st.error} onRetry={st.reload}>
      {s && <>
        <View style={styles.metrics}>
          <Metric label="Rendering" value={`${s.campaigns.filter((c) => c.status === 'rendering').length}`} icon="film-outline" />
          <Metric label="Ready to approve" value={`${ready.length}`} icon="checkmark-done-outline" />
          <Metric label="Posted" value={`${s.campaigns.filter((c) => c.status === 'published').length}`} icon="share-social-outline" />
          <Metric label="Applications from posts" value={`${s.campaigns.reduce((n, c) => n + c.applications, 0)}`} icon="people-outline" />
        </View>
        <Card style={{ gap: 10 }}>
          <SectionHead title="Make a Reel from a published job" sub="1080 × 1920 video with voice, subtitles and a caption, made only from the details the employer confirmed. Each video gets its own tracked link." />
          <Chips label="Languages" options={languages} selected={langs} onToggle={(id) => setLangs(langs.includes(id) ? langs.filter((x) => x !== id) : [...langs, id])} />
          <Chips label="Where you will post it" options={channels} selected={[channel]} onToggle={setChannel} />
          {s.jobs.length === 0 && <Text style={styles.muted}>No published listings yet. Publish one under Listings first.</Text>}
          {s.jobs.map((j) => <Row key={j.listing_id}><Text style={styles.title}>{j.title}</Text><Text style={styles.muted}>{j.company} · {j.city}</Text>
            <PrimaryButton label="Prepare videos" variant="secondary" icon="film-outline" disabled={langs.length === 0}
              onPress={() => act({ action: 'prepare', listing_id: j.listing_id, languages: langs, channel },
                (d) => `${d?.prepared ?? 0} video(s) queued for rendering${d?.skipped ? `, ${d.skipped} already existed` : ''}.`)} /></Row>)}
        </Card>
        {ready.length > 0 && <Row><Text style={styles.muted}>{picked.length} selected</Text>
          <PrimaryButton label="Select all ready" variant="ghost" onPress={() => setPicked(ready.map((c) => c.id))} />
          <PrimaryButton label="Approve selected" icon="checkmark" disabled={picked.length === 0}
            onPress={async () => { if (await act({ action: 'approve', ids: picked }, (d) => `${d?.approved ?? 0} approved${d?.skipped ? `, ${d.skipped} skipped (not rendered or job closed)` : ''}.`)) setPicked([]); }} /></Row>}
        <Text style={styles.muted}>Posting: Instagram and LinkedIn need account access and app review before KaamSetu can post for you. Until then, download the video and subtitles, post them yourself with the caption, then paste the post link here.</Text>
        {s.campaigns.map((c) => <CampaignCard key={c.id} c={c} picked={picked.includes(c.id)} onPick={() => setPicked(picked.includes(c.id) ? picked.filter((x) => x !== c.id) : [...picked, c.id])}
          open={open} act={act} />)}
      </>}
    </StateView>
  </>;
}

function CampaignCard({ c, picked, onPick, open, act }: { c: Campaign; picked: boolean; onPick: () => void; open: (p: string) => Promise<void>;
  act: (b: Record<string, unknown>, ok: (d: Record<string, number> | null) => string) => Promise<boolean> }) {
  const [url, setUrl] = useState(''); const [showCaption, setShowCaption] = useState(false);
  return <Card style={{ gap: 8 }}>
    <Row><Pill tone={tone(c.status)}>{labelize(c.status)}</Pill><Text style={styles.title}>{c.title}</Text>
      <Text style={styles.muted}>{c.company} · {labelize(c.language)} · {labelize(c.channel)} · code {c.code} · {c.applications} application{c.applications === 1 ? '' : 's'}</Text></Row>
    {c.lines && <Text style={styles.muted}>{c.lines.join(' / ')}</Text>}
    {c.video_error && c.status === 'rendering' && <Text style={styles.muted}>Last render attempt failed; it retries automatically.</Text>}
    {c.status === 'review' && <PrimaryButton label={picked ? 'Selected' : 'Select'} variant={picked ? 'secondary' : 'ghost'} icon={picked ? 'checkbox-outline' : 'square-outline'} onPress={onPick} />}
    {(c.files ?? []).length > 0 && <Row>{(c.files ?? []).map((f) => <PrimaryButton key={f} label={`Open ${f.split('/').pop()}`} variant="ghost" onPress={() => open(f)} />)}</Row>}
    <Row><PrimaryButton label={showCaption ? 'Hide caption' : 'Caption and tracked link'} variant="ghost" onPress={() => setShowCaption(!showCaption)} />
      {['rendering', 'review', 'approved'].includes(c.status) && <PrimaryButton label="Withhold" variant="ghost" onPress={() => act({ action: 'withhold', id: c.id }, () => 'Withheld.')} />}
      {c.status !== 'retired' && <PrimaryButton label="Retire" variant="ghost" onPress={() => act({ action: 'retire', id: c.id }, () => 'Retired.')} />}</Row>
    {showCaption && <Text selectable style={styles.mono}>{c.caption}</Text>}
    {c.receipt && <Text style={styles.link} onPress={() => Linking.openURL(c.receipt!.url)}>Posted {timeAgo(c.receipt.posted_at)}{c.receipt.corrected ? ' (corrected)' : ''}: {c.receipt.url}</Text>}
    {['approved', 'published'].includes(c.status) && <Row><Field label={c.receipt ? 'Correct the post link' : 'Post link after you publish'} value={url} onChangeText={setUrl} autoCapitalize="none" placeholder="https://www.instagram.com/reel/…" />
      <PrimaryButton label={c.receipt ? 'Correct' : 'Save post link'} variant="secondary" disabled={!url.trim()}
        onPress={async () => { if (await act({ action: 'record-post', id: c.id, url, correct: Boolean(c.receipt) }, () => 'Post link saved.')) setUrl(''); }} /></Row>}
  </Card>;
}

const styles = StyleSheet.create({
  metrics: { flexDirection: 'row', gap: 12, flexWrap: 'wrap' }, title: { color: colors.ink, fontSize: 16, fontWeight: '900' },
  muted: { color: colors.inkSoft, fontSize: 14, lineHeight: 20, flexShrink: 1 }, link: { color: colors.teal, fontSize: 13, fontWeight: '700' },
  mono: { color: colors.ink, fontSize: 13, lineHeight: 20, backgroundColor: '#F2F4F8', padding: 12, borderRadius: 8 },
});
