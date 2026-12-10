import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { friendlyError, labelize, timeAgo } from '../lib/format';
import { supabase } from '../lib/supabase';
import { colors } from '../theme';
import { Banner, SectionHead, unwrap, useLoad } from './kit';
import { Card, Pill, PrimaryButton } from './ui';

// Employer → Discover: invitations sent for the selected job (migration 202612160001). Names appear after the candidate
// accepts; phone and email only if they agreed for this opening. You decide the next step in Applicants.
type Sent = { id: string; status: string; sent_at: string; candidate: string | null; headline: string | null; shift: string | null; respond_days: number | null;
  respond_by: string | null; overdue: boolean; withdrawn: boolean; contact_available: boolean; stage: string | null };

export function SentInvitations({ job }: { job: string }) {
  const r = useLoad(async () => (unwrap(await supabase.rpc('company_job_invitations', { p_job: job })) ?? []) as unknown as Sent[], [job]);
  const [contact, setContact] = useState<Record<string, { email: string; phone: string | null }>>({});
  const [err, setErr] = useState<string | null>(null);
  const list = r.data ?? [];
  if (list.length === 0) return null;
  async function reveal(id: string) {
    const { data, error } = await supabase.rpc('invitation_contact', { p_invitation: id });
    if (error) return setErr(friendlyError(error));
    const row = (data as unknown as { email: string; phone: string | null }[])[0];
    if (row) setContact({ ...contact, [id]: row });
  }
  return <View style={{ gap: 10 }}>
    <SectionHead title="Invitations for this job" sub="Each view of contact details is logged and visible to the candidate." />
    {err && <Banner tone="error">{err}</Banner>}
    {list.map((i) => <Card key={i.id} style={{ gap: 6 }}>
      <View style={styles.row}><Pill tone={i.withdrawn ? 'coral' : i.status === 'accepted' ? 'teal' : i.status === 'pending' ? 'saffron' : 'neutral'}>{i.withdrawn ? 'Withdrawn' : labelize(i.status)}</Pill>
        <Text style={styles.title}>{i.candidate ?? i.headline ?? 'Candidate'}</Text>{i.overdue && <Pill tone="coral">Response overdue</Pill>}</View>
      <Text style={styles.muted}>Sent {timeAgo(i.sent_at)}{i.shift ? ` · ${i.shift}` : ''}{i.respond_by ? ` · you promised a response by ${new Date(i.respond_by).toLocaleDateString('en-IN')}` : i.respond_days ? ` · response within ${i.respond_days} days of acceptance` : ''}{i.stage ? ` · ${labelize(i.stage)}` : ''}</Text>
      {contact[i.id] ? <Text selectable style={styles.body}>{contact[i.id].email}{contact[i.id].phone ? ` · ${contact[i.id].phone}` : ''}</Text>
        : i.contact_available && <PrimaryButton label="Show phone and email" variant="secondary" onPress={() => reveal(i.id)} />}
    </Card>)}
  </View>;
}
const styles = StyleSheet.create({ row: { flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' }, title: { color: colors.ink, fontSize: 16, fontWeight: '800' },
  muted: { color: colors.inkSoft, fontSize: 14, lineHeight: 20 }, body: { color: colors.ink, fontSize: 14 } });
