import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { friendlyError, labelize, timeAgo } from '../lib/format';
import { supabase } from '../lib/supabase';
import { colors } from '../theme';
import { Banner, Chips, Field, Row, SectionHead, StateView, unwrap, useLoad } from './kit';
import { Card, Metric, Pill, PrimaryButton } from './ui';

// Admin → Business Operations → Email & CRM. Zoho Mail is reply tracking only (migration 202612130001): KaamSetu never
// sends from the mailbox. The founder sends approved drafts personally and presses Mark as sent; replies, bounces and
// opt-outs from those contacts are synced and stop follow-ups.
type MailState = { sending_enabled: boolean; auto_followups: boolean; daily_limit: number; followup_days: number; max_followups: number;
  last_sync: string | null; last_sync_error: string | null; connected_from: string | null; connected_at: string | null; watching?: number; sent_today: number; waiting_to_send: number; replies_7d: number; bounces_7d: number };
type Lead = { email: string; company: string; role: string; status: string; next_followup: string | null };
type Event = { at: string; kind: string; detail: string | null };
const kindLabel: Record<string, string> = { created: 'Added', status: 'Status', drafted: 'Draft ready', approved: 'Approved', withheld: 'Withheld',
  sent: 'Sent', reply: 'Reply', bounce: 'Bounced', 'opt-out': 'Opted out', note: 'Note' };
const tone = (k: string) => (k === 'reply' ? 'teal' : k === 'bounce' || k === 'opt-out' ? 'coral' : 'neutral') as 'teal' | 'coral' | 'neutral';

export function EmployerComms({ leads, onChanged }: { leads: Lead[]; onChanged: () => Promise<void> }) {
  const mail = useLoad(async () => unwrap(await supabase.rpc('ops_mail_state')) as unknown as MailState, []);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [form, setForm] = useState<Record<string, string> | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const m = mail.data;
  if (m && !form) setForm({ daily_limit: String(m.daily_limit), followup_days: String(m.followup_days), max_followups: String(m.max_followups) });

  async function act(body: Record<string, unknown>, ok: string) {
    const { error } = await supabase.rpc('ops_action', { p: body });
    if (error) { setMsg({ tone: 'error', text: friendlyError(error) }); return false; }
    setMsg({ tone: 'success', text: ok }); await Promise.all([mail.reload(), onChanged()]); return true;
  }
  const save = () => m && form && act({ action: 'mail-settings', sending_enabled: false, auto_followups: false, daily_limit: m.daily_limit,
    followup_days: Number(form.followup_days), max_followups: Number(form.max_followups) }, 'Follow-up settings saved.');
  const shown = leads.filter((l) => !q || `${l.company} ${l.email} ${l.role}`.toLowerCase().includes(q.toLowerCase())).slice(0, 60);

  return <>
    {msg && <Banner tone={msg.tone}>{msg.text}</Banner>}
    <StateView loading={mail.loading} error={mail.error} onRetry={mail.reload}>
      {m && form && <>
        <View style={styles.metrics}>
          <Metric label="Marked sent today" value={`${m.sent_today}`} icon="send-outline" />
          <Metric label="Approved, send from Zoho" value={`${m.waiting_to_send}`} icon="time-outline" />
          <Metric label="Replies (7 days)" value={`${m.replies_7d}`} icon="chatbubbles-outline" />
          <Metric label="Bounces (7 days)" value={`${m.bounces_7d}`} icon="alert-circle-outline" />
        </View>
        <Card style={{ gap: 10 }}>
          <SectionHead title="Zoho Mail" sub="Reply tracking only. KaamSetu reads replies, bounces and opt-outs from contacts you emailed and marked as sent. Nothing else in your inbox is copied." />
          <Row><Pill tone="neutral">Automated sending off</Pill>
            <Pill tone={m.last_sync_error ? 'coral' : m.last_sync ? 'teal' : 'neutral'}>{m.last_sync_error ? 'Inbox sync problem' : m.last_sync ? `Inbox checked ${timeAgo(m.last_sync)}` : m.connected_from ? 'Waiting for the first inbox check' : 'Zoho not connected'}</Pill></Row>
          {m.last_sync_error && <Text style={styles.error}>{m.last_sync_error}</Text>}
          {m.connected_from && <Text style={styles.muted}>Watching {m.watching ?? 0} contact{m.watching === 1 ? '' : 's'} you marked as sent.</Text>}
          {m.connected_from ? <Row><Text style={styles.muted}>Connected: {m.connected_from}{m.connected_at ? ` (since ${new Date(m.connected_at).toLocaleDateString('en-IN')})` : ''}</Text>
            <PrimaryButton label="Disconnect Zoho" variant="ghost" onPress={async () => { const { error } = await supabase.rpc('ops_mail_disconnect');
              setMsg(error ? { tone: 'error', text: friendlyError(error) } : { tone: 'success', text: 'Zoho disconnected. Sending is off.' }); await mail.reload(); }} /></Row>
            : <ConnectZoho onDone={async (text) => { setMsg({ tone: 'success', text }); await mail.reload(); }} onError={(text) => setMsg({ tone: 'error', text })} />}
          <Row><Field label="Days before a follow-up (2-21)" value={form.followup_days} onChangeText={(v) => setForm({ ...form, followup_days: v })} keyboardType="number-pad" />
            <Field label="Follow-ups per contact (0-3)" value={form.max_followups} onChangeText={(v) => setForm({ ...form, max_followups: v })} keyboardType="number-pad" /></Row>
          <Text style={styles.muted}>KaamSetu does not send from your mailbox: the Zoho Mail usage policy does not allow automated sending. Copy an approved draft from Review into Zoho, send it yourself, then press “Mark as sent”. Follow-up drafts appear in Review when due and stop by themselves on a reply, bounce or opt-out.</Text>
          <Row><PrimaryButton label="Save follow-up settings" variant="secondary" icon="save-outline" onPress={save} /></Row>
        </Card>
      </>}
    </StateView>
    <SectionHead title="Contact history" sub="Every draft, approval, send, reply, bounce, opt-out and note for each employer contact." />
    <Field label="Find a contact" value={q} onChangeText={setQ} placeholder="Company, email or role" autoCapitalize="none" />
    {shown.length === 0 && <Card><Text style={styles.muted}>No contacts yet. Add leads under Leads or Sourcing.</Text></Card>}
    {shown.map((l) => <Card key={l.email} style={{ gap: 8 }}>
      <Row><Text style={styles.title}>{l.company}</Text><Pill tone={l.status === 'replied' || l.status === 'onboarded' ? 'teal' : l.status === 'opted-out' || l.status === 'bounced' ? 'coral' : 'neutral'}>{labelize(l.status)}</Pill></Row>
      <Text style={styles.muted}>{l.email} · {l.role}{l.next_followup ? ` · next follow-up ${l.next_followup}` : ''}</Text>
      <PrimaryButton label={open === l.email ? 'Hide history' : 'Show history'} variant="ghost" onPress={() => setOpen(open === l.email ? null : l.email)} />
      {open === l.email && <History lead={l} act={act} />}
    </Card>)}
  </>;
}

const SCOPE = 'ZohoMail.messages.READ,ZohoMail.accounts.READ';

function ConnectZoho({ onDone, onError }: { onDone: (t: string) => Promise<void>; onError: (t: string) => void }) {
  const [f, setF] = useState({ client_id: '', client_secret: '', code: '', from: '', dc: 'in' });
  const [busy, setBusy] = useState(false);
  async function connect() {
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('zoho-connect', { body: f });
    setBusy(false);
    if (error) {
      const ctx = (error as { context?: Response }).context;
      const body = ctx && typeof ctx.json === 'function' ? await ctx.json().catch(() => null) : null;
      return onError((body as { error?: string } | null)?.error ?? 'Could not connect to Zoho. Generate a new code and try again.');
    }
    setF({ client_id: '', client_secret: '', code: '', from: '', dc: f.dc });
    await onDone(`Zoho Mail connected (${(data as { from?: string } | null)?.from ?? f.from}) for reply tracking. The inbox is checked within 15 minutes.`);
  }
  return <View style={{ gap: 8 }}>
    <Text style={styles.title}>Connect Zoho Mail</Text>
    <Text style={styles.muted}>1. Open api-console.zoho.in → Self Client. Copy the Client ID and Client Secret.{'\n'}2. Generate Code → Scope:</Text>
    <Text selectable style={styles.code}>{SCOPE}</Text>
    <Text style={styles.muted}>Time: 10 minutes, Description: KaamSetu reply tracking → Create → copy the code.{'\n'}3. Paste everything below and press Connect within 10 minutes.</Text>
    <Row><Field label="Client ID" value={f.client_id} onChangeText={(client_id) => setF({ ...f, client_id })} autoCapitalize="none" autoCorrect={false} />
      <Field label="Client Secret" value={f.client_secret} onChangeText={(client_secret) => setF({ ...f, client_secret })} autoCapitalize="none" autoCorrect={false} secureTextEntry /></Row>
    <Row><Field label="Code (from Generate Code)" value={f.code} onChangeText={(code) => setF({ ...f, code })} autoCapitalize="none" autoCorrect={false} secureTextEntry />
      <Field label="Send from (your Zoho email)" value={f.from} onChangeText={(from) => setF({ ...f, from })} autoCapitalize="none" keyboardType="email-address" placeholder="rishabh@getkaamsetu.in" /></Row>
    <Chips label="Zoho region (where you sign in)" options={[{ id: 'in', label: 'zoho.in (India)' }, { id: 'com', label: 'zoho.com' }, { id: 'eu', label: 'zoho.eu' }]} selected={[f.dc]} onToggle={(dc) => setF({ ...f, dc })} />
    <PrimaryButton label={busy ? 'Connecting…' : 'Connect'} icon="link-outline" disabled={busy || !f.client_id.trim() || !f.client_secret.trim() || !f.code.trim() || !f.from.trim()} onPress={connect} />
    <Text style={styles.muted}>The secret and code go only to the KaamSetu server, which talks to Zoho. They are not shown again.</Text>
  </View>;
}

function History({ lead, act }: { lead: Lead; act: (b: Record<string, unknown>, ok: string) => Promise<boolean> }) {
  const h = useLoad(async () => unwrap(await supabase.rpc('ops_lead_history', { p_email: lead.email })) as unknown as Event[], [lead.email, lead.status]);
  const [note, setNote] = useState(''); const [reply, setReply] = useState('');
  return <View style={{ gap: 8 }}>
    <StateView loading={h.loading} error={h.error} onRetry={h.reload} empty={(h.data ?? []).length === 0} emptyTitle="No history yet">
      <View style={{ gap: 6 }}>{(h.data ?? []).map((e, i) => <Row key={i}><Pill tone={tone(e.kind)}>{kindLabel[e.kind] ?? e.kind}</Pill>
        <Text style={styles.muted}>{new Date(e.at).toLocaleString('en-IN')}{e.detail ? ` · ${e.detail}` : ''}</Text></Row>)}</View>
    </StateView>
    <Row><Field label="Add a note" value={note} onChangeText={setNote} maxLength={500} />
      <PrimaryButton label="Save note" variant="secondary" disabled={!note.trim()} onPress={async () => { if (await act({ action: 'note', email: lead.email, note }, 'Note saved.')) { setNote(''); await h.reload(); } }} /></Row>
    {!['opted-out', 'bounced'].includes(lead.status) && <Row><Field label="Reply received outside KaamSetu (short summary)" value={reply} onChangeText={setReply} maxLength={300} />
      <PrimaryButton label="Log reply" variant="secondary" onPress={async () => { if (await act({ action: 'log-reply', email: lead.email, summary: reply }, 'Reply logged. Follow-ups stopped.')) { setReply(''); await h.reload(); } }} />
      <PrimaryButton label="They asked to stop" variant="ghost" onPress={async () => { if (await act({ action: 'log-reply', email: lead.email, kind: 'opt-out', summary: reply }, 'Opt-out recorded. No further emails.')) await h.reload(); }} /></Row>}
  </View>;
}

const styles = StyleSheet.create({
  metrics: { flexDirection: 'row', gap: 12, flexWrap: 'wrap' }, title: { color: colors.ink, fontSize: 16, fontWeight: '900' },
  muted: { color: colors.inkSoft, fontSize: 14, lineHeight: 20, flexShrink: 1 },
  code: { color: colors.ink, fontSize: 13, fontFamily: 'monospace', backgroundColor: '#F2F4F8', padding: 8, borderRadius: 8 }, error: { color: colors.danger, fontSize: 14, fontWeight: '700' },
});
