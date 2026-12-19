// Phase 1C lead ranking: deterministic, explainable ordering of sourced openings
// for founder-reviewed employer outreach. No protected traits, no inferred data:
// every point comes from vacancy freshness, employer opening count, recorded
// contact evidence quality, and prior CRM state. Reasons stay visible in the UI.
export type RankableOpening = {
  posted_on: string | null;
  draft_id: string | null;
  lead_status: string | null;
};
export type RankableContact = {
  channel: string;
  email: string | null;
  verification: string;
  lead_status: string | null;
};

export function leadScore(
  opening: RankableOpening,
  employerOpenings: number,
  contacts: RankableContact[],
  today: string,
): { score: number; reasons: string[] } {
  let score = 0;
  const reasons: string[] = [];

  if (opening.posted_on) {
    const ageDays = Math.round((Date.parse(today) - Date.parse(opening.posted_on)) / 86400000);
    if (ageDays <= 7) { score += 30; reasons.push('Posted within 7 days'); }
    else if (ageDays <= 14) { score += 20; reasons.push('Posted within 14 days'); }
    else if (ageDays <= 30) { score += 10; reasons.push('Posted within 30 days'); }
  } else {
    reasons.push('Posting date unverified');
  }

  if (employerOpenings >= 5) { score += 15; reasons.push(`${employerOpenings} openings at this employer`); }
  else if (employerOpenings >= 2) { score += 8; reasons.push(`${employerOpenings} openings at this employer`); }

  const usable = contacts.filter(c => c.lead_status !== 'opted-out' && c.lead_status !== 'bounced');
  const verifiedEmail = usable.some(c => c.email && c.verification === 'verified');
  const recordedEmail = usable.some(c => c.email);
  const verifiedForm = usable.some(c => c.channel === 'contact-form' && c.verification === 'verified');
  if (verifiedEmail) { score += 40; reasons.push('Verified published contact'); }
  else if (recordedEmail) { score += 15; reasons.push('Contact recorded, needs verification'); }
  else if (verifiedForm) { score += 10; reasons.push('Official contact form only'); }
  else reasons.push('No contact recorded yet');

  if (opening.lead_status === 'replied') { score += 20; reasons.push('Employer replied before'); }
  else if (opening.lead_status === 'contacted') { score -= 10; reasons.push('Already contacted'); }
  if (opening.draft_id) { score -= 15; reasons.push('Introduction already drafted'); }

  return { score, reasons };
}
