# Optional accounts, lesson progress and lessons from Supabase: Spec

_Status: Ready to build · Last updated: 2026-12-18_

## Summary

Add a course of fixed lessons, loaded from a Supabase database, and keep a history of every exercise
the singer finishes, with lessons ticked off once every note was held in tune. Signing in is
**optional and never required**: without an account the trainer works exactly as today and keeps the
history on the device; with an account (emailed 6-digit code), the history, Ni and settings follow
the singer to any device.

## Goals and non-goals

**Goals**

- Anyone can open the trainer and use every feature except cross-device sync without signing in. No
  screen, button or prompt blocks on an account.
- Singers can see which lessons they've completed and their past attempts, on this device when signed
  out and on every device when signed in.
- Tasos can add or edit lessons in the Supabase dashboard without a code change or redeploy.
- The trainer keeps working when Supabase is unreachable, paused or not configured.

**Non-goals**

- Passwords, Google or Apple sign-in.
- An in-app lesson editor or admin screen (lessons are edited in the Supabase dashboard).
- Social features, leaderboards, teacher/student accounts, sharing results.
- Server code of our own: no Worker logic and no Edge Functions. The Cloudflare Worker stays
  assets-only.
- Analytics or tracking of any kind.
- Recording or uploading audio. Audio still never leaves the browser.

## Users and use cases

- **Casual singer (no account).** Opens the trainer, sets Ni, works through lessons or free practice.
  Their ticks and history stay on this browser.
- **Regular singer (account).** Practises on a laptop at home and an iPhone at church. Signs in once
  per device with an emailed code; progress, Ni and settings match on both.
- **Tasos (author).** Writes new lessons in the Supabase Table Editor and publishes them by ticking
  `published`. Singers see them on their next visit.

## Scope

**In scope (this build)**

- Supabase project, schema, row-level security, and a starter course of 12 lessons.
- Lesson catalogue fetched from Supabase, cached on the device, with a bundled fallback copy.
- Course list on the home screen, lesson mode in the trainer, lesson result on the summary.
- History of attempts (lessons and free practice), stored on the device, synced when signed in.
- Optional sign-in with an emailed 6-digit code, sign-out, delete account.
- Sync of Ni and settings for signed-in users.
- A daily keep-alive ping so the free Supabase project doesn't pause.

**Out of scope / later**

- **Custom SMTP (needed before opening sign-in to the public).** For now Supabase's built-in mailer
  sends the codes. It sends at most 2 emails an hour and only to members of the Supabase project's
  team, so only Tasos (and anyone he adds to the team) can sign in. See "Later: opening sign-in to
  everyone".
- CAPTCHA on the sign-in form (goes with custom SMTP).
- Locking lessons until earlier ones are done.
- Statistics and charts across attempts (the data is stored so these can come later).
- Multi-note neumes (Hyporroe etc.); the lesson format leaves room for them.

## Functional requirements

### Using the trainer without an account

- **FR-1** Every screen and feature that exists today, plus the course, lessons and history, works
  with no account. No action is gated behind signing in.
- **FR-2** The only sign-in entry points are a "Sign in to sync" link in the home screen's header, an
  Account section in Settings, and a one-line hint on the summary and history screens ("Saved on this
  device. Sign in to keep your progress on all your devices."). None of them is a pop-up. The summary
  hint has a "×" that hides it for good on this device (`bct.syncHint.dismissed`).
- **FR-3** When the app is built without Supabase settings (`VITE_SUPABASE_URL` or
  `VITE_SUPABASE_PUBLISHABLE_KEY` missing), all sign-in UI is hidden, the bundled lessons are used, and
  history is device-only. Tests and local dev work this way by default.

### Lessons

- **FR-4** A lesson is a fixed line of neumes, stored as an ordered list of neume ids, that always
  starts with an Ison on Ni. Lessons are grouped into ordered units.
- **FR-5** On start the app shows lessons immediately from the newest local copy (cached catalogue if
  present, else the bundled copy), then fetches the catalogue from Supabase in the background (5 s
  timeout). If the fetched catalogue differs, the course list redraws in place, keeping scroll
  position, and the cache is replaced. A failed fetch is silent: the cached or bundled copy stays.
- **FR-6** Only lessons with `published = true` in units with `published = true` are fetched.
- **FR-7** A lesson that uses a neume id this build doesn't know is shown greyed out with "Needs a
  newer version of the trainer. Reload the page." and can't be started. Other lessons are unaffected.
- **FR-8** The trainer's ladder range for a lesson is the lowest to highest degree the lesson
  reaches, always including Ni. The Set-Ni screen uses the same range when it was opened from a lesson.
- **FR-9** A lesson uses the singer's own settings (tuning, in-tune range, Flat Zo, feedback style,
  drone, note names). Free-practice-only settings (mode, length, range) don't apply to lessons.
- **FR-10** Free practice (today's random melody and scale up and down) stays, reached from a "Free
  practice" button on the home screen, and uses the existing settings.

### Completion and history

- **FR-11** An **attempt** is saved whenever an exercise (lesson or free practice) reaches the summary
  screen with at least one note held in tune. Attempts ended with no note held in tune are not saved.
- **FR-12** A lesson attempt is **completed** when every note was held in tune and none was skipped
  (the summary's "Well sung!" case). The summary shows "Lesson complete" with a tick, or "Not yet:
  hold every note in tune to complete this lesson" with "Try again".
- **FR-13** A lesson is **completed** for the singer once any attempt at it has been completed. It
  stays completed even if the lesson is later edited (completion is per lesson id, not per version).
- **FR-14** The course list shows a tick and the date of first completion on each completed lesson,
  a count per unit ("3 of 4"), and a primary "Continue" button that starts the first lesson, in
  course order, that isn't completed. When all are completed the button reads "Practise again" and
  starts lesson 1.
- **FR-15** The summary for a lesson shows "Next lesson" (primary) when there is a next lesson,
  "Try again", and "Back to the course".
- **FR-16** A History screen, reached from the home screen and from the summary, lists attempts
  newest first: date and time in the device's time zone, lesson title or "Free practice: Random
  melody / Scale", notes held in tune ("11/12"), average moria off, and a tick for completed lesson
  attempts. It shows the latest 50 with "Show more".
- **FR-17** Each attempt stores enough to redraw its summary later: the steps, per-note results, Ni,
  tuning, in-tune range and Flat Zo amount (see Data model). Tapping a history row opens that summary,
  read-only.

### Accounts

- **FR-18** Sign-in is a two-step form in a dialog: email, then "Send code"; then a 6-digit code
  field (`inputmode="numeric"`, `autocomplete="one-time-code"`), then "Sign in". The first sign-in
  with a new email creates the account; there is no separate sign-up.
- **FR-19** "Send a new code" is disabled for 60 seconds after each send, with a countdown.
- **FR-20** A session persists across visits until the singer signs out or it is revoked. Tokens
  refresh automatically.
- **FR-21** Signed in, the home screen header shows the email (truncated) and the Settings panel's
  Account section shows the email, "Sign out" and "Delete my account".
- **FR-22** **First sign-in on a device with history.** If the device holds attempts made while
  signed out, the singer is asked once: "Add the N exercises on this device to your account?"
  with "Add them" (primary) and "Keep them on this device only". "Add them" uploads them. "Keep" leaves
  them on the device, hidden while signed in and shown again after signing out.
- **FR-23** **Sign out** uploads anything not yet uploaded, then removes the account's attempts and
  sync state from the device and ends the session. Ni and settings stay on the device as they are. If
  some attempts can't be uploaded (offline), the singer is warned: "N exercises haven't been saved to
  your account yet. Sign out anyway?" Signing out anyway discards them.
- **FR-24** **Delete my account** asks for confirmation ("This deletes your account and all its
  saved exercises on every device. This can't be undone."), then deletes the user and all their rows
  on the server, and signs out on this device as in FR-23 without the upload step.
- **FR-25** Only one account is signed in per browser at a time.

### Sync (signed in only)

- **FR-26** Every attempt is written to the device first, then uploaded. Uploads are retried on app
  start, after each new attempt, when the browser comes back online, and on sign-in, until they
  succeed. Uploading the same attempt twice has no effect.
- **FR-27** Attempts from other devices are downloaded on sign-in (all of them) and on each app start
  and return to the tab after 10+ minutes away (only those uploaded since the last download).
- **FR-28** Ni and settings sync as two separate values. Each is stamped with the time it was last
  changed on the device. On sign-in and app start the app downloads the account's values: for each,
  the newer of the device's and the account's wins, and the loser is overwritten. Values saved before
  this feature have no stamp and lose to the account's. Changes while signed in upload straight away
  (debounced 2 s for settings).
- **FR-29** Sync never blocks the UI. A small status line in the Account section shows "All
  exercises saved to your account", "Saving N exercises…", or "Offline: N exercises waiting to be
  saved".

## User flows

### A. First visit, no account

1. Home shows the course (bundled or cached lessons, refreshed in the background), "Continue: Lesson
   1", "Free practice", and the header link "Sign in to sync".
2. Singer taps Continue, sets Ni (if not set), sings the lesson, sees the summary. The attempt is saved
   to the device. The summary shows the dismissible sync hint.
3. Back on home, lesson 1 has a tick.

### B. Signing in on a device that has history

1. Singer opens "Sign in to sync" and enters an email. "Send code".
   - Invalid email format: inline "Enter a valid email address."
   - Supabase rate limit (429): "Too many codes requested. Try again in a few minutes."
   - Email refused because the built-in mailer only emails team members (until custom SMTP): "Sign-in
     isn't open to everyone yet." (shown for the `email_address_not_authorized` error).
   - Offline/network error: "Can't reach the server. Check your connection and try again."
2. Code screen: "We emailed a 6-digit code to name@example.com." Singer types the code.
   - Wrong or expired code: "That code didn't work. Check it, or send a new code."
3. Signed in. The app downloads the account's attempts, Ni and settings and merges them (FR-27,
   FR-28).
4. If the device had signed-out attempts, the "Add the N exercises…" prompt appears (FR-22).
5. Course ticks and history now show the account's data.

### C. Second device

1. Singer signs in (as in B). Ni and settings from the account replace the device's defaults; the
   course shows their ticks.
2. "Continue" starts with the saved Ni ("Use my last Ni") without re-calibrating.

### D. Offline practice while signed in

1. Attempts save to the device; status shows "Offline: N exercises waiting to be saved".
2. When the browser is back online they upload; status returns to "All exercises saved…".

### E. Supabase down or paused

1. Catalogue fetch fails silently; cached or bundled lessons are shown.
2. Signed-in singers' attempts queue on the device and upload later.
3. Sign-in shows the network error from flow B.1.

### F. Sign out and delete account

As FR-23 and FR-24.

## Data model

### Supabase (Postgres)

All tables live in `public`, with row-level security enabled on every table.

**`units`**

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `text` PK | Stable slug, e.g. `ni-to-vou`. Never reused. |
| `position` | `int` not null, unique | Course order. |
| `title` | `text` not null | |
| `description` | `text` not null default `''` | One or two sentences. |
| `published` | `boolean` not null default `false` | |

**`lessons`**

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `text` PK | Stable slug, e.g. `ni-and-pa`. Never reused. |
| `unit_id` | `text` not null, FK → `units.id` `on delete restrict` | |
| `position` | `int` not null | Order within the unit. Unique with `unit_id`. |
| `title` | `text` not null | |
| `description` | `text` not null default `''` | What to listen for. |
| `steps` | `text[]` not null | Neume ids in order, e.g. `{ison,oligon,apostrophos}`. |
| `version` | `int` not null default `1` | Bumped by trigger when `steps` changes. |
| `published` | `boolean` not null default `false` | |
| `updated_at` | `timestamptz` not null default `now()` | Set by trigger. |

Constraints on `lessons.steps`:

- `cardinality(steps) between 2 and 64`
- `steps[1] = 'ison'` (every lesson starts with an Ison on Ni)
- `steps <@ array['ison','oligon','apostrophos']` (widened by a migration when new neumes ship in the
  app; this keeps the dashboard from accepting ids the app can't draw)

Lessons are never deleted once published: unpublish them instead (`on delete restrict` from
`attempts` enforces this).

**`attempts`**

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `uuid` PK | Made on the device (`crypto.randomUUID()`), so re-uploading is harmless. |
| `user_id` | `uuid` not null, FK → `auth.users.id` `on delete cascade` | |
| `kind` | `text` not null, check in (`lesson`, `random`, `scale`) | |
| `lesson_id` | `text` null, FK → `lessons.id` `on delete restrict` | Required when `kind = 'lesson'`, null otherwise (check). |
| `lesson_version` | `int` null | Version sung. |
| `started_at` | `timestamptz` not null | Device clock. |
| `finished_at` | `timestamptz` not null | Device clock. |
| `completed` | `boolean` not null | FR-12. Always false for free practice. |
| `notes_total` | `smallint` not null | |
| `notes_in_tune` | `smallint` not null | |
| `avg_abs_moria` | `real` null | Null when no note had readings. |
| `avg_lock_ms` | `int` null | |
| `ni_hz` | `real` not null, check 65–1100 | |
| `tuning` | `text` not null, check in (`byzantine`, `western`) | |
| `tolerance_moria` | `real` not null | |
| `flat_zo_moria` | `real` not null | 0 when off. |
| `steps` | `text[]` not null | The neume ids sung (free practice has no lesson to look them up from). |
| `results` | `jsonb` not null | Per note: `[{ "d": degree, "o": meanOffsetCents, "a": meanAbsCents, "t": timeToLockMs, "s": skipped }]`; NaN is stored as `null`. |
| `created_at` | `timestamptz` not null default `now()` | Server time; used as the download cursor. |

Indexes: `(user_id, created_at)`, `(user_id, finished_at desc)`, and a partial index
`(user_id, lesson_id) where completed`.

**`user_state`**

| Column | Type | Notes |
| --- | --- | --- |
| `user_id` | `uuid` PK, FK → `auth.users.id` `on delete cascade` | |
| `settings` | `jsonb` null | The `Settings` object as saved locally, plus `rev`. |
| `settings_changed_at` | `timestamptz` null | Device stamp from FR-28. |
| `ni_hz` | `real` null, check 65–1100 | |
| `ni_changed_at` | `timestamptz` null | |

**Row-level security**

| Table | `anon` | `authenticated` |
| --- | --- | --- |
| `units`, `lessons` | select where `published` | select where `published` |
| `attempts` | none | select and insert where `user_id = (select auth.uid())`; no update or delete |
| `user_state` | none | select, insert, update where `user_id = (select auth.uid())` |

Grants match the policies (revoke everything else from `anon` and `authenticated`). Writes to
`units` and `lessons` happen only in the dashboard or migrations.

**Function `delete_my_account()`**: `security definer`, `set search_path = ''`, executable by
`authenticated` only. Runs `delete from auth.users where id = auth.uid()`; the cascades remove the
user's attempts and state.

**Trigger on `lessons`**: before update, set `updated_at = now()` and, if `steps` changed,
`version = old.version + 1`.

### Device (localStorage)

Existing keys `bct.settings.v1` and `bct.ni.v1` are unchanged. New keys:

| Key | Contents |
| --- | --- |
| `bct.history.v1` | `{ attempts: LocalAttempt[] }`: each attempt as in the `attempts` table (camelCase), plus `owner: string \| null` (user id, or null for signed-out attempts) and `uploaded: boolean`. |
| `bct.catalogue.v1` | Last fetched catalogue: `{ fetchedAt, units: [...] }` with lessons nested. |
| `bct.sync.v1` | `{ userId, lastDownloadAt, settingsChangedAt, niChangedAt }`. The two `ChangedAt` stamps are kept even when signed out. |
| `bct.syncHint.dismissed` | `"1"` once the summary hint is dismissed. |

Attempts from free practice are capped at the newest 500 on the device; lesson attempts are never
trimmed (at about 1 KB each this stays well under browsers' 5 MB limit). If a write fails because
storage is full, the oldest free-practice attempts are dropped and the write retried once.

Supabase's own session is stored by supabase-js under its default key (`sb-<project-ref>-auth-token`).

## Interfaces

All calls go from the browser straight to Supabase over HTTPS with the project's **publishable key**
(`sb_publishable_…`). The legacy `anon` JWT key is not used (Supabase is retiring it in early 2027).

| Use | Call |
| --- | --- |
| Catalogue | `GET {url}/rest/v1/units?select=id,position,title,description,lessons(id,position,title,description,steps,version)&published=eq.true&lessons.published=eq.true&order=position&lessons.order=position` with headers `apikey` and `Authorization: Bearer <publishable key>`. Plain `fetch`, so supabase-js isn't loaded for signed-out visitors. |
| Send code | `supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } })` |
| Verify code | `supabase.auth.verifyOtp({ email, token, type: 'email' })` |
| Sign out | `supabase.auth.signOut({ scope: 'local' })` |
| Upload attempts | `from('attempts').upsert(rows, { onConflict: 'id', ignoreDuplicates: true })`, batches of 100. |
| Download attempts | `from('attempts').select('*').gt('created_at', lastDownloadAt).order('created_at').range(...)`, pages of 1,000. |
| Read / write Ni and settings | `from('user_state').select().maybeSingle()` / `.upsert({...})` |
| Delete account | `rpc('delete_my_account')` |
| Keep-alive | GitHub Actions daily cron: the catalogue `GET` with `limit=1`. |

**Loading supabase-js.** `@supabase/supabase-js` is imported dynamically only when the sign-in dialog
opens or a stored session key exists, so signed-out visitors don't download it.

**Supabase Auth settings** (dashboard, recorded in `supabase/config.toml` too):

- Email provider on; "Confirm email" on.
- Email templates "Magic link" and "Confirm signup" contain only the code (`{{ .Token }}`), no link,
  so a stray link can't open the trainer in the wrong browser (iPhone home-screen apps).
- Email OTP length 6; expiry 600 seconds.
- Site URL `https://tasos.ca/byzantine-chant/`.

## UI

- **Home (welcome) screen.**
  - Header: "Sign in to sync" link, or the signed-in email.
  - New **Course** section above the neume cards: units as headed groups, each lesson a row with
    title, one-line description, and a tick plus completion date when completed. "Continue: <lesson
    title>" primary button, "Free practice" secondary button, "History" link.
  - Loading: lessons always render from the cache or bundled copy, so there's no loading state. A
    small "Updated" fade shows when a fetch changes the list.
  - The existing Ni buttons move into the Continue / Free practice flow: tapping either goes to Set
    Ni if no Ni is saved, else straight to the trainer (with "Change Ni" available there, as today).
- **Trainer.** Unchanged, except a lesson title in the top bar ("Lesson 2.1: Meet Ga") and the
  ladder range from FR-8.
- **Summary.** Adds the lesson result line (FR-12), the buttons from FR-15, "History", and the
  dismissible sync hint for signed-out singers.
- **History screen.** List from FR-16. Empty state: "No exercises yet. Finished exercises show up
  here." Signed-out footer hint as FR-2.
- **Sign-in dialog.** Native `<dialog>`, two steps (email, code), errors inline under the field,
  "Use a different email" link on the code step. Focus moves to the field on each step; Escape
  closes it.
- **Settings panel, Account section.** Signed out: one sentence on what an account does and "Sign
  in". Signed in: email, sync status (FR-29), "Sign out", "Delete my account" (red, confirm dialog).
- **Privacy note** under the existing microphone note on the home screen: "Without an account, your
  progress stays in this browser. With an account, your email, Ni, settings and exercise results are
  stored with Supabase in Canada so they can sync. Audio is never recorded or uploaded."

## Architecture and tech stack

- **Front end:** the existing Vite + TypeScript vanilla app. New modules:
  - `src/lessons.ts`: types, `lessonToSteps(lesson)` (neume ids → `ExerciseStep[]` via `neumeById`
    and running degree), range from steps, validation, catalogue loading (cache → bundled → fetch).
  - `src/lessons.bundled.json`: the bundled catalogue snapshot.
  - `src/history.ts`: local attempt store (pure functions over a storage interface), attempt from a
    finished `Trainer`, completion queries.
  - `src/account/supabase.ts`: lazy client creation, config from env.
  - `src/account/auth.ts`: send/verify code, sign out, delete account, session state events.
  - `src/account/sync.ts`: upload queue, download, Ni/settings merge. The merge rules are pure
    functions so they can be unit-tested without Supabase.
  - `src/ui/courseList.ts`, `src/ui/historyView.ts`, `src/ui/signInDialog.ts`.
  - `src/settings.ts`: split `loadSettings` into `repairSettings(raw)` + storage read, so settings
    downloaded from the account go through the same repair; `saveSettings` / `saveNi` also stamp
    `settingsChangedAt` / `niChangedAt`.
  - `Screen` gains `{ name: 'train'; lesson?: Lesson }`, `{ name: 'history' }` and
    `{ name: 'summary'; trainer; lesson?; attempt? }`.
- **Backend:** Supabase (Postgres, Auth, auto-generated REST API), Free plan, region **Canada
  (Central), `ca-central-1`**. No custom server code.
- **Repo layout:** `supabase/` (Supabase CLI): `config.toml`, `migrations/<timestamp>_accounts.sql`
  (schema, RLS, trigger, function), `seed.sql` (starter course). `scripts/snapshot-lessons.mjs`
  fetches the published catalogue into `src/lessons.bundled.json` (`pnpm lessons:snapshot`).
- **Config:** `.env.example` lists `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Real
  values go in `.env.local` (git-ignored) and in the Cloudflare Workers Builds build variables. Both
  values are public by design; data is protected by RLS.
- **Deploy:** unchanged (Cloudflare Git integration builds `main`). Database migrations are applied
  with `npx supabase db push` from Tasos's Mac (or a Remote Control session there).
- **Keep-alive:** `.github/workflows/supabase-keepalive.yml`, daily at 09:00 UTC, also runnable by
  hand. Uses repository secrets for the URL and key.

## Non-functional requirements

- **Security**
  - RLS on every table; policies as in Data model, checked by tests (see Testing plan).
  - No secret key anywhere in the repo, the build or the browser.
  - All user-supplied text shown in the UI (email, lesson text from the DB) goes through `esc()`.
  - Supabase's session lives in localStorage on the `tasos.ca` origin, which other pages on
    `tasos.ca` share. Those are Tasos's own static pages; accepted.
- **Privacy:** stores only email, Ni, settings and exercise results. Data stays in Canada
  (`ca-central-1`). Delete account removes everything. No third-party scripts or analytics are added.
- **Performance:** first paint must not wait on the network; supabase-js is not in the initial
  bundle (check with `vite build` output: main chunk grows by under 10 KB gzipped).
- **Reliability:** the app is fully usable with Supabase unreachable (FR-5, flow E).
- **Accessibility:** dialogs trap focus and return it; status and errors use `aria-live`; ticks have
  text alternatives ("Completed on 18 Dec 2026"); all new controls work by keyboard.
- **Dates and times** show in the device's locale and time zone (`Intl.DateTimeFormat`); stored as
  UTC.

## Edge cases and error handling

- **Two devices finish attempts offline, then sync:** both upload; ids differ, so both appear. No
  conflict possible because attempts are insert-only.
- **Same attempt uploaded twice** (retry after a dropped response): `ignoreDuplicates` makes it a
  no-op.
- **Settings changed on two devices offline:** newest stamp wins as a whole object (per-field merge
  isn't worth it). Device clocks that are wrong can pick the wrong winner; accepted.
- **Ni set on device, account has an older Ni:** device wins and uploads.
- **Lesson edited after an attempt:** the attempt keeps its own `steps`, so history still redraws
  correctly; completion stays (FR-13).
- **Lesson unpublished:** it disappears from the course; its attempts still show in History, titled
  "Retired lesson".
- **Catalogue with an unknown neume:** FR-7.
- **Malformed catalogue response or cache:** each lesson is validated (non-empty steps, starts with
  `ison`, known ids, degree within −7…14); invalid ones are dropped and logged to the console; if
  nothing valid remains the bundled copy is used.
- **Session expired or revoked** (e.g. account deleted on another device): uploads fail with 401; the
  app signs out locally as in FR-23 (no upload step) and shows "You've been signed out." once.
- **Signed-out attempts and a different person signs in on the same device:** FR-22's prompt lets them
  keep the device's history out of their account.
- **localStorage unavailable** (private modes that block it): history and sync are off for the
  session; the trainer works as today; Account section says "Your browser isn't saving data for this
  site, so progress can't be kept."
- **Built-in mailer limits** (until custom SMTP): 2 emails an hour across the whole project, team
  members only; errors map to the messages in flow B.1.
- **Supabase free project paused** (no activity for 7 days despite the keep-alive): flow E; Tasos
  gets Supabase's email and restores it from the dashboard.
- **Attempt with zero notes held:** not saved (FR-11).

## Acceptance criteria

- [ ] With no Supabase env vars, `pnpm dev` shows the course from the bundled copy, saves history,
      and shows no sign-in UI.
- [ ] Signed out, finishing lesson 1 with every note in tune ticks it on the home screen after a
      reload; the attempt is in History.
- [ ] Skipping one note in a lesson saves the attempt but doesn't tick the lesson.
- [ ] No screen requires signing in; every existing flow (Set Ni, free practice, settings) still works
      exactly as before.
- [ ] Publishing a new lesson in the dashboard makes it appear on the next page load without a
      redeploy.
- [ ] Blocking the Supabase host in dev tools: the course still loads (cache or bundled), lessons
      play, and attempts save.
- [ ] Tasos can sign in with an emailed 6-digit code; a wrong code shows the error; "Send a new code"
      waits 60 seconds.
- [ ] Signing in on a device with signed-out history shows the "Add the N exercises" prompt; "Add
      them" makes them appear on a second signed-in device.
- [ ] Ni and settings changed on device A appear on device B after reload.
- [ ] Offline attempts upload when the connection returns.
- [ ] Signing out removes the account's history from the device; signed-out history kept with "Keep
      them on this device only" reappears.
- [ ] Delete my account removes the user and all their rows (checked in the dashboard).
- [ ] An `anon` request can't read `attempts` or `user_state`; user A can't read or write user B's
      rows (RLS tests pass).
- [ ] The initial JS bundle doesn't contain supabase-js.
- [ ] `pnpm lint`, `pnpm test` and `pnpm build` pass.

## Testing plan

- **Unit (Vitest):**
  - `lessonToSteps`, range calculation and validation, including unknown neumes and malformed input.
  - The starter course: each lesson's neumes produce exactly the note line listed in this spec.
  - History store: add, trim rule, completion per lesson, "next lesson", owner filtering, storage-full
    fallback.
  - Attempt building from a `Trainer` (completed vs skipped, NaN → null).
  - Sync merge rules: newest-wins for Ni and settings (including unstamped legacy values), attempt
    union by id, sign-out cleanup, the "Add them / Keep" choice.
  - Upload queue with a fake client: batching, retry, idempotency, 401 handling.
  - `repairSettings` on downloaded settings (bad values repaired as for local ones).
- **Database (Supabase CLI local stack, `npx supabase test db`, pgTAP):** RLS for each table as `anon`,
  user A and user B; `steps` constraints; version trigger; `delete_my_account` cascades.
- **Manual:**
  - Two real devices (Mac browser and iPhone, including a home-screen install) through flows B, C, D.
  - Sign-in error messages (wrong code, rate limit, non-team email).
  - Screen reader pass over the course list, sign-in dialog and history.

## Implementation plan

Each step leaves the app working and deployable.

0. **Tasos (one-off):** create the Supabase project in Canada (Central) on the Free plan and send the
   project URL and publishable key. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` to the
   Workers Builds build variables and as GitHub repository secrets (for the keep-alive).
1. **Lessons, bundled only.** `src/lessons.ts`, `src/lessons.bundled.json` with the starter course,
   course list on home, lesson mode in the trainer, lesson result and buttons on the summary. No
   network yet.
2. **Local history.** `src/history.ts`, saving attempts, ticks, "Continue", History screen.
3. **Supabase schema.** `supabase/` folder, migration, seed with the starter course, pgTAP tests,
   `db push`. Configure Auth settings and the code-only email templates.
4. **Catalogue from Supabase.** Background fetch, cache, `pnpm lessons:snapshot`, keep-alive workflow.
5. **Sign-in.** Lazy supabase-js, sign-in dialog, Account section, sign out, delete account.
6. **Sync.** Upload queue, downloads, "Add them / Keep" prompt, Ni and settings sync, status line.
7. **Polish and docs.** Privacy note, README sections (Supabase setup, env vars, editing lessons,
   snapshot script), acceptance checklist on real devices.

## Starter course

Note lines start on Ni; each later note is reached by one neume (Ison = same note, Olígon = up one,
Apóstrophos = down one). Commas mark the octave below Ni, an apostrophe the octave above.

| Unit | Lesson id | Title | Notes |
| --- | --- | --- | --- |
| 1. Ni, Pa and Vou | `ni-and-pa` | Ni and Pa | Ni Ni Pa Pa Ni Ni Pa Ni |
| | `up-to-vou` | Up to Vou | Ni Pa Vou Vou Pa Ni Pa Vou Pa Ni |
| | `around-pa` | Around Pa | Ni Pa Ni Pa Vou Pa Vou Vou Pa Ni Ni |
| 2. Ga and Di | `meet-ga` | Meet Ga (the small step) | Ni Pa Vou Ga Ga Vou Ga Vou Pa Ni |
| | `up-to-di` | Up to Di | Ni Pa Vou Ga Di Di Ga Vou Pa Ni |
| | `ni-to-di-phrases` | Phrases from Ni to Di | Ni Pa Vou Pa Vou Ga Di Ga Vou Ga Vou Pa Ni |
| 3. Up to upper Ni | `ke-and-zo` | Ke and Zo | Ni Pa Vou Ga Di Ke Di Ke Zo Ke Di Ga Vou Pa Ni |
| | `full-scale` | The full scale | Ni Pa Vou Ga Di Ke Zo Ni' Zo Ke Di Ga Vou Pa Ni |
| | `around-upper-ni` | Around upper Ni | Ni Pa Vou Ga Di Ke Zo Ni' Ni' Zo Ke Zo Ni' Zo Ke Di Ga Vou Pa Ni |
| 4. Below Ni | `down-to-zo` | Down to low Zo | Ni Zo, Ni Zo, Zo, Ni |
| | `down-to-di` | Down to low Di | Ni Zo, Ke, Di, Ke, Zo, Ni |
| | `across-ni` | Across Ni | Ni Pa Ni Zo, Ke, Zo, Ni Pa Vou Pa Ni |

Descriptions are one line each, written in step 1 (for example, "Vou to Ga is the smallest step in the
scale: listen for how close they sit."). Tasos reviews the course before step 3 seeds it.

## Later: opening sign-in to everyone

Before announcing accounts publicly:

1. Set up custom SMTP in Supabase (Authentication → SMTP) with a transactional provider sending from
   a `tasos.ca` address, and add its DNS records (SPF, DKIM) to the `tasos.ca` zone on Cloudflare.
2. Raise the auth email rate limit (e.g. 30 an hour) in Authentication → Rate Limits.
3. Turn on Supabase's CAPTCHA protection with Cloudflare Turnstile and add the widget to the email
   step of the sign-in dialog.
4. Remove the "Sign-in isn't open to everyone yet" message mapping.

## Decisions

| Decision | Choice | Who decided | Rationale |
| --- | --- | --- | --- |
| Login required? | Never; optional for sync only | Tasos | Vital that the tool works without an account. |
| History when signed out | On the device only | Tasos | |
| What a DB exercise is | Fixed lessons (neume lines) in an ordered course; random and scale stay as free practice | Tasos | "Completed" needs named lessons. |
| When a lesson is completed | Every note held in tune, none skipped | Tasos | Matches the summary's "Well sung!". |
| Sign-in method | Emailed 6-digit code | Tasos | No passwords; works in iPhone home-screen apps. |
| What syncs | History, Ni and settings | Tasos | Ni belongs to the voice, not the device. |
| Email sender | Supabase built-in for now; custom SMTP later | Tasos | Testing first; built-in only reaches team members. |
| Backend | Supabase, Free plan, `ca-central-1` | Tasos (Supabase) / default (region) | Canadian users' data stays in Canada. |
| API key | Publishable key, not legacy anon | default | Anon keys are being retired in early 2027. |
| Server code | None; browser talks to Supabase with RLS | default | Keeps the Worker assets-only. |
| Offline lessons | Cache plus bundled snapshot | default | App keeps working when Supabase is down or paused. |
| Lesson editing | Supabase dashboard; seed and migrations in repo | default | No admin UI to build. |
| Lessons locked in order? | No; "Continue" suggests the next | default | Less friction; easy to add later. |
| Free practice saved to history | Yes, kind `random`/`scale` | default | Useful history; capped at 500 per device. |
| Abandoned attempts | Saved if at least one note held | default | Keeps noise out of history. |
| Merging signed-out history on sign-in | Ask once: add or keep on device | default | Protects shared devices. |
| Sign-out | Upload, then clear the account's history from the device; keep Ni and settings | default | Shared-device privacy without losing a working setup. |
| Ni/settings conflicts | Newest change wins, per value | default | Simple and predictable. |
| Attempt ids | Made on the device (UUID) | default | Makes uploads idempotent. |
| supabase-js loading | Dynamic import only when needed | default | Signed-out visitors don't pay for it. |
| Account deletion | SQL `security definer` function | default | No Edge Function to deploy. |
| Pausing on the free plan | Daily GitHub Actions ping | default | Free projects pause after 7 quiet days. |
| CAPTCHA | Later, with custom SMTP | default | Built-in mailer already limits who can sign in. |

## Assumptions and open questions

None open. One dependency: step 0 needs Tasos to create the Supabase project and add the build
variables and repository secrets.
