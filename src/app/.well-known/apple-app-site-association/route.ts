import { NextResponse } from 'next/server'
import { APP_BUNDLE_ID, IMPACT_BUNDLE_ID } from '@/lib/app/apns'

// Tells iPhones which www.lumiosports.com links open in one of our apps when it is
// installed (Apple fetches this file; it must not redirect). Without the app, the same
// links open in Safari exactly as before.
//   Lumio Tennis Coach: /app, /portal, lesson and group answers, a coach's portal.
//   Lumio Impact:       an org's portal, /impact/<slug>. Nothing else: not the demo, not
//                       the public sign-up page a venue poster's QR opens
//                       (/impact/<slug>/join), not the website editor or the manifest,
//                       and not the app's own support page (/impact-app/support), which
//                       Apple and people without an account must reach in Safari.
//                       A new page under /impact/ must be excluded here too: a test
//                       checks every page folder under src/app/impact.
// The two lists never overlap, so a link only ever belongs to one app.
//
// Needs APPLE_TEAM_ID (or APNS_TEAM_ID) on the server; until then: not found.

// Read at request time, so setting the team ID needs no rebuild.
export const dynamic = 'force-dynamic'

export function GET() {
  const team = process.env.APPLE_TEAM_ID || process.env.APNS_TEAM_ID
  if (!team || !/^[A-Z0-9]{10}$/.test(team)) return new NextResponse('Not found', { status: 404 })
  const body = {
    applinks: {
      details: [{
        appIDs: [`${team}.${APP_BUNDLE_ID}`],
        components: [
          { '/': '/app', comment: 'The app start' },
          { '/': '/app/*' },
          { '/': '/portal', comment: 'A family’s own page' },
          { '/': '/portal/*' },
          { '/': '/lesson/*', comment: 'I’ll be there / can’t make it, from the reminder' },
          { '/': '/group/*', comment: 'Coming this week?' },
          { '/': '/slot/*', comment: 'A free slot offered' },
          { '/': '/tennis/coach/*', comment: 'A coach’s portal' },
        ],
      }, {
        appIDs: [`${team}.${IMPACT_BUNDLE_ID}`],
        components: [
          { '/': '/impact-app', exclude: true, comment: 'The app’s support page stays on the web' },
          { '/': '/impact-app/*', exclude: true },
          { '/': '/impact', exclude: true, comment: 'Not an org' },
          { '/': '/impact/', exclude: true },
          { '/': '/impact/demo', exclude: true, comment: 'The demo stays on the web' },
          { '/': '/impact/demo/*', exclude: true },
          { '/': '/impact/*/join', exclude: true, comment: 'Public sign-up from a venue poster' },
          { '/': '/impact/*/join/*', exclude: true },
          { '/': '/impact/*/editor', exclude: true, comment: 'The website editor' },
          { '/': '/impact/*/editor/*', exclude: true },
          { '/': '/impact/*/manifest.webmanifest', exclude: true },
          { '/': '/impact/*', comment: 'An org’s portal' },
        ],
      }],
    },
  }
  return NextResponse.json(body, { headers: { 'Cache-Control': 'public, max-age=3600' } })
}
