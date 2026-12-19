import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { labelize } from '../lib/format';
import { supabase } from '../lib/supabase';
import { colors } from '../theme';
import { SectionHead, StateView, unwrap, useLoad } from './kit';
import { Card, Metric, Pill } from './ui';

// Admin → Business Operations → Funnel (migration 202612230001). Aggregate counts only from
// ops_funnel_metrics(): supply, demand, outreach and placements on one screen. No personal data.
type Funnel = {
  today: string; profiles: number; candidates: number; candidates_discoverable: number; resumes: number;
  companies: number; companies_approved: number; jobs_by_status: Record<string, number>;
  applications: number; applications_7d: number; applications_30d: number; applications_hired: number;
  interviews: number; sourcing_feeds: number; sourcing_openings_open: number; sourcing_openings_fresh_30d: number;
  employer_contacts: number; employer_contacts_verified: number; leads_by_status: Record<string, number>;
  introductions_sent: number; employer_replies: number; placements_by_stage: Record<string, number>;
  hires_joined: number;
};

function Breakdown({ title, values }: { title: string; values: Record<string, number> }) {
  const entries = Object.entries(values).sort((a, b) => b[1] - a[1]);
  return <Card style={{ gap: 8 }}>
    <Text style={styles.cardTitle}>{title}</Text>
    {entries.length === 0 && <Text style={styles.muted}>None yet.</Text>}
    {entries.map(([key, n]) => <View key={key} style={styles.row}>
      <Pill tone="neutral">{labelize(key)}</Pill><Text style={styles.count}>{n}</Text>
    </View>)}
  </Card>;
}

export function FunnelMetrics() {
  const q = useLoad(async () => unwrap(await supabase.rpc('ops_funnel_metrics')) as unknown as Funnel, []);
  const f = q.data;
  return <StateView loading={q.loading} error={q.error} onRetry={q.reload}>
    {f && <>
      <SectionHead title="Funnel" sub={`Aggregate counts only, as of ${f.today} (IST). No names or contact details.`} />
      <View style={styles.metrics}>
        <Metric label="Candidates" value={`${f.candidates}`} icon="people-outline" />
        <Metric label="Discoverable (opted in)" value={`${f.candidates_discoverable}`} icon="eye-outline" />
        <Metric label="Resumes" value={`${f.resumes}`} icon="document-text-outline" />
        <Metric label="Companies (approved)" value={`${f.companies} (${f.companies_approved})`} icon="business-outline" />
        <Metric label="Applications (7d / 30d)" value={`${f.applications} (${f.applications_7d} / ${f.applications_30d})`} icon="send-outline" />
        <Metric label="Interviews" value={`${f.interviews}`} icon="chatbubbles-outline" />
        <Metric label="Hired / joined" value={`${f.applications_hired} / ${f.hires_joined}`} icon="checkmark-circle-outline" />
      </View>
      <SectionHead title="Employer acquisition" sub="Sourced vacancies, recorded contacts and outreach progress." />
      <View style={styles.metrics}>
        <Metric label="Active employer boards" value={`${f.sourcing_feeds}`} icon="globe-outline" />
        <Metric label="Open sourced vacancies" value={`${f.sourcing_openings_open}`} icon="briefcase-outline" />
        <Metric label="Fresh (posted ≤30d)" value={`${f.sourcing_openings_fresh_30d}`} icon="time-outline" />
        <Metric label="Contacts recorded (verified)" value={`${f.employer_contacts} (${f.employer_contacts_verified})`} icon="mail-outline" />
        <Metric label="Introductions sent" value={`${f.introductions_sent}`} icon="paper-plane-outline" />
        <Metric label="Employer replies" value={`${f.employer_replies}`} icon="return-down-back-outline" />
      </View>
      <Breakdown title="Jobs by status" values={f.jobs_by_status} />
      <Breakdown title="Employer leads by status" values={f.leads_by_status} />
      <Breakdown title="Placements by stage" values={f.placements_by_stage} />
    </>}
  </StateView>;
}

const styles = StyleSheet.create({
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardTitle: { fontSize: 16, fontWeight: '700', color: colors.ink },
  count: { fontSize: 16, fontWeight: '700', color: colors.ink },
  muted: { color: colors.muted, fontSize: 13, lineHeight: 18 },
});
