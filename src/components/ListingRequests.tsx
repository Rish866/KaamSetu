import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { friendlyError } from '../lib/format';
import { supabase } from '../lib/supabase';
import { colors } from '../theme';
import { unwrap, useLoad } from './kit';
import { Card, Pill, PrimaryButton } from './ui';

// Employer home: verify the permission given through a KaamSetu listing link (proves this exact work email), and
// accept the owner invitation that is bound to this verified account after the job is published (202612140001).
type Requests = { verify: { id: string; company: string; title: string; city: string; name: string; designation: string }[];
  ownership: { id: string; company: string; expires_at: string }[] };

export function ListingRequests({ canOwn, onDone, onError }: { canOwn: boolean; onDone: (t: string) => Promise<void>; onError: (t: string) => void }) {
  const r = useLoad(async () => {
    const res = await supabase.rpc('my_listing_requests');
    return res.error ? null : (unwrap(res) as unknown as Requests);
  }, []);
  const d = r.data;
  if (!d || (d.verify.length === 0 && d.ownership.length === 0)) return null;
  async function run(fn: string, args: Record<string, string>, ok: string) {
    const { error } = await supabase.rpc(fn, args);
    if (error) onError(friendlyError(error)); else await onDone(ok);
    await r.reload();
  }
  return <View style={{ gap: 10 }}>
    {d.verify.map((v) => <Card key={v.id} style={styles.card}>
      <Pill tone="saffron">Please confirm</Pill>
      <Text style={styles.title}>Did you give KaamSetu permission to publish {v.title} in {v.city} for {v.company}?</Text>
      <Text style={styles.muted}>The permission was given as {v.name}, {v.designation}, with the email of this account. Confirming verifies it; the KaamSetu team then reviews and publishes the job.</Text>
      <PrimaryButton label="Yes, I gave this permission" icon="checkmark" onPress={() => run('verify_listing_email', { p_listing: v.id }, 'Thank you. Your permission is verified.')} />
    </Card>)}
    {d.ownership.map((o) => <Card key={o.id} style={styles.card}>
      <Pill tone="teal">Your job is live</Pill>
      <Text style={styles.title}>Manage {o.company} on KaamSetu</Text>
      <Text style={styles.muted}>{canOwn ? 'Accept to become the owner of this company account. You can then see applicants and add colleagues.' : 'This account already belongs to a company. Sign in with the account that gave the permission.'}</Text>
      <PrimaryButton label="Accept company ownership" icon="business-outline" disabled={!canOwn}
        onPress={() => run('accept_listing_ownership', { p_invitation: o.id }, `You are now the owner of ${o.company}.`)} />
    </Card>)}
  </View>;
}
const styles = StyleSheet.create({ card: { gap: 8 }, title: { color: colors.ink, fontSize: 16, fontWeight: '800' }, muted: { color: colors.inkSoft, fontSize: 14, lineHeight: 20 } });
