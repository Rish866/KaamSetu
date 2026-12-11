import { router, useFocusEffect, type Href } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { labelize } from '../lib/format';
import { supabase } from '../lib/supabase';
import { colors } from '../theme';
import { Chips, SectionHead, StateView, unwrap, useLoad } from './kit';
import { Card, Metric, Pill, PrimaryButton } from './ui';

// Admin → Business Operations → Needs action (migration 202612180001). One prioritised list, derived live from the
// existing queues and CRM: exceptions and decisions only. Routine retries and reminders stay with the workers.
// Resolving an item in its own section removes it here.
type Item = { key: string; kind: string; title: string; detail: string | null; owner: string; due_at: string | null; overdue: boolean; section: string; ref: string | null; link: string | null };
const filters = [{ id: 'founder', label: 'Mine' }, { id: 'waiting', label: 'Waiting on others' }, { id: 'all', label: 'All' }];
const sectionLabel: Record<string, string> = { review: 'Review', sourcing: 'Sourcing', email: 'Email & CRM', listings: 'Listings', content: 'Content',
  closing: 'Candidates & closing', invitations: 'Invitations', billing: 'Closing & billing', 'hiring-disputes': 'Hiring disputes' };
const ownerText: Record<string, string> = { founder: 'You', employer: 'Employer', candidate: 'Candidate', worker: 'Worker' };

export function NeedsAction({ onOpen }: { onOpen: (section: string) => void }) {
  const q = useLoad(async () => unwrap(await supabase.rpc('ops_needs_action')) as unknown as { today: string; items: Item[] }, []);
  const reload = q.reload;
  const hasFocused = useRef(false);
  useFocusEffect(useCallback(() => {
    if (hasFocused.current) void reload();
    hasFocused.current = true;
  }, [reload]));
  const [f, setF] = useState('founder');
  const items = q.data?.items ?? [];
  const shown = items.filter((i) => f === 'all' || (f === 'founder' ? i.owner === 'founder' : i.owner !== 'founder'));
  return <StateView loading={q.loading} error={q.error} onRetry={q.reload}>
    <View style={styles.metrics}>
      <Metric label="Needs you" value={`${items.filter((i) => i.owner === 'founder').length}`} icon="flag-outline" />
      <Metric label="Overdue" value={`${items.filter((i) => i.overdue).length}`} icon="alarm-outline" />
      <Metric label="Waiting on others" value={`${items.filter((i) => i.owner !== 'founder').length}`} icon="hourglass-outline" />
    </View>
    <SectionHead title="Needs action" sub="Exceptions and approvals across sourcing, CRM, listings, consent, content, hiring and billing. Feed retries and reminders run automatically and are not listed." />
    <Chips options={filters} selected={[f]} onToggle={setF} />
    {shown.length === 0 && <Card><Text style={styles.muted}>Nothing needs you right now.</Text></Card>}
    {shown.map((i) => <Card key={i.key} style={{ gap: 6 }}>
      <View style={styles.row}><Pill tone={i.overdue ? 'coral' : i.owner === 'founder' ? 'saffron' : 'neutral'}>{i.overdue ? 'Overdue' : labelize(i.kind)}</Pill>
        <Text style={styles.title}>{i.title}</Text></View>
      {i.detail ? <Text style={styles.muted}>{i.detail}</Text> : null}
      <Text style={styles.muted}>Owner: {ownerText[i.owner] ?? i.owner}{i.due_at ? ` · due ${new Date(i.due_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} IST` : ''}</Text>
      <PrimaryButton label={`Open ${sectionLabel[i.section] ?? i.section}`} variant="secondary" icon="arrow-forward" onPress={() => {
        // Same screen: update its parameters (no second copy of the screen in the stack). Other screens: navigate.
        if (i.link?.startsWith('/admin/operations?')) {
          const q = new URLSearchParams(i.link.split('?')[1]);
          router.setParams({ section: q.get('section') ?? i.section, focus: q.get('focus') ?? undefined });
          onOpen(q.get('section') ?? i.section);
        } else if (i.link) router.push(i.link as Href); else onOpen(i.section);
      }} />
    </Card>)}
    <PrimaryButton label={q.refreshing ? 'Refreshing…' : 'Refresh'} variant="ghost" icon="refresh" onPress={q.reload} />
  </StateView>;
}
const styles = StyleSheet.create({ metrics: { flexDirection: 'row', gap: 12, flexWrap: 'wrap' }, row: { flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
  title: { color: colors.ink, fontSize: 16, fontWeight: '800', flexShrink: 1 }, muted: { color: colors.inkSoft, fontSize: 14, lineHeight: 20, flexShrink: 1 } });
