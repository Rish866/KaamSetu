import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { labelize } from '../lib/format';
import { supabase } from '../lib/supabase';
import { colors } from '../theme';
import { SectionHead, StateView, unwrap, useLoad } from './kit';
import { Card, Pill } from './ui';

// Admin → Business Operations → Invitations: verified employer invitations and their history (no candidate identity).
type Row = { id: string; company: string; job: string; status: string; sent_at: string; respond_by: string | null; withdrawn: boolean; reminded: boolean;
  overdue: boolean; stage: string | null; events: { at: string; kind: string }[] | null };

export function InvitationsCrm() {
  const r = useLoad(async () => (unwrap(await supabase.rpc('ops_invitation_state')) ?? []) as unknown as Row[], []);
  return <StateView loading={r.loading} error={r.error} onRetry={r.reload} empty={(r.data ?? []).length === 0} emptyTitle="No verified invitations yet">
    <SectionHead title="Employer invitations" sub="Sent, accepted, declined, withdrawn, reminders and overdue responses. Employers make every hiring decision." />
    {(r.data ?? []).map((i) => <Card key={i.id} style={{ gap: 4 }}>
      <Text style={styles.title}>{i.job} · {i.company}</Text>
      <Text style={styles.muted}>{i.withdrawn ? 'Withdrawn' : labelize(i.status)}{i.stage ? ` · ${labelize(i.stage)}` : ''}{i.respond_by ? ` · response promised by ${new Date(i.respond_by).toLocaleDateString('en-IN')}` : ''}</Text>
      {i.overdue && <Pill tone="coral">Employer response overdue</Pill>}
      <Text style={styles.muted}>{(i.events ?? []).map((e) => `${labelize(e.kind)} ${new Date(e.at).toLocaleDateString('en-IN')}`).join(' → ')}</Text>
    </Card>)}
  </StateView>;
}
const styles = StyleSheet.create({ title: { color: colors.ink, fontSize: 15, fontWeight: '800' }, muted: { color: colors.inkSoft, fontSize: 14, lineHeight: 20 } });
