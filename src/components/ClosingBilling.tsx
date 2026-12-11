import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { friendlyError, labelize } from '../lib/format';
import { supabase } from '../lib/supabase';
import { colors } from '../theme';
import { Banner, Chips, Field, StateView, unwrap, useLoad } from './kit';
import { Card, Metric, Pill, PrimaryButton } from './ui';

// Admin → Business Operations → Closing & billing (migration 202612170001). One row per hire at an employer onboarded
// through Listings, with the full history from the sourced vacancy, what still blocks an invoice, and one invoice draft
// on the employer's saved, written terms. Drafts are never sent automatically.
type Hire = { application_id: string; job: string; company: string; contact: string; stage: string; candidate: string; via: string;
  ctc_annual: number | null; joined_on: string | null; joined_status: string | null; day30_status: string | null;
  joined_via: string | null; joined_id: string | null; day30_via: string | null; day30_id: string | null;
  terms: { fee_percent: number; payment_days: number; replacement_days: number; agreed_on: string; written: boolean } | null;
  invoice: { number: string; status: string; amount_inr: number; due_on: string } | null; blockers: string[]; updated_at: string };
type Step = { at: string; what: string; detail: string | null };
const views = [{ id: 'ready', label: 'Ready to invoice' }, { id: 'open', label: 'In progress' }, { id: 'all', label: 'All hires' }];
const inr = (n: number | null | undefined) => (n == null ? '—' : `₹${n.toLocaleString('en-IN')}`);

export function ClosingBilling({ focus }: { focus?: string } = {}) {
  const st = useLoad(async () => unwrap(await supabase.rpc('ops_closing_state')) as unknown as { today: string; hires: Hire[] }, []);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [view, setView] = useState(focus ? 'all' : 'ready');
  const hires = st.data?.hires ?? [];
  const shown = hires.filter((h) => view === 'all' || (view === 'ready' ? h.blockers.length === 0 && !h.invoice : h.blockers.length > 0 && !['withdrawn', 'rejected'].includes(h.stage)));
  async function invoice(h: Hire) {
    const { data, error } = await supabase.rpc('ops_closing_action', { p: { action: 'invoice', application_id: h.application_id } });
    if (error) return setMsg({ tone: 'error', text: friendlyError(error) });
    const d = data as { number: string; created: boolean };
    setMsg({ tone: 'success', text: d.created ? `Invoice draft ${d.number} prepared. Review it under Candidates & closing → Fee terms & invoices.` : `Invoice ${d.number} already exists for this hire.` });
    await st.reload();
  }
  return <>
    {msg && <Banner tone={msg.tone}>{msg.text}</Banner>}
    <StateView loading={st.loading} error={st.error} onRetry={st.reload}>
      <View style={styles.metrics}>
        <Metric label="Hires in progress" value={`${hires.filter((h) => h.blockers.length > 0 && !['withdrawn', 'rejected'].includes(h.stage)).length}`} icon="people-outline" />
        <Metric label="Ready to invoice" value={`${hires.filter((h) => h.blockers.length === 0 && !h.invoice).length}`} icon="document-text-outline" />
        <Metric label="Invoice drafts" value={`${hires.filter((h) => h.invoice).length}`} icon="receipt-outline" />
      </View>
      <Text style={styles.muted}>An invoice draft needs: an accepted offer with the annual CTC, joining and day 30 confirmed by the other side or by a recorded KaamSetu decision (confirmation by 7 days of silence does not count), no early exit, and fee terms saved for the employer with where they were agreed in writing. The proposed fee is 8.33% of annual CTC after 30 active days, but only the written terms of the employer are used (and the CA-approved format before sending).</Text>
      <Chips options={views} selected={[view]} onToggle={setView} />
      {shown.length === 0 && <Card><Text style={styles.muted}>Nothing here.</Text></Card>}
      {shown.slice().sort((a, b) => Number(b.application_id === focus) - Number(a.application_id === focus)).map((h) => <HireCard key={h.application_id} h={h} focused={h.application_id === focus} onInvoice={() => invoice(h)} onDecide={async (id, reason) => {
        const { error } = await supabase.rpc('ops_closing_action', { p: { action: 'decide', milestone_id: id, reason } });
        setMsg(error ? { tone: 'error', text: friendlyError(error) } : { tone: 'success', text: 'Decision recorded.' }); await st.reload(); }} />)}
    </StateView>
  </>;
}

function HireCard({ h, onInvoice, onDecide, focused }: { h: Hire; onInvoice: () => void; onDecide: (id: string, reason: string) => Promise<void>; focused?: boolean }) {
  const [steps, setSteps] = useState<Step[] | null>(null); const [reason, setReason] = useState('');
  const undecided = [h.joined_status && (h.joined_status === 'pending' || h.joined_via === 'auto') ? { id: h.joined_id!, label: 'joining' } : null,
    h.day30_status && (h.day30_status === 'pending' || h.day30_via === 'auto') ? { id: h.day30_id!, label: 'day 30' } : null].filter(Boolean) as { id: string; label: string }[];
  async function toggle() {
    if (steps) return setSteps(null);
    const { data } = await supabase.rpc('ops_hire_timeline', { p_application: h.application_id });
    setSteps((data ?? []) as unknown as Step[]);
  }
  return <Card style={[{ gap: 6 }, focused && { borderColor: colors.saffron, borderWidth: 2 }]}>
    <View style={styles.row}><Pill tone={h.invoice ? 'teal' : h.blockers.length === 0 ? 'saffron' : ['withdrawn', 'rejected'].includes(h.stage) ? 'coral' : 'neutral'}>{h.invoice ? `Invoice ${h.invoice.status}` : h.blockers.length === 0 ? 'Ready' : labelize(h.stage)}</Pill>
      <Text style={styles.title}>{h.candidate} · {h.job}</Text><Text style={styles.muted}>{h.company} · via {h.via}</Text></View>
    <Text style={styles.muted}>CTC {inr(h.ctc_annual)} · joined {h.joined_on ?? '—'} ({h.joined_status ?? 'not recorded'}{h.joined_via ? ` via ${h.joined_via}` : ''}) · day 30 {h.day30_status ?? 'not recorded'}{h.day30_via ? ` via ${h.day30_via}` : ''} · terms {h.terms ? `${h.terms.fee_percent}%, pay in ${h.terms.payment_days} days${h.terms.written ? '' : ', not in writing'}` : 'not saved'}</Text>
    {h.invoice && <Text style={styles.muted}>{h.invoice.number}: {inr(h.invoice.amount_inr)} before taxes, due {h.invoice.due_on}</Text>}
    {!h.invoice && h.blockers.map((b) => <Text key={b} style={styles.block}>• {b}</Text>)}
    {!h.invoice && undecided.length > 0 && <View style={{ gap: 6 }}>
      <Field label="How you verified it (recorded as the KaamSetu decision)" value={reason} onChangeText={setReason} maxLength={500} placeholder="Saw the joining letter; HR confirmed on the listed number" />
      <View style={styles.row}>{undecided.map((u) => <PrimaryButton key={u.id} label={`Record KaamSetu decision: ${u.label}`} variant="secondary" disabled={reason.trim().length < 10}
        onPress={async () => { await onDecide(u.id, reason); setReason(''); }} />)}</View></View>}
    <View style={styles.row}>
      {!h.invoice && h.blockers.length === 0 && <PrimaryButton label="Prepare invoice draft" icon="document-text-outline" onPress={onInvoice} />}
      <PrimaryButton label={steps ? 'Hide history' : 'Full history'} variant="ghost" onPress={toggle} /></View>
    {steps && steps.map((s, i) => <Text key={i} style={styles.muted}>{new Date(s.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} · {s.what}{s.detail ? ` · ${s.detail}` : ''}</Text>)}
  </Card>;
}

const styles = StyleSheet.create({ metrics: { flexDirection: 'row', gap: 12, flexWrap: 'wrap' }, row: { flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
  title: { color: colors.ink, fontSize: 16, fontWeight: '900' }, muted: { color: colors.inkSoft, fontSize: 14, lineHeight: 20, flexShrink: 1 }, block: { color: colors.danger, fontSize: 13 } });
