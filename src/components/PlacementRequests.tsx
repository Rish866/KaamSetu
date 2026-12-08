import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { friendlyError, labelize, timeAgo } from '../lib/format';
import { supabase } from '../lib/supabase';
import { colors } from '../theme';
import { Banner, SectionHead, unwrap, useLoad } from './kit';
import { Card, Pill, PrimaryButton } from './ui';

// Candidate → Notifications: KaamSetu asks before sharing a profile with an employer the team is hiring for
// (migration 202612110001). Allowing shares name, email, phone and profile summary with that employer only.
type Request = { id: string; stage: string; title: string; city: string | null; company: string; asked_at: string | null };
const live = ['consented', 'shared', 'interview', 'offer'];
const shown: Record<string, string> = { asked: 'Waiting for you', consented: 'Allowed', shared: 'Shared with employer', interview: 'Interview',
  offer: 'Offer', joined: 'Joined', retained: 'Joined', declined: 'Declined', withdrawn: 'Withdrawn', dropped: 'Closed', left: 'Closed' };

export function PlacementRequests() {
  const r = useLoad(async () => (unwrap(await supabase.rpc('my_placement_requests')) ?? []) as unknown as Request[], []);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  if (!r.data || r.data.length === 0) return null;
  async function answer(id: string, allow: boolean) {
    const { error } = await supabase.rpc('respond_placement', { p_id: id, p_allow: allow });
    setMsg(error ? { tone: 'error', text: friendlyError(error) } : { tone: 'success', text: allow ? 'Thanks. KaamSetu will share your profile with this employer.' : 'Done. Your details will not be shared for this opening.' });
    await r.reload();
  }
  return <View style={{ gap: 10 }}>
    <SectionHead title="Employer openings from KaamSetu" sub="Our team found these openings for you. We share your name, contact details and profile with an employer only if you allow it." />
    {msg && <Banner tone={msg.tone}>{msg.text}</Banner>}
    {r.data.map((q) => <Card key={q.id} style={{ gap: 8 }}>
      <View style={styles.head}><Text style={styles.title}>{q.title}</Text><Pill tone={q.stage === 'asked' ? 'saffron' : live.includes(q.stage) || q.stage === 'joined' || q.stage === 'retained' ? 'teal' : 'neutral'}>{shown[q.stage] ?? labelize(q.stage)}</Pill></View>
      <Text style={styles.body}>{q.company}{q.city ? ` · ${q.city}` : ''}{q.asked_at ? ` · ${timeAgo(q.asked_at)}` : ''}</Text>
      {q.stage === 'asked' && <View style={styles.head}>
        <PrimaryButton label="Allow sharing" icon="checkmark" onPress={() => answer(q.id, true)} />
        <PrimaryButton label="No thanks" variant="secondary" onPress={() => answer(q.id, false)} /></View>}
      {live.includes(q.stage) && <PrimaryButton label="Stop sharing for this opening" variant="ghost" onPress={() => answer(q.id, false)} />}
    </Card>)}
  </View>;
}
const styles = StyleSheet.create({ head: { flexDirection: 'row', gap: 10, alignItems: 'center', flexWrap: 'wrap' },
  title: { color: colors.ink, fontWeight: '800', fontSize: 15 }, body: { color: colors.inkSoft, fontSize: 14 } });
