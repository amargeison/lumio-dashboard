# Lumio Impact — iPhone app (v1.0) build spec

Written 10 Dec 2026. Founder member: Ten Project (`/impact/ten-project`).
Modelled on the native Lumio Tennis Coach app (`native/LumioCoach`, App Store 2.0).

## Decisions already made (Arron, 10 Dec 2026)

- **One Lumio app for every organisation.** It is listed as "Lumio Impact". After sign-in it
  shows the organisation's own name, logo and colours (Ten Project first). It is not a
  Ten Project-only listing.
- **Three sides in v1:** families/parents, coaches (and volunteers), HQ/office staff.
- **Apple account:** Arron's own team, `5UD3D95Y4M`, the same as Tennis Coach.
- **Build style:** the same as Tennis Coach 2.0 — SwiftUI for the main screens, the website
  in a signed-in sheet for everything else.

## Decisions after step 1 (Arron, 10 Dec 2026)

1. **Volunteers:** they have no login on the web today. `impact_members` roles are coach,
   parent, school, admin, website, hq — there is no volunteer role, and on a live portal the
   volunteer view (and its QR check-in) is HQ's. So, following the web, the app has no
   volunteer side. A volunteer who should use the app is invited as a coach. Coaches get
   QR check-in in the app: the database already lets a coach check families in at the
   venues they run (`impact_family_checkin`, migration 237).
2. **Lumio admin logins do not see orgs in the app.** `who` leaves out any org reached only
   as an admin and every route refuses an admin session. Admin stays on the web.
3. **Push for three events only:** a new message to that person, a session reminder the day
   before, a session cancelled or changed. No newsletters, no marketing. Families only if
   `opt_in_app` is ticked.
4. **Support page:** `/impact-app/support` (not `/impact/support`, which would take the slug
   "support" away from every org).
5. **Component queries moved into `src/lib/impact/`** with no change in behaviour, as their
   own commit before the routes (done: `weekend-actions.ts`, `thread-actions.ts`, and three
   functions in `member-actions.ts`).
6. **Push migration written, not applied** (`250_push_devices_app.sql`). It lives on the
   `impact-push` branch with the code that needs it, not on dev. See "Push" below.

## Proposed, to confirm before building

- Folder: `native-impact/` next to `native/` (XcodeGen `project.yml`, project not committed).
- Bundle id: `com.lumiosports.impact`. Display name: "Lumio Impact". Version 1.0, build 1.
- iPhone only, iOS 17+, portrait, en-GB (same as LumioCoach).
- Code is **copied** from `native/LumioCoach` (Core, Shared, Auth, Web, App/Push), not shared
  through a package, so Tennis Coach cannot be broken by Impact work.
- User agent suffix: `LumioImpactApp/<version> Native` (the website's `isNativeApp()` knows it).
- Support page: a new `/impact-app/support` page (Apple needs a support URL).
- Things to change in the copied Swift code: Keychain service (`com.lumiosports.impact`),
  `Config.support`, the user agent, the org header (`x-impact-hq`, not `x-lumio-academy`),
  `slowPaths`, the sign-in and no-access wording, the demo button (`/impact/demo`), and the
  web sheet's fallback page (`/app` is Tennis Coach's).

## What exists today (checked in the repo)

- Web portal: `/impact/[slug]` → `src/app/impact/[slug]/page.tsx`, which renders the shared
  views in `src/app/tenproject/[slug]/_components/` through `ImpactDataProvider`.
  `/impact/demo` is the demo; any other slug is live.
- Who gets in: `src/lib/impact/portal-access.ts` (`resolvePortal`) and
  `src/lib/impact/members.ts`. Roles: `admin`, `hq`, `coach`, `parent`, `school`, `website`.
  A person can hold two roles at one org; order is admin, hq, coach, parent, school, website.
- Sign-in codes for members: `src/lib/impact/member-auth.ts`. Invites still waiting to be
  accepted are not members yet: the app says "open the invite email first" (invite links,
  `/sports-login?invite=…`, stay on the web).
- Parent screens on the web: `ParentApp.tsx` (This Week, Progress, Booklet, Sessions,
  Messages, Family), `ParentWeekend.tsx`, `ParentBooklet.tsx`, `FamilyCheckIn.tsx`, `QrCode.tsx`.
- Coach / volunteer screens: `RegisterViews.tsx` (`CoachView`, `TenorView`), `CoachMessages.tsx`.
- HQ screens: `HQView.tsx` and the tabs beside it (Insights, Schools, Families, Comms, …).
- Native plumbing already on the server for Tennis Coach: `src/app/api/app/v1/auth/{start,verify,refresh}`,
  `src/app/api/app/v1/web-session`, `src/app/api/app/push`, `src/lib/app/native-auth.ts`,
  `src/lib/app/apns.ts`, `src/lib/app/push.ts`, and the Bearer-to-cookie bridge in `src/middleware.ts`.
- Per-org icon and logo: `/api/impact/icon/[slug]/[size]`, `/api/impact/logo/[slug]`.
- **No per-org colours exist.** Every Impact portal draws in the same dark `#1B1B21`, red
  `#D7262C` and paper `#F7F5F2`; the app does too. A colours setting, if wanted later, goes
  in `impact_orgs.settings` (JSON): no migration.
- **How the portal reads data:** in the browser, straight from Supabase as the signed-in
  person (RLS and the `impact_*` RPCs). The app's routes do the same on the server with
  the bridged session, through the same functions.

## Native screens in v1

Everything not listed opens the website in the signed-in sheet.

| Side | Native | Website in a sheet |
| --- | --- | --- |
| Family | This Week; Sessions (weekend venue, "coming / can't make it"); check-in QR; Messages; Family details and consents | Booklet, Progress and stickers, videos |
| Coach | Today's session; one-tap register; weekend register with QR scan-in and live count; Messages (read-only: HQ replies from its Inbox) | Resources, skill taps, CPD |
| HQ / office | Overview tiles; outstanding registers; Inbox (read and reply); People look-up (families, coaches) | Insights, Schools, Newsletters, Automations, Equipment, Settings, Website editor, Import |

A person with two roles gets a switcher, as a coach-and-parent does in Tennis Coach.
School and website-editor logins: v1 opens their web page in the sheet (no native side).
Volunteers: no side of their own (see decision 1).

## Server work (step 2)

All under `src/app/api/app/v1/impact/`. Bearer token plus `X-Lumio-App: 1`, as the coach
routes. **The org is named with `x-impact-hq: <hq id>`**, the header the website's
`/api/impact/*` routes already read (`org-scope.ts`), so the app can call those unchanged.
Every route goes through `impactContext(side)` (`src/lib/app/impact-context.ts`): the
web portal's own decision (`resolvePortal`), narrowed to the route's side by `appGate`
(`src/lib/impact/app-access.ts`) — never wider. The database client reads as the
signed-in person, so RLS applies exactly as on the website. Screens are shaped in
`src/lib/impact/app-views.ts`. **No new tables; one new column** (push, below).

| Route | Side | Reuses |
| --- | --- | --- |
| `GET who` | any | `impact_orgs` + own `impact_members` (RLS), `appOrgs`, `brandFor`, `moduleOn`, `iconVersion` |
| `GET family/week` | parent | `loadParentHome`, `loadPacks().booklet`, `familyWeek` |
| `GET family/sessions` | parent | `loadParentWeekend`, `loadVenueChoices` (weekend-actions) |
| `POST family/attend` | parent | `setParentIntent` (date must be one of the next dates) |
| `POST family/here` | parent | `sayWereHere` (only while the session is open) |
| `GET family/messages` | parent | `loadParentMessages` |
| `POST family/messages/reply` | parent | `parentReply` (`impact_parent_reply`) |
| `GET/POST family/details` | parent | `loadParentHome`, `loadParentConsents`, `saveParentDetails`, `optsBackIn`; no privacy policy → data consent can be withdrawn, not newly given (as the web) |
| `GET coach/today` | coach | `loadCoachHome`, `coachRows`, `buildCohorts` |
| `POST coach/register` | coach | `markAttendance` |
| `GET coach/weekend` | coach | `loadWeekendVenues` + session-time dates (as `LiveWeekendSessions`) |
| `GET/POST coach/weekend/register` | coach | `loadWeekendRegister`, `loadVenuePlace`, `weekendMark` |
| `GET coach/weekend/child` | coach | `registerChildDetails` (logged by the database) |
| `POST coach/weekend/walk-in` | coach | `weekendWalkIn` |
| `GET/POST coach/checkin` | coach | `checkIn`, `weekendDay` (community-actions); refused when QR check-in is off |
| `GET coach/messages` | coach | `loadCoachThreads`, `loadCoachThreadMessages`, `loadCoachHome` (names) |
| `GET hq/overview` | hq | `loadHqData` → `HQ_STATS`, `outstandingRegisters` |
| `GET hq/registers` | hq | the same |
| `GET hq/people` | hq | `loadHqData` rows: families (no erased ones) and coaches, contact details only |
| `GET/POST hq/inbox` | hq | `inboxMessages`, `inboxThreads`, `markThreadRead` |
| `POST hq/inbox/reply` | hq | `/api/impact/message/send`, unchanged (it checks the org again itself) |

Sign-in: **fixed in step 2.** `auth/start` and `auth/verify` sent every invited member's
code under `sport: 'coach'`; `send-otp` only accepts an Impact member's under `'impact'`,
so an Impact member was told "code sent" and no email came. Both now pass the member's
sport on (`memberSport`, `native-auth.ts`), as the website's sign-in does.

Universal links: the association file now has a second entry for
`5UD3D95Y4M.com.lumiosports.impact` with `/impact/*`, excluding `/impact/demo`, the public
sign-up page (`/impact/*/join`), the editor and the manifest. No path belongs to both apps.

### Push

- APNs sends to a token only under its own app's bundle id (the topic), and
  `lumio_push_devices` had no way to say which app a token is from. Migration
  **`250_push_devices_app.sql`** adds `app text not null default 'coach'` (`'coach' | 'impact'`)
  and two indexes. Existing rows stay Tennis Coach's. No RLS change.
- The push code (topic per app, `app` on registration, Impact events) and migration 250
  itself live on the **`impact-push` branch, not on dev**, because the code reads and writes
  the new column; the two ship together. Order:
  1. apply migration 250 to Supabase;
  2. merge `impact-push` into dev;
  3. deploy as usual.
  Deploying that code before step 1 would break Tennis Coach's push registrations.
- Events (families only with `opt_in_app`; never newsletters or marketing):
  - a new message: HQ → family (`/api/impact/message/send`, direct messages only, not
    campaigns); family → HQ (the app's reply route notifies the org's HQ logins);
  - session reminder the day before: sent with the `session_reminder` automation's email,
    so only for orgs that have that automation on and sending switched on;
  - session cancelled or changed: a service message with reason "Cancellation" or "Venue
    or time change" (the way an org tells families today).

Not in step 2: `/impact-app/support` (step 7), invite acceptance in the app (stays on the web).

## Things only Arron can do (Apple)

1. Register the bundle id `com.lumiosports.impact` with Push Notifications and Associated Domains.
2. Create the App Store Connect app record "Lumio Impact" (UK only, like Tennis Coach).
3. Make the App Store provisioning profile available to Codemagic.
4. Supply a 1024×1024 app icon. None exists yet.

## Codemagic

Add a second workflow, `impact-ios-testflight`, to the root `codemagic.yaml`: a copy of
`ios-testflight` with `working_directory: native-impact`, the Impact bundle id, scheme and
project. Manual start only, upload to TestFlight only.

## Order of work

1. Read `native/LumioCoach` and the Impact files above; write back a short plan and any
   place this spec is wrong. **Stop for approval.**
2. Server routes plus tests. Commit to dev. **Stop.** (Nothing is live until it is deployed
   through the `deploy-lumio.yml` workflow; never `npm run golive` or a local build.)
3. `native-impact/` scaffold: sign-in, org brand, role routing, web sheet, push.
4. Family side. 5. Coach side. 6. HQ side.
7. Codemagic workflow, support page, App Store notes for review (demo login).

## Risks

- **App Review:** an app that is mostly web sheets can be rejected (guideline 4.2). The native
  list above is the minimum; do not cut it.
- **Review login:** Apple needs a working account. Use a member of a test org, not Ten Project's data.
- **Children's data:** the app shows children's names, schools and attendance. Privacy labels
  and the privacy page must say so; no tracking, no third-party analytics.
- **Website must go live first:** the app talks to www.lumiosports.com, so the new routes have
  to be deployed before any TestFlight build can sign in.
- **No Mac:** nothing can be compiled locally on Windows. Codemagic logs are the only compile
  feedback, so keep the first build small.
