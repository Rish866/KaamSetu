import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Banner, Chips, Field, Row } from '../components/kit';
import { Card, Logo, PrimaryButton } from '../components/ui';
import { supabase } from '../lib/supabase';
import { colors } from '../theme';

// Employer listing permission (migration 202612140001). The founder sends this private link from Zoho to the
// employer's published business address. The employer checks the job details, names who gives permission, and
// confirms or declines. Nothing is published until the employer confirms AND the KaamSetu team approves.
type Details = { company?: string; legal_name?: string; title?: string; city?: string; locality?: string; salary_min?: number; salary_max?: number;
  salary_period?: string; shift?: string; work_mode?: string; employment_type?: string; vacancies?: number; fill_by?: string; skills?: string[]; description?: string };
type Listing = { status: string; expires_at: string; contact: string; company: string; details: Details; cities: string[]; personal_domain?: boolean; verify_email?: string | null };

const modes = [{ id: 'onsite', label: 'On-site' }, { id: 'hybrid', label: 'Hybrid' }, { id: 'remote', label: 'Remote' }];
const types = [{ id: 'full_time', label: 'Full-time' }, { id: 'part_time', label: 'Part-time' }, { id: 'contract', label: 'Contract' }, { id: 'internship', label: 'Internship' }];
const periods = [{ id: 'monthly', label: 'Per month' }, { id: 'annual', label: 'Per year' }];
const done: Record<string, string> = {
  confirmed: 'Thank you. Your answers are recorded.',
  published: 'This job is published on KaamSetu. Check your email for the invitation to manage it.',
  declined: 'Thank you for letting us know. Nothing will be published.',
  withheld: 'This listing is no longer open for confirmation.',
  expired: 'This link has expired. Reply to our email and we will send a new one.',
};

async function call(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('listing-confirm', { body });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const j = ctx && typeof ctx.json === 'function' ? await ctx.json().catch(() => null) : null;
    throw new Error((j as { error?: string } | null)?.error ?? 'Something went wrong. Please try again in a few minutes.');
  }
  return data as Record<string, unknown>;
}

export default function ConfirmListing() {
  const { t } = useLocalSearchParams<{ t?: string }>();
  const token = typeof t === 'string' ? t : '';
  const [listing, setListing] = useState<Listing | null>(null);
  const [error, setError] = useState<string | null>(token ? null : 'This link is not valid. Please use the full link from our email.');
  const [f, setF] = useState<Record<string, string>>({});
  const [who, setWho] = useState({ name: '', designation: '', work_email: '' });
  const [permission, setPermission] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState(''); const [stop, setStop] = useState(false);
  const [busy, setBusy] = useState(false); const [result, setResult] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    call({ action: 'view', token }).then((r) => {
      const l = r.listing as Listing; setListing(l);
      const d = l.details;
      setF({ company: d.company ?? l.company ?? '', legal_name: d.legal_name ?? '', title: d.title ?? '', city: d.city ?? '', locality: d.locality ?? '',
        salary_min: d.salary_min ? String(d.salary_min) : '', salary_max: d.salary_max ? String(d.salary_max) : '', salary_period: d.salary_period ?? 'monthly',
        shift: d.shift ?? '', work_mode: d.work_mode ?? 'onsite', employment_type: d.employment_type ?? 'full_time', vacancies: String(d.vacancies ?? 1),
        fill_by: d.fill_by ?? '', skills: (d.skills ?? []).join(', '), description: d.description ?? '' });
      setWho((w) => ({ ...w, work_email: l.contact }));
    }, (e: Error) => setError(e.message));
  }, [token]);

  const set = (k: string) => (v: string) => setF({ ...f, [k]: v });
  async function send(body: Record<string, unknown>) {
    setBusy(true); setError(null);
    try { const r = await call({ action: 'submit', token, ...body }); setResult(String(r.status)); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  const confirm = () => send({ decision: 'confirm', permission, ...who, details: { ...f, skills: (f.skills ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    salary_min: f.salary_min, salary_max: f.salary_max, vacancies: f.vacancies } });
  const status = result ?? (listing && listing.status !== 'awaiting' ? listing.status : null);

  return <SafeAreaView style={styles.safe}><ScrollView contentContainerStyle={styles.page}>
    <View style={styles.head}><Logo /><PrimaryButton label="Home" variant="ghost" onPress={() => router.replace('/')} /></View>
    <Card style={{ gap: 14, padding: 24 }}>
      <Text accessibilityRole="header" style={styles.title}>Confirm your job listing</Text>
      {error && <Banner tone="error">{error}</Banner>}
      {!listing && !error && <Text style={styles.p}>Loading…</Text>}
      {status && <Banner tone={status === 'confirmed' || status === 'published' ? 'success' : 'info'}>{done[status] ?? 'This listing has been answered.'}</Banner>}
      {status === 'confirmed' && (listing?.verify_email || who.work_email) && <View style={{ gap: 8 }}>
        <Text style={styles.h}>Next: verify your work email</Text>
        <Text style={styles.p}>This link shows that you received our email, not who you are. To finish, {listing?.verify_email || who.work_email} signs in to a free KaamSetu employer account
          (or creates one and confirms the email we send), then presses “Yes, I gave this permission” on the home page. The KaamSetu team then reviews and publishes the job.</Text>
        <PrimaryButton label="Sign in or create an employer account" icon="log-in-outline" onPress={() => router.push('/login?role=employer')} />
      </View>}
      {listing && !status && <>
        <Text style={styles.p}>KaamSetu would like to publish this opening for {listing.company}. Please check every detail, change anything that is not right,
          and confirm. Nothing is published until you confirm and our team approves it. This link was sent to {listing.contact} and works until {new Date(listing.expires_at).toLocaleDateString('en-IN')}.</Text>
        {!declining ? <>
          <Text style={styles.h}>Company</Text>
          <Row><Field label="Company name" value={f.company} onChangeText={set('company')} />
            <Field label="Registered business name" value={f.legal_name} onChangeText={set('legal_name')} placeholder="As on GST or company registration" /></Row>
          <Text style={styles.h}>Job</Text>
          <Field label="Job title" value={f.title} onChangeText={set('title')} />
          <Chips label="City" options={listing.cities.map((c) => ({ id: c, label: c }))} selected={[f.city]} onToggle={set('city')} />
          <Field label="Area (optional)" value={f.locality} onChangeText={set('locality')} placeholder="For example Taloja MIDC" />
          <Row><Field label="Minimum salary (₹)" value={f.salary_min} onChangeText={set('salary_min')} keyboardType="number-pad" />
            <Field label="Maximum salary (₹)" value={f.salary_max} onChangeText={set('salary_max')} keyboardType="number-pad" /></Row>
          <Chips label="Salary is" options={periods} selected={[f.salary_period]} onToggle={set('salary_period')} />
          <Field label="Shift and working hours" value={f.shift} onChangeText={set('shift')} placeholder="Day shift, 9:00 to 18:00, Monday to Saturday" />
          <Chips label="Work mode" options={modes} selected={[f.work_mode]} onToggle={set('work_mode')} />
          <Chips label="Employment type" options={types} selected={[f.employment_type]} onToggle={set('employment_type')} />
          <Row><Field label="Vacancies" value={f.vacancies} onChangeText={set('vacancies')} keyboardType="number-pad" />
            <Field label="Hire by (YYYY-MM-DD)" value={f.fill_by} onChangeText={set('fill_by')} /></Row>
          <Field label="Skills (comma separated, optional)" value={f.skills} onChangeText={set('skills')} />
          <Field label="Job description" value={f.description} onChangeText={set('description')} multiline maxLength={4000} />
          <Text style={styles.h}>Who is giving permission</Text>
          <Row><Field label="Your name" value={who.name} onChangeText={(name) => setWho({ ...who, name })} />
            <Field label="Your designation" value={who.designation} onChangeText={(designation) => setWho({ ...who, designation })} /></Row>
          <Field label="Your work email" value={who.work_email} onChangeText={(work_email) => setWho({ ...who, work_email })} autoCapitalize="none" keyboardType="email-address"
            hint={listing.personal_domain ? `Must be ${listing.contact}, the address we wrote to.` : `Must be your own address at ${listing.contact.split('@')[1]}. You will verify it by signing in to KaamSetu.`} />
          <Chips options={[{ id: 'yes', label: 'I am authorised to hire for this company and I allow KaamSetu to publish this job with these details' }]}
            selected={permission ? ['yes'] : []} onToggle={() => setPermission(!permission)} />
          <Text style={styles.small}>Job posts and employer accounts are free during the KaamSetu pilot. KaamSetu never charges candidates.</Text>
          <Row><PrimaryButton label={busy ? 'Sending…' : 'Confirm and give permission'} icon="checkmark" disabled={busy || !permission} onPress={confirm} />
            <PrimaryButton label="We are not hiring for this" variant="ghost" onPress={() => setDeclining(true)} /></Row>
        </> : <>
          <Field label="Reason (optional)" value={reason} onChangeText={setReason} maxLength={300} />
          <Chips options={[{ id: 'stop', label: 'Please do not contact us again' }]} selected={stop ? ['stop'] : []} onToggle={() => setStop(!stop)} />
          <Row><PrimaryButton label={busy ? 'Sending…' : 'Decline'} variant="secondary" disabled={busy} onPress={() => send({ decision: 'decline', reason, stop })} />
            <PrimaryButton label="Back" variant="ghost" onPress={() => setDeclining(false)} /></Row>
        </>}
      </>}
    </Card>
  </ScrollView></SafeAreaView>;
}

const styles = StyleSheet.create({ safe: { flex: 1, backgroundColor: colors.cream }, page: { width: '100%', maxWidth: 780, alignSelf: 'center', padding: 22, gap: 20 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, title: { color: colors.ink, fontSize: 28, fontWeight: '900' },
  h: { color: colors.ink, fontSize: 17, fontWeight: '800', marginTop: 6 }, p: { color: colors.inkSoft, fontSize: 15, lineHeight: 23 }, small: { color: colors.inkSoft, fontSize: 13 } });
