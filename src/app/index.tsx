import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Link } from 'expo-router';
import React from 'react';
import { Platform, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Card, LinkButton, Logo, Pill, SectionTitle } from '../components/ui';
import { colors, displayFont, gradients } from '../theme';

const matchFactors: [string, number][] = [['Skills and required capabilities', 35], ['Location and work mode', 25], ['Salary compatibility', 20], ['Experience fit', 15], ['Job freshness', 5]];

export default function HomeScreen() {
  const { width } = useWindowDimensions(); const desktop = width >= 960;
  return <SafeAreaView style={styles.safe}><ScrollView contentContainerStyle={styles.page}>
    <View style={styles.header}><Logo />{desktop && <View style={styles.headerLinks}><Link href={{ pathname: '/login', params: { role: 'candidate' } }} style={styles.headerLink}>For candidates</Link><Link href={{ pathname: '/login', params: { role: 'employer' } }} style={styles.headerLink}>For employers</Link><Link href={{ pathname: '/login', params: { role: 'admin' } }} style={styles.headerLink}>Admin sign in</Link>{Platform.OS === 'web' && <Link href="/download" style={styles.headerLink}>Get the app</Link>}</View>}<LinkButton label="Sign in" href="/login" variant="secondary" /></View>
    <LinearGradient colors={gradients.dark} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.hero, !desktop && styles.heroMobile]}>
      <View style={styles.heroGlowOne} /><View style={styles.heroGlowTwo} />
      <View style={styles.heroCopy}><Pill tone="saffron">Verified jobs in Mumbai, Navi Mumbai, Thane & Pune</Pill><Text style={[styles.heroTitle, !desktop && styles.heroTitleMobile]}>Stop chasing jobs. Let the right work find you.</Text><Text style={styles.heroText}>KaamSetu connects skilled people with verified employers using transparent salaries, consent-first profiles, and match scores that explain themselves.</Text>
        <View style={styles.actions}><LinkButton label="I’m looking for work" href={{ pathname: '/login', params: { role: 'candidate' } }} variant="gold" /><LinkButton label="I’m hiring" href={{ pathname: '/login', params: { role: 'employer' } }} variant="secondary" /></View>
        {Platform.OS === 'web' && <Link href="/download" asChild><Pressable accessibilityRole="link" accessibilityLabel="Download the Android app" style={styles.appLink}><Ionicons name="logo-android" size={20} color="#FFFFFF" /><Text style={styles.appLinkText}>Download the Android app (free)</Text><Ionicons name="arrow-forward" size={16} color="#FFFFFF" /></Pressable></Link>}
        <View style={styles.trustRow}><View style={styles.trustItem}><Ionicons name="shield-checkmark" size={18} color={colors.saffron} /><Text style={styles.trustText}>Verified employers</Text></View><View style={styles.trustItem}><Ionicons name="eye-off" size={18} color={colors.saffron} /><Text style={styles.trustText}>Contact details stay private</Text></View><View style={styles.trustItem}><Ionicons name="cash-outline" size={18} color={colors.saffron} /><Text style={styles.trustText}>Candidates are never charged</Text></View></View>
      </View>
      <View style={styles.matchPanel}><LinearGradient colors={gradients.brass} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.panelAccent} /><Text style={styles.panelLabel}>How a match score works</Text><Text style={styles.jobTitle}>Five factors, shown in plain language</Text>
        <View style={styles.reasonBox}>{matchFactors.map(([label, weight]) => <View key={label} style={styles.reason}><Text style={styles.reasonText}>{label}</Text><Text style={styles.reasonWeight}>{weight}%</Text></View>)}</View>
        <Text style={styles.safeCopy}>Scores never use your name, photo, gender, religion, caste, age, marital status or disability. You decide whether to apply. Nothing is sent automatically.</Text>
      </View>
    </LinearGradient>
    <View style={styles.section}><SectionTitle eyebrow="One marketplace, two directions" title="Candidates and companies meet in the middle" description="Candidates apply to suitable jobs. Verified employers invite interested candidates without seeing private details first." />
      <View style={[styles.featureGrid, !desktop && styles.stack]}>
        <Feature icon="person" title="For candidates" text="Upload once, confirm your details, see salary-compatible jobs, and track every response. Free for candidates — always." href={{ pathname: '/login', params: { role: 'candidate' } }} label="Create candidate account" />
        <Feature icon="business" title="For employers" text="Publish salary-visible roles, review matched applicants, and invite consenting candidates. No upfront charge; success fee only on hire, agreed in writing first." href={{ pathname: '/login', params: { role: 'employer' } }} label="Create employer account" tone="saffron" />
        <Feature icon="sparkles" title="Matching with guardrails" text="Every score lists its reasons. Scores help people decide; nothing is applied or rejected automatically." label="Explainable by design" tone="coral" />
      </View>
    </View>
    <LinearGradient colors={gradients.dark} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.cta}><View style={styles.ctaCopy}><Text style={styles.ctaTitle}>A better first step for every job search.</Text><Text style={styles.ctaText}>Create your secure candidate account to view jobs and manage applications.</Text></View><LinkButton label="Create candidate account" href={{ pathname: '/login', params: { role: 'candidate' } }} variant="gold" /></LinearGradient>
    <View style={styles.footerRow}><Text style={styles.footer}>KaamSetu by Aarvya Global Ventures LLP · Jobs in Mumbai, Navi Mumbai, Thane & Pune</Text><Link href="/privacy" style={styles.footerLink}>Privacy</Link><Link href="/terms" style={styles.footerLink}>Terms</Link><Link href="/support" style={styles.footerLink}>Support</Link>{Platform.OS === 'web' && <Link href="/download" style={styles.footerLink}>Download app</Link>}</View>
  </ScrollView></SafeAreaView>;
}

function Feature({ icon, title, text, href, label, tone = 'teal' }: { icon: keyof typeof Ionicons.glyphMap; title: string; text: string; href?: React.ComponentProps<typeof Link>['href']; label: string; tone?: 'teal' | 'saffron' | 'coral' }) {
  const bg = tone === 'saffron' ? colors.saffronPale : tone === 'coral' ? '#FCE2DA' : colors.tealPale;
  const fg = tone === 'saffron' ? '#8A5B00' : tone === 'coral' ? colors.coral : colors.teal;
  const content = <><View style={[styles.featureIcon, { backgroundColor: bg }]}><Ionicons name={icon} size={23} color={fg} /></View><Text style={styles.featureTitle}>{title}</Text><Text style={styles.featureText}>{text}</Text><View style={styles.inlineLink}><Text style={styles.inlineLinkText}>{label}</Text><Ionicons name={href ? 'arrow-forward' : 'shield-checkmark'} size={16} color={colors.teal} /></View></>;
  return <Card style={styles.featureCard}>{href ? <Link href={href} asChild><Pressable style={styles.featureInner}>{content}</Pressable></Link> : content}</Card>;
}

const styles = StyleSheet.create({
  appLink: { flexDirection: 'row', alignItems: 'center', gap: 9, alignSelf: 'flex-start', paddingVertical: 10, paddingHorizontal: 16, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)', backgroundColor: 'rgba(255,255,255,0.08)' }, appLinkText: { color: '#FFFFFF', fontWeight: '800', fontSize: 14 },
  footerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 18, justifyContent: 'center', alignItems: 'center', paddingTop: 24 }, footerLink: { color: colors.teal, fontWeight: '800', fontSize: 13 },
  safe: { flex: 1, backgroundColor: colors.cream }, page: { paddingHorizontal: 16, paddingBottom: 32, maxWidth: 1280, width: '100%', alignSelf: 'center' },
  header: { minHeight: 90, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 18 }, headerLinks: { flexDirection: 'row', gap: 30, flex: 1, justifyContent: 'center' }, headerLink: { color: colors.inkSoft, fontWeight: '700' },
  hero: { minHeight: 590, borderRadius: 32, padding: 54, flexDirection: 'row', alignItems: 'center', gap: 46, overflow: 'hidden', borderWidth: 1, borderColor: '#40534D' }, heroMobile: { padding: 20, paddingVertical: 32, flexDirection: 'column', alignItems: 'stretch', gap: 30 },
  heroGlowOne: { position: 'absolute', width: 420, height: 420, borderRadius: 210, borderWidth: 1, borderColor: 'rgba(233,199,140,0.30)', right: -80, top: -150 }, heroGlowTwo: { position: 'absolute', width: 345, height: 345, borderRadius: 173, borderWidth: 1, borderColor: 'rgba(233,199,140,0.24)', right: -44, top: -114 },
  heroCopy: { flex: 1, gap: 22, zIndex: 1 }, heroTitle: { color: '#FFFFFF', fontFamily: displayFont, fontSize: 60, lineHeight: 65, letterSpacing: -2.1, fontWeight: '700', maxWidth: 680 }, heroTitleMobile: { fontSize: 40, lineHeight: 45, letterSpacing: -1.2 }, heroText: { color: '#E0E5E8', fontSize: 17, lineHeight: 27, maxWidth: 620 },
  actions: { flexDirection: 'row', gap: 12, flexWrap: 'wrap' }, trustRow: { flexDirection: 'row', gap: 20, flexWrap: 'wrap' }, trustItem: { flexDirection: 'row', gap: 7, alignItems: 'center' }, trustText: { color: '#D9DEEA', fontSize: 13, fontWeight: '700' },
  matchPanel: { flex: 0.75, minWidth: 0, maxWidth: 480, backgroundColor: colors.surface, borderRadius: 22, padding: 22, paddingTop: 27, gap: 12, overflow: 'hidden', zIndex: 2 }, panelAccent: { position: 'absolute', left: 0, right: 0, top: 0, height: 3 },
  panelLabel: { color: colors.teal, fontSize: 12, textTransform: 'uppercase', letterSpacing: 1.4, fontWeight: '800' }, jobTitle: { color: colors.ink, fontFamily: displayFont, fontSize: 27, lineHeight: 32, fontWeight: '700' },
  reasonBox: { marginVertical: 4, borderTopWidth: 1, borderTopColor: colors.line }, reason: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: colors.line }, reasonText: { color: colors.inkSoft, flex: 1, fontSize: 14, lineHeight: 20 }, reasonWeight: { color: colors.tealDark, fontWeight: '800', fontVariant: ['tabular-nums'] }, safeCopy: { color: colors.inkSoft, fontSize: 12, lineHeight: 18 },
  section: { paddingVertical: 86, gap: 36 }, featureGrid: { flexDirection: 'row', gap: 18 }, stack: { flexDirection: 'column' }, featureCard: { flex: 1, gap: 14, minHeight: 260, borderColor: '#ECEEF5' }, featureInner: { flex: 1, gap: 14 }, featureIcon: { width: 52, height: 52, borderRadius: 17, alignItems: 'center', justifyContent: 'center' }, featureTitle: { color: colors.ink, fontSize: 21, fontWeight: '900', letterSpacing: -0.4 }, featureText: { color: colors.inkSoft, lineHeight: 24, flex: 1 }, inlineLink: { flexDirection: 'row', alignItems: 'center', gap: 7 }, inlineLinkText: { color: colors.teal, fontWeight: '900', fontSize: 13 },
  cta: { borderRadius: 26, padding: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 20, flexWrap: 'wrap', overflow: 'hidden' }, ctaCopy: { gap: 7, flex: 1, minWidth: 210 }, ctaTitle: { color: '#fff', fontFamily: displayFont, fontSize: 30, fontWeight: '700', letterSpacing: -0.6 }, ctaText: { color: '#E0E5E8', lineHeight: 22 }, footer: { color: colors.inkSoft, textAlign: 'center', fontSize: 12 },
});
