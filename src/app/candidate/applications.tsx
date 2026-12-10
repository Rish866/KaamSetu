import { router } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppShell } from '../../components/AppShell';
import { HiringMilestones, loadHiring } from '../../components/HiringMilestones';
import { Banner, Chips, ConfirmDialog, Field, Row, SectionHead, StateView, unwrap, useLoad } from '../../components/kit';
import { ReasonChips } from '../../components/Trust';
import { Card, Pill, PrimaryButton } from '../../components/ui';
import { formatSalaryRange, friendlyError, labelize, stageLabels, timeAgo } from '../../lib/format';
import { supabase } from '../../lib/supabase';
import { colors } from '../../theme';

type App = { id: string; job_id: string; title: string; company: string; stage: string; applied_at: string; updated_at: string; score: number | null;
  timeline: { stage: string; at: string; reason: string | null; details: string | null }[];
  interview: { id: string; proposed_at: string; mode: string; details: string | null; status: string } | null };
type Invite = { id: string; job_id: string; title: string; company: string; message: string | null; status: string; expires_at: string; salary_min: number; salary_max: number; salary_period: 'monthly' | 'annual';
  city?: string | null; locality?: string | null; work_mode?: string; verified?: boolean; shift?: string | null; respond_days?: number | null; respond_by?: string | null; fit?: string[]; share_contact?: boolean; withdrawn?: boolean; job_open?: boolean };
function InviteFacts({ i }: { i: Invite }) {
  return <View style={{ gap: 4 }}>
    <Text style={styles.muted}>{[i.locality, i.city].filter(Boolean).join(', ') || 'Location not set'}{i.work_mode ? ` · ${labelize(i.work_mode)}` : ''}{i.shift ? ` · ${i.shift}` : ''}</Text>
    {(i.fit ?? []).map((f) => <Text key={f} style={styles.muted}>✓ {f}</Text>)}
    {i.respond_days ? <Text style={styles.muted}>The employer will respond within {i.respond_days} days after you accept. The hiring decision is theirs.</Text> : null}
    {i.job_open === false && <Text style={styles.muted}>This job is not open right now.</Text>}
  </View>;
}
const tone = (s: string) => (s === 'rejected' || s === 'withdrawn' ? 'coral' : s === 'offer' || s === 'hired' ? 'saffron' : 'teal') as 'coral' | 'saffron' | 'teal';

export default function Applications() {
  const apps = useLoad(async () => (unwrap(await supabase.rpc('my_applications')) ?? []) as unknown as App[], []);
  const invites = useLoad(async () => ((unwrap(await supabase.rpc('my_invitations')) ?? []) as unknown as Invite[]), []);
  const hiring = useLoad(async () => loadHiring((apps.data ?? []).filter((a) => ['offer', 'hired', 'rejected', 'withdrawn'].includes(a.stage)).map((a) => a.id)), [apps.data]);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [withdraw, setWithdraw] = useState<App | null>(null);
  const [resched, setResched] = useState<App | null>(null);
  const [declineInvite, setDeclineInvite] = useState<Invite | null>(null);
  const [note, setNote] = useState(''); const [tag, setTag] = useState<string | null>(null);

  async function run(fn: () => PromiseLike<{ error: { message?: string; code?: string } | null }>, ok: string) {
    const { error } = await fn();
    if (error) return setMsg({ tone: 'error', text: friendlyError(error) });
    setMsg({ tone: 'success', text: ok }); await Promise.all([apps.reload(), invites.reload()]);
  }
  const pending = (invites.data ?? []).filter((i) => i.status === 'pending');
  const accepted = (invites.data ?? []).filter((i) => i.verified && i.status === 'accepted' && !i.withdrawn);
  const [shareContact, setShareContact] = useState<string[]>([]);

  return <AppShell role="Candidate" title="Applications" subtitle="Every update from employers appears here">
    {msg && <Banner tone={msg.tone}>{msg.text}</Banner>}
    {pending.length > 0 && <><SectionHead title="Employer invitations" sub="Accepting sends your application. Your email and phone stay private." />
      {pending.map((i) => <Card key={i.id} style={{ gap: 10 }}><Text style={styles.title}>{i.title}</Text><Text style={styles.muted}>{i.company} · {formatSalaryRange(i.salary_min, i.salary_max, i.salary_period)} · expires {new Date(i.expires_at).toLocaleDateString('en-IN')}</Text>{i.message && <Text style={styles.body}>“{i.message}”</Text>}
        {i.verified && <InviteFacts i={i} />}
        {i.verified && <Chips options={[{ id: 'share', label: 'Also share my phone and email with this employer for this opening' }]} selected={shareContact.includes(i.id) ? ['share'] : []}
          onToggle={() => setShareContact(shareContact.includes(i.id) ? shareContact.filter((x) => x !== i.id) : [...shareContact, i.id])} />}
        <Row><PrimaryButton label="Accept and apply" icon="checkmark" disabled={i.job_open === false} onPress={() => run(() => supabase.rpc('respond_verified_invitation', { p_invitation: i.id, p_accept: true, p_share_contact: shareContact.includes(i.id) }), 'Application sent. Only this employer sees your profile for this opening.')} /><PrimaryButton label="Decline" variant="secondary" onPress={() => setDeclineInvite(i)} /><PrimaryButton label="View job" variant="ghost" onPress={() => router.push({ pathname: '/candidate/job', params: { id: i.job_id } })} /></Row></Card>)}</>}
    {accepted.length > 0 && <><SectionHead title="Accepted invitations" sub="You can withdraw at any time. Withdrawing ends this application and stops sharing your details with this employer." />
      {accepted.map((i) => <Card key={i.id} style={{ gap: 8 }}><Text style={styles.title}>{i.title}</Text><Text style={styles.muted}>{i.company}{i.respond_by ? ` · the employer said it will respond by ${new Date(i.respond_by).toLocaleDateString('en-IN')}` : ''}</Text>
        <Text style={styles.muted}>{i.share_contact ? 'Your phone and email are shared with this employer for this opening.' : 'Your phone and email are not shared.'}</Text>
        <PrimaryButton label="Withdraw" variant="ghost" onPress={() => run(() => supabase.rpc('withdraw_invitation', { p_invitation: i.id }), 'Withdrawn. The employer no longer sees your details for this opening.')} /></Card>)}</>}
    <SectionHead title="Your applications" />
    <StateView loading={apps.loading} error={apps.error} onRetry={apps.reload} empty={(apps.data ?? []).length === 0} emptyTitle="You have not applied yet" emptyText="Find a job and apply with your profile. Each employer response will show here.">
      <View style={{ gap: 14 }}>{(apps.data ?? []).map((a) => <Card key={a.id} style={{ gap: 12 }}>
        <View style={styles.head}><View style={{ flex: 1 }}><Text style={styles.title}>{a.title}</Text><Text style={styles.muted}>{a.company} · applied {timeAgo(a.applied_at)}{a.score !== null ? ` · ${a.score}% match` : ''}</Text></View><Pill tone={tone(a.stage)}>{stageLabels[a.stage] ?? labelize(a.stage)}</Pill></View>
        <View style={styles.timeline}>{a.timeline.map((t, i) => <View key={i} style={styles.tl}><View style={styles.dot} /><View style={{ flex: 1 }}><Text style={styles.tlTitle}>{stageLabels[t.stage] ?? t.stage} · {new Date(t.at).toLocaleString('en-IN')}</Text>{t.reason && <Text style={styles.muted}>Reason: {t.reason}</Text>}{t.details && <Text style={styles.muted}>{t.details}</Text>}</View></View>)}</View>
        {a.interview && ['proposed', 'confirmed', 'reschedule_requested'].includes(a.interview.status) && <Card style={styles.interview}>
          <Text style={styles.title}>Interview · {new Date(a.interview.proposed_at).toLocaleString('en-IN')}</Text><Text style={styles.muted}>{labelize(a.interview.mode)} · {labelize(a.interview.status)}</Text>{a.interview.details && <Text style={styles.body}>{a.interview.details}</Text>}
          <Row>{a.interview.status === 'proposed' && <PrimaryButton label="Confirm" icon="checkmark" onPress={() => run(() => supabase.rpc('respond_to_interview', { p_interview: a.interview!.id, p_action: 'confirm' }), 'Interview confirmed.')} />}
            {a.interview.status !== 'reschedule_requested' && <PrimaryButton label="Request another time" variant="secondary" onPress={() => { setNote(''); setResched(a); }} />}
            <PrimaryButton label="Decline" variant="ghost" onPress={() => run(() => supabase.rpc('respond_to_interview', { p_interview: a.interview!.id, p_action: 'decline' }), 'Interview declined.')} /></Row></Card>}
        <HiringMilestones applicationId={a.id} side="candidate" stage={a.stage} status={hiring.data?.[a.id]} onChanged={async () => { await apps.reload(); }} />
        <Row><PrimaryButton label="View job" variant="ghost" onPress={() => router.push({ pathname: '/candidate/job', params: { id: a.job_id } })} />{!['offer', 'hired', 'rejected', 'withdrawn'].includes(a.stage) && <PrimaryButton label="Withdraw application" variant="secondary" icon="close-circle-outline" onPress={() => { setTag(null); setWithdraw(a); }} />}</Row>
      </Card>)}</View>
    </StateView>
    <ConfirmDialog visible={!!withdraw} destructive title="Withdraw this application?" message="The employer will no longer see it, and you cannot apply to this job again." confirmLabel="Withdraw" onCancel={() => setWithdraw(null)} onConfirm={async () => { const a = withdraw!; setWithdraw(null); await run(() => supabase.rpc('withdraw_application', { p_application: a.id, p_outcome_tag: tag }), 'Application withdrawn.'); }}>
      <ReasonChips context="withdrawn" side="candidate" value={tag} onChange={setTag} /></ConfirmDialog>
    <ConfirmDialog visible={!!declineInvite} title="Decline this invitation?" confirmLabel="Decline" onCancel={() => setDeclineInvite(null)} onConfirm={async () => { const i = declineInvite!; setDeclineInvite(null); await run(() => supabase.rpc('respond_to_invitation', { p_invitation: i.id, p_accept: false }), 'Invitation declined.'); }} />
    <ConfirmDialog visible={!!resched} title="Request another time" confirmLabel="Send request" onCancel={() => setResched(null)} onConfirm={async () => { const a = resched!; setResched(null); await run(() => supabase.rpc('respond_to_interview', { p_interview: a.interview!.id, p_action: 'reschedule', p_note: note || null }), 'Request sent to the employer.'); }}><Field label="Preferred times (optional)" value={note} onChangeText={setNote} multiline maxLength={500} /></ConfirmDialog>
  </AppShell>;
}
const styles = StyleSheet.create({ head: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' }, title: { color: colors.ink, fontSize: 17, fontWeight: '900' }, muted: { color: colors.inkSoft, fontSize: 14, lineHeight: 20 }, body: { color: colors.ink, fontSize: 15, lineHeight: 22 }, timeline: { gap: 8, borderLeftWidth: 2, borderLeftColor: colors.line, paddingLeft: 12 }, tl: { flexDirection: 'row', gap: 10 }, dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.teal, marginTop: 5, marginLeft: -18 }, tlTitle: { color: colors.ink, fontWeight: '700', fontSize: 14 }, interview: { backgroundColor: '#FFFAEF', borderColor: '#F3E3BC', gap: 8 } });
