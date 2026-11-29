// An org's own automation wording, written into its automation rows (config.templates).
// Dry run by default: prints each email as written. It never switches an automation on or
// off: a new row is created OFF, an existing row keeps its switch.
//
//   node scripts/impact-automations-wording.mjs ten-project            # dry run
//   node scripts/impact-automations-wording.mjs ten-project --apply    # write it
//
// Placeholders are filled from the org's records when each email goes out (see
// src/lib/impact/automations.ts): a part in [brackets] is left out when its detail isn't
// known, and any other line whose detail isn't known is left out whole. Facts in the
// wording itself come from the org's own settings ("Why come?" list).

import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'

try {
  const env = readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
  for (const line of env.split('\n')) { const m = line.match(/^([A-Z0-9_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^"|"$/g, '') }
} catch { /* ignore */ }

// Ten Project: Harry's newsletter style. Capital subjects ending 🎾, short and warm.
export const WORDING = {
  'ten-project': {
    welcome: {
      instant: { subject: 'WELCOME TO THE TEN PROJECT FAMILY! 🎾', body: 'Hi {first_name},\n\nWelcome to Ten Project! We’re so happy you’ve joined us.\n\nYour sessions are at {venue}[, {venue_town}].\nEvery {session_day}[, {time}].\nYour first one is {next_date}.\n\nWhy families love it:\n{why_come}\n\nGot a question? Just reply to this email. See you on court!' },
      day1: { subject: 'YOUR FIRST SESSION 🎾', body: 'Hi {first_name},\n\nJust a quick one before your first session!\n\nWhere: {venue}[, {venue_town}]\nWhen: {next_date}[, {time}]\n\nCan’t make it, or got a question? Just reply to this email.\n\nSee you on court!' },
      day7: { subject: 'HOW’S IT GOING? 🎾', body: 'Hi {first_name},\n\nYou’ve been part of Ten Project for a week now, and we’d love to hear how you’re getting on!\n\nJust hit reply and let us know.\n\nYour next session: {next_date}[, {time}], at {venue}\n\nSee you on court!' },
    },
    session_reminder: { main: { subject: 'SEE YOU TOMORROW AT {venue:upper}! 🎾', body: 'Hi {first_name},\n\nIt’s tennis time tomorrow!\n\n{date}[, {time}]\n{venue}[, {venue_town}]\n\nSee you there!' } },
    missed_you: { main: { subject: 'WE MISSED YOU! 🎾', body: 'Hi {first_name},\n\nWe missed you at {venue} for the last two sessions. We hope everything’s OK!\n\nYour next session is {next_date}[, {time}]. We’d love to see you back on court.\n\nIf something’s making it tricky to come, just reply and let us know.' } },
    pack_issued: { main: { subject: 'YOUR WELCOME PACK 🎾', body: 'Hi {first_name},\n\nGreat news! Your family has been given {item} from your Ten Project welcome pack.\n\nAny questions about it? Just reply to this email.' } },
    booklet_nudge: { main: { subject: 'WEEK {week}: {booklet_title:upper} 🎾', body: 'Hi {first_name},\n\nIt’s week {week}: {booklet_title}!\n\nYour challenge to try at home this week: {home_task}\n\nHave fun, and see you at the next session!' } },
    programme_week: { main: { subject: 'WEEK {week} AT {school:upper}: {booklet_title:upper} 🎾', body: 'Hi {first_name},\n\nIt’s week {week} of Ten Project at {school}! This week: {booklet_title}.\n{focus}\n\nTry at home: {home_task}\n\nTop tip: {top_tip}\n\nDid you know? {did_you_know}\n\nSee you at the next session!' } },
  },
}

const isMain = import.meta.url === `file://${process.argv[1]}`
if (isMain) {
  const [slug, flag] = process.argv.slice(2)
  const apply = flag === '--apply'
  const set = WORDING[slug]
  if (!set) { console.error(`Usage: node scripts/impact-automations-wording.mjs <${Object.keys(WORDING).join('|')}> [--apply]`); process.exit(2) }
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
  const { data: org } = await db.from('impact_orgs').select('hq_id').eq('slug', slug).single()
  const { data: rows } = await db.from('impact_automations').select('id, kind, enabled, config').eq('hq_id', org.hq_id)
  console.log(apply ? 'APPLYING' : 'DRY RUN (nothing changed; add --apply)')
  for (const [kind, templates] of Object.entries(set)) {
    const row = rows.find(r => r.kind === kind)
    console.log(`  ${kind}: ${row ? `update its wording (switch stays ${row.enabled ? 'ON' : 'OFF'})` : 'create it, OFF, with this wording'}`)
    if (!apply) continue
    const config = { ...(row?.config ?? {}), templates }
    const { error } = row
      ? await db.from('impact_automations').update({ config, updated_at: new Date().toISOString() }).eq('id', row.id)
      : await db.from('impact_automations').insert({ hq_id: org.hq_id, kind, enabled: false, config })
    if (error) { console.error(`  ${kind}:`, error.message); process.exit(1) }
  }
  console.log(apply ? 'Done.' : '')
}
