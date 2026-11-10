# Making Visit booker multi-tenant

A plan for turning the one-ward, one-patient app into a free service that many families can use side by side, kept as cheap and as
simple to run as possible. Written 29 October 2026 and revised 1 November 2026 against the `multi-tenant` branch. **Status (7 November 2026): phase 1 is built**
(see "Phase 1 as built" at the end); phases 2 to 8 are not.

Prices are from memory and are approximate. Check the providers' current pricing pages before committing to any number.

## 1. The short version

- A **tenant** is one person being visited (one ward, one patient, one family). Everything they own is theirs alone: settings,
  accounts, bookings, blocks, games, leagues, Talk boards, pictures, visit pictures.
- **Accounts belong to a tenant.** There is no platform-wide users table. To sign in you give the **board label**, your **email** and
  your **password**. Someone who visits two boards has two separate accounts, one inside each tenant. Nothing links them.
- **Boards belong to the tenant of the account that created them.** A Talk board, game or league lives inside that tenant and can only
  involve that tenant's accounts. To take part, a person joins that tenant.
- **Isolation by construction, not by discipline.** Each tenant gets its own data file and its own folders. A request loads exactly one
  tenant and the rest of the code is only ever handed that tenant's data. A forgotten `WHERE tenant = ?` is impossible, because there is no
  shared table to forget it on.
- **The platform holds no personal data.** `platform.json` holds only the tenant registry and counters. A leak of it gives an attacker
  random ids and numbers.
- **Erasing a person from every board must still be possible.** Because accounts are per tenant, nobody can "delete my account" in one
  step. The plan includes a verified, platform-level **erase me everywhere** tool (section 4.5) and an operator version for requests that
  arrive by email. This is a legal requirement (section 9), so it is built in phase 3, not left for later.
- **Keep the architecture.** One Node process, no framework, no runtime dependencies, in-memory state, atomic file writes. The main
  change is "the global `db` becomes `T.db` for the tenant this request is about".
- **Stay on one small server at first** (1000 tenants is well within one 2 vCPU / 4 GB machine). High availability comes later as
  active/passive (one live server, one ready to take over), not active/active.
- **The real cost risk is SMS, not hosting.** Hosting for 1000 tenants is roughly the price of a takeaway a month. Text reminders to
  every visitor could be well over a thousand pounds a month. SMS needs caps from day one (section 8).
- **The real legal risk is the notes and photos.** Notes about a patient may count as health data under UK GDPR (section 9).

## 2. What is in the app today (and why it matters)

Findings from `server.js` (about 2,550 lines) and `public/index.html` (about 4,900 lines):

| Today | Consequence for multi-tenancy |
|---|---|
| One in-memory `db` object holds `config`, `bookings`, `blocks`, `users`, `games`, `talk`, leagues and the session `secret`, written whole to `data/db.json` | Everything is global. About 175 places read or write `db.*` (`config` 57, `users` 41, `bookings` 33, `games` 23, `talk` 10). That is the main refactor. |
| `db.config` is one site's settings (person name, location, hours, capacity, timezone, notice) | Becomes per tenant. Timezone must be per tenant too (the reminder scheduler uses it). |
| `db.users` is the account list, with `MASTER_ACCOUNT` as the one super admin and `u.admin` as a site-wide flag | Users move inside each tenant, with a role per account. `MASTER_ACCOUNT` becomes the platform operator (you), set in the environment, not an account in any tenant. |
| `db.secret` signs the session cookie and lives in `db.json` | The signing key comes from the environment, and each tenant's key is derived from it. No key sits in any data file or backup. |
| `accessToken()` / the `vc` cookie gate the whole site behind one shared code | Becomes a per-tenant join code or invite link. |
| `PICTURES_DIR` (about 148 MB of pictures, with thumbnails in `DATA_DIR/thumbs` and a `fs.watch` that syncs them) and `DATA_DIR/booking-photos` | Both kinds of picture are per tenant and handled identically: own folder, own thumbnails, own quota, own backups, deleted with the tenant. The global `PICTURES_DIR` and the folder watcher go away. |
| `save()` rewrites the whole file on every change and keeps one dated backup a day | Fine for one site, not for 1000 in one file. Becomes one small file per tenant. |
| Talk board and games keep live state in memory and push it over Server-Sent Events | Needs one process to own each tenant at a time. This is why active/active is not worth it (section 7). |
| SMS and email go out through one Vonage and one Resend account (`smsSend`, `mailLater`) | Stays one account each, but needs per-tenant caps and a global budget switch. |
| `purgeUser`, `userMetrics` and the delete sheet assume one database | `purgeUser` keeps working inside one tenant. A new cross-tenant erasure job calls it for every tenant that holds the person (section 4.5). |

## 3. Options considered

| Approach | Verdict |
|---|---|
| **A. One deployment per tenant** (own server and data each) | Rejected. 1000 servers at even $4 to $6 each is $4,000 to $6,000 a month and 1000 things to patch. |
| **B. One shared database, `tenant_id` column on every table** (Postgres or SQLite) | The standard SaaS answer, but one missed filter leaks PII across tenants, and it means rewriting every query in an app that has no database today. Too risky for this data. |
| **C. One data file per tenant, one shared process, one global users table** | Good isolation for data, but the users table (emails, hashes, phones for everyone) is a single file that exposes the whole platform if it leaks. Rejected. |
| **D. One data file per tenant, one shared process, accounts inside the tenant** | **Recommended.** Strong isolation, small change to the existing code, trivial per-tenant backup, export and deletion (copy or delete a folder), no new dependencies, and no file that holds everyone. The price is separate accounts per board and a purpose-built cross-tenant erasure tool. |
| **E. Move to SQLite or Postgres first, then tenants** | Not needed yet. Revisit if a single tenant's file gets large or you need active/active (section 7). Keep file access behind `T.dir` and a small storage helper so this stays possible. |

## 4. Target design

### 4.1 Storage layout and identity

```
DATA_DIR/
  platform.json              tenant registry, counters, erasure log (no personal data)
  tenants/
    <tenantId>/
      db.json                config, users (accounts), bookings, blocks, games, talk, leagues
      pictures/              this tenant's pictures (the old PICTURES_DIR)
      booking-photos/        visit pictures for this tenant only
      thumbs/                thumbnails for both of the above
      backups/               this tenant's daily copies
```

- `platform.json` holds: the `tenants` registry (id, slug, created, status, `nextReminderAt`, SMS and storage counters, last active), the
  platform settings and a minimal **erasure log**. It holds no names, emails, phone numbers, patient labels or passwords.
- Each tenant's `db.json` holds its own `users`: `{ id, email, name, phone, hash, tv, verified, blocked, role, joinedAt }`. Email only has to
  be unique **within the tenant**. Roles: `owner`, `helper`, `visitor`. The first account (the person who created the tenant) is the owner.
  The old site-wide `admin` flag becomes `owner` (and optionally `helper`); the Talk board's existing owner and helper concepts map onto
  the same roles.
- **Sign-in uses three things:** the board label, the email and the password. The label selects the tenant file, then the email and password
  are checked against that tenant's users only. Passwords are scrypt hashed as today.
- **Email verification does not change.** Sign-up sends a 6-digit code to the email, the person enters it, and only then can they sign in.
  Codes are single-use and expire, as now. The code is tied to the tenant and email it was sent for.
- **Sessions.** The cookie holds the account id and `tv` (the token version, bumped on password change to sign out other devices) and is
  signed with a key derived per tenant: `HMAC(master secret from the environment, tenantId)`. The cookie is scoped with
  `Path=/b/<slug>`, so a session for board A is not even sent to board B, and would fail verification there if it were.
- **Contact details** (email, phone) are visible only to the person themselves and to that tenant's owner and helpers, matching today's
  rule, narrowed to the tenant.
- **Platform operator** (you): `MASTER_ACCOUNT` becomes operator credentials set in the environment (an email, a scrypt hash and the same
  emailed code at sign-in). The operator console at `/operator` shows **metadata only**: tenant ids, sizes, SMS counts, status, errors. It
  never shows patient labels or content. To contact an owner (for abuse or an erasure follow-up) the console has a "message this owner"
  action; the server looks up the address inside the tenant and sends, and you never see it. If you ever need to look inside a tenant,
  make that a deliberate, logged action.

### 4.2 How a request finds its tenant

**Canonical address: `https://visits.example/b/<slug>/...`**, with a random slug.

- **Querystring entry is supported.** `https://visits.example/?b=<slug>` is accepted for links and QR codes and answered with a redirect
  to `/b/<slug>/`, so the path-scoped cookie always applies. A tenant may be named on the querystring; **an email or a password never is**.
  Credentials are only ever sent in a POST body.
- Add `Referrer-Policy: no-referrer` so the slug does not leak to other sites, and keep slugs out of logs where practical.
- **The sign-in form** shows three fields: board label (prefilled from the link, so most people never type it), email, password.
  A short, easy-to-type **join code** (for example `K7M3-92QF`) works as the label when someone has to type it by hand, and resolves to the
  same tenant. It is also what the owner reads out or prints.
- **The label is an address, not a secret.** Treat it as guessable. Return the same error for an unknown board and a wrong password, rate
  limit sign-in per IP, per tenant and per email, and keep today's lockouts.
- **The label is never the patient's name.** The address of a ward board is personal data, and a name in the sign-in form would let anyone
  test whether a person is in hospital. Slug and join code are random. There is no public directory and no search for a board.
- Unknown slug, no account and a wrong join code all give the same "not found" or "wrong details" answer.
- Server work: one `tenantFor(req)` parses the slug, loads the tenant and, for signed-in routes, resolves the account and role, producing a
  context `T`. Every tenant route is written as `route(T, user, req)`. Nothing below that point can reach another tenant.
- Client work: `parseRoute`, `routePath` and `APP_PATH` (already the single source of addresses) gain the slug prefix, and `api()` adds it.
  The existing history and Back/Forward rules stay exactly as they are. Old root URLs (`/`, `/admin`) redirect to the original ward, which
  becomes tenant number one (section 6).
- **Convenience instead of "My boards":** the browser remembers recently used boards (label only, in `localStorage`) and offers them on the
  sign-in page. That is per device and optional; bookmarks and invite links do the rest. Nothing on the server joins accounts together.

### 4.3 Creating a board and joining one

**Creating a board** (a page outside any tenant, at the platform root):

1. The person enters their email and a name for the board (the patient label, stored only inside the new tenant).
2. A 6-digit code is emailed. They enter it, set a password and their name.
3. The tenant is created with that account as `owner`. The owner gets the link, QR code and join code to share.

Abuse controls: rate limits per IP and per email, one new board per email per day, a global daily cap on new boards, the tenant stays
inactive until the code is entered, and an optional approval step you can switch on if you see abuse. There is no global account to hang a
"3 boards per person" limit on, so the controls are rate based and reviewable in the operator console.

**Joining a board:**

1. The visitor opens the owner's link or QR code (or types the join code).
2. They create an account **in that tenant** (email, name, password, code by email) and become a `visitor`.
3. The owner can block or remove anyone, promote a helper, and rotate the link and join code at any time (this replaces today's shared
   access token).

**Boards and ownership.** Talk boards, games and leagues are created by an account, so they belong to that account's tenant. Only that
tenant's accounts can be added to them or see them. There is no sharing between tenants; someone who wants to take part joins the tenant.
This is what makes the isolation test in section 5 meaningful, and it keeps the existing Talk board rules (only people added by the owner or
a helper can see it, everyone else gets "not found") unchanged.

### 4.4 Tenant lifecycle

| Action | What happens |
|---|---|
| Create | Self-service after the emailed code, with the abuse controls in 4.3. |
| Suspend | Operator or abuse control. Data kept, nobody can enter, reminders stop. |
| Owner leaves | A tenant must always have an owner. The last owner cannot delete their account inside the tenant until they hand over or delete the tenant. |
| Delete tenant | The owner types `DELETE`, a sheet shows real counts, a safety copy is taken, then the whole folder (data, pictures, visit pictures, thumbnails, backups) is removed. Same pattern as the existing destructive actions. |
| Delete account (one board) | An account can delete itself inside a tenant, using today's `purgeUser` rules ("Former member" stays on others' boards, saved backups scrubbed unless the person opts out). |
| Erase everywhere | The cross-tenant erasure described in 4.5. |
| Inactive tenant | Warn the owner by email after 12 months of no activity, then archive or delete. A free service needs this or it fills up with abandoned boards. |
| Export | A "Download my board" zip of the tenant folder, for the owner. Cheap to build and answers portability requests. |

### 4.5 Cross-tenant account erasure (required)

Because accounts live inside tenants, there is no single record to delete. The platform still has to be able to remove one person from every
board, for UK GDPR erasure requests (section 9), and to do it within a month. This is a required feature with its own tests, not an
afterthought.

**Self-service: "Erase me everywhere"** (a page at the platform root, linked from every sign-in page and from the privacy notice):

1. The person enters their email.
2. A 6-digit code is emailed to it. Entering the code proves they control the address; this is the same code mechanism as sign-up.
   (This is the only identity check, so it is also the only thing the erasure can rely on. Same-email accounts in every tenant are removed.)
3. The server scans every tenant for accounts with that email and shows a **summary with real numbers and no names**: "This will remove your
   account from 4 boards. You are the only owner of 1 of them, so that board will be deleted too (it holds 12 bookings and 3 pictures)."
4. They type `ERASE` to confirm. The sheet says exactly what is deleted and what stays ("Former member" on other people's messages).
5. The job runs in the background and the person gets a final email when it is done: boards removed from, boards deleted, finished at.

**Operator route** (for requests that arrive by email or post): the operator console has the same job. It must still be started by an emailed
code to the address concerned, or by the operator recording that identity was checked another way. The operator never needs to see who the
boards belong to.

**What the job does, per tenant that holds the email:**

- Calls the same `purgeUser` used for single-board deletion, so there is one erasure routine to keep correct. That removes the account,
  its bookings, pictures, game and league entries, and Talk board memberships, and leaves "Former member" on others' messages.
- Scrubs that tenant's saved backups (all of them, unless the retention period is short enough that the privacy notice says they expire; see
  section 9).
- If the person is the **only owner**, the tenant would be left without one. The summary in step 3 says so and the confirmation covers it.
  Choices, in order of preference: the person hands the board to another account first (the sheet offers this); otherwise the owner's
  account is erased and the tenant is deleted using the normal tenant deletion with a safety copy. Never leave an ownerless tenant behind.
- Takes the usual safety copy first, as for any destructive action (`safety-and-data.md`), unless the person chose to erase copies too.

**How it finds the tenants without a global index.** At 1000 small files, scanning every tenant's `users` for the email takes seconds, so
the job simply loads each tenant, checks, purges and unloads it. This is slower than an index, but it needs **no table of everyone's emails
anywhere**, which is the point of this design. If it ever becomes too slow, add an optional index of keyed hashes of emails (keyed with a
secret from the environment) pointing at tenant ids; that is a later optimisation, not a starting point. The job works in batches and survives
a restart: it records progress in `platform.json` so a half-finished erasure resumes.

**Evidence without personal data.** The erasure log in `platform.json` keeps, per request: a request id, the date, the number of boards
removed from and boards deleted, and the outcome. It contains **no email address**. It lets you show an auditor that the request was handled
without keeping the data you were asked to remove.

**Same mechanism, other rights.** A "Send me everything" request (access and portability) uses the same emailed code and the same scan to
collect a person's account data from every tenant into one download.

**What a single-board deletion does not do.** Deleting an account on one board leaves that person's accounts on other boards untouched. The
screen says so, and links to "Erase me everywhere".

**Tests** (`tests/erasure.test.js`): the same email in four tenants, plus a similar email and another person in each; run the job and check
that exactly the right accounts and their data are gone everywhere, including backups and pictures; that other people's data and "Former
member" messages remain; that a sole-owner tenant is handled as the sheet said; that a wrong or expired code erases nothing; that the log has
no email in it; that a job interrupted by a restart resumes; and that the signed-in state of the person in each board ends.

### 4.6 Storage inside the process

- Load a tenant's `db.json` on first request and keep it in an LRU map. Unload after about 30 minutes idle (write first). A tenant file is
  small, but 1000 loaded at once is the budget to watch (assume 1 to 5 MB each in memory).
- `save()` becomes `T.save()`: atomic temp-file rename for **that tenant only**, debounced as `saveSoon` is now. A daily backup copy per
  tenant, **kept 14 to 30 days and pruned** (today they are not pruned).
- Reminders: the scheduler must not load 1000 files every minute. Keep `nextReminderAt` per tenant in the `platform.json` registry; the
  scheduler wakes only the tenants that are due, and each is evaluated in **its own timezone**.
- Live state (Talk drafts, game rounds) stays in memory per tenant and is dropped when the tenant is unloaded and idle.
  Never unload a tenant with an open SSE connection or a running game round.
- Shared, read-only, in memory once: the word lists and dictionaries.

## 5. Security and cross-tenant protection

Defence in depth, in order of importance:

1. **Structural isolation** (the design above). A handler receives `T`, not `db`. Make the old global `db` unreachable by deleting it from
   scope once the refactor is done, so any leftover use is a crash in testing rather than a leak in production.
2. **No file holds everyone.** There is no users table across tenants and `platform.json` has no personal data. A stolen tenant file or
   backup exposes one board's people, not the platform. Backups should also be encrypted with a key kept away from them (section 10).
3. **Authorisation in one place.** `tenantFor()` is the only code that decides whether a caller may enter a tenant, and it returns the
   caller's role. Role checks (`T.can(user, 'manage')`) replace scattered `isAdmin` calls. The existing rule "never check `ADMIN_PASSWORD`
   directly" becomes "never check a role outside `T.can`".
4. **Per-tenant session keys and cookie paths** (4.1), so a cookie cannot cross boards even if the account ids matched.
5. **Identifiers.** Keep booking, game and board ids random and unguessable, but never rely on that. Every lookup is inside `T`.
6. **Files.** Both `pictures/` and `booking-photos/` are served only through a route that resolves `T` first, then a path built from
   `T.dir`, with the existing `path.basename` and extension checks. Thumbnails sit under the tenant folder. No static file serving of
   `tenants/`. Make thumbnails when a picture is uploaded or first requested, not with a folder watcher (1000 watchers is wasteful).
7. **Live streams.** SSE channels are keyed by tenant and board, and the subscribe call checks the account. Test that a connected stream for
   tenant A never receives an event from tenant B.
8. **Headers.** `HttpOnly`, `Secure`, `SameSite=Lax` cookies; a strict `Content-Security-Policy`, `X-Content-Type-Options` and
   `Referrer-Policy: no-referrer`. The app already builds the DOM with `h()` and text nodes (no `innerHTML` with user text), and the CSP makes
   that a hard guarantee. All tenants share one browser origin, which this protects.
9. **Secrets** out of tenant data: the master signing key, operator hash and API keys are in the environment, so a tenant export or backup
   never contains one.
10. **Encryption.** Disk and object storage encrypted at rest (DigitalOcean volumes and Spaces, or AWS EBS, EFS and S3 with default
    encryption), TLS everywhere. Application-level encryption of notes is possible later but adds key management; skip it at first.
11. **Operator access.** The operator console shows metadata only. Shell access to the server is the real exposure, so keep it to SSH keys
    only, no password logins, and few people. If an attacker gets code execution in the Node process, they can read every tenant file
    whatever the layout; the layout protects against leaked files, mistaken exposure and bugs, not against a full server takeover.
12. **Rate limits** per IP, per tenant and per email for sign-up, code requests, sign-in, joins, erasure and SMS.

**The test that proves it.** Add `tests/tenancy.test.js` that creates tenants A and B with data in every area (accounts, bookings, blocks,
games, leagues, Talk board, pictures, visit pictures), then, signed in as A's owner, as an A visitor, as a B account with the **same email
and password** as an A account, and signed out, calls **every route** with B's ids and expects "not found" or "forbidden", and checks that no
response body, SSE event or file contains B's data. Check that A's cookie is not accepted under B's path. Generate the route list from the
server's route table so a new route cannot be forgotten. Run it in `npm test`.

### Decisions to confirm

- `pictures/` is **per tenant** (decided), handled exactly like visit pictures. The open question is the size limit: today's folder is
  about 148 MB, and 1000 tenants at that size would be about 148 GB. Suggested: one quota per tenant covering both kinds of picture
  (200 MB), resized on upload (section 8).
- **Boards belong to the tenant of the account that created them** (decided). A person on two boards has two accounts.
- **Email verification by 6-digit code is unchanged** (decided), now per tenant, plus the code on "Erase me everywhere".
- **Sole owner being erased: the board is deleted after a warning** (decided, 4.5), unless they hand it over first. A 30-day hold for someone
  else to claim it was rejected because there is no way to prove who should have it.
- **Migration signs everyone out once** (decided), because the cookie path and signing key change (section 6).
- **Board creation uses rate limits by IP and email, plus an optional approval step** (decided), not a per-person limit, because there is no
  global account to count against (4.3).
- **After any restore, erasures newer than the backup are re-run** (decided), using the erasure log (section 10).
- **Separate accounts per board mean a few more verification emails** (accepted, section 7.4).
- Should a bare visitor see who else has booked? Today `showNames` is a per-site setting; it stays per tenant.

## 6. Migration of the existing site

1. Take a manual copy of `data/` first (outside the app).
2. On first start with the new code, a one-off migration splits `data/db.json` into `platform.json` (a registry with one tenant) and
   `tenants/<id>/db.json` (everything else, including the existing users), moves `pictures`, `booking-photos`, `thumbs` and `backups` under
   the tenant, and keeps the old file as `db.json.pre-multitenant`. The old session `secret` is not copied into the tenant; see step 4.
3. The original ward becomes tenant 1, with the current admin accounts as owners and the current users as its accounts. The old
   `MASTER_ACCOUNT` becomes the operator, set in the environment. If that email is also an account in the ward, it stays an owner there.
4. Existing bookmarks (`/`, `/admin`, `/talk...`) redirect to `/b/<slug>/...`. Because the cookie path and signing key change, **everyone is
   signed out once**; say so on the first page after the upgrade and in the Help.
5. Test it the way `safety-and-data.md` asks: write data, kill hard, start the new version on the same folder, check everything is there.

## 7. Hosting, cost and high availability

### 7.1 How big is "1000 tenants"?

Small. A visiting app is busiest on weekday afternoons and evenings. Even with 5% of tenants active at once and a few Talk boards open,
that is tens of requests a second at most, and a few hundred open SSE connections, which one Node process handles easily. Face tracking runs
in the visitor's browser, so it costs the server nothing. **One 2 vCPU / 4 GB machine is enough for 1000 tenants.** Storage is the thing that
grows, and it grows through pictures.

### 7.2 Why active/passive, not active/active

Talk boards and games keep their live state in one process's memory and push it with SSE. Two live servers would each need to know about
the other's state, which means a shared database, a message bus and sticky routing. That is exactly the complexity you want to avoid.
**One live server, one ready to take over** gives you recovery in a few minutes and keeps the code unchanged. For a free visiting service, a
brief outage during a rare failover is the right trade. If you ever need more than one live server, pin each tenant to one server by
a hash of its id (still no shared state) rather than rewriting for a shared database. Per-tenant files make that easy.

### 7.3 Two sensible shapes

**Option 1: stay on DigitalOcean (cheapest and simplest now)**

- One Droplet (about $24 a month for 4 GB), Caddy for automatic TLS, the app under systemd or Docker, a block volume for `DATA_DIR`.
- Pictures (both kinds) and backups go to **Spaces** (S3-compatible, about $5 a month including 250 GB). Picture storage is what grows, so the
  per-tenant quota in section 8 is what keeps this at one Spaces subscription.
- Nightly (and optionally write-behind on save) copies of each changed tenant folder to Spaces. A cold standby Droplet (or just a snapshot
  you can restore) rebuilds from Spaces on demand.
- **Honest limitation:** DigitalOcean has one data centre in London (LON1) and does not expose availability zones. A second Droplet protects
  against a failed host, not against a data centre outage.
- Roughly $30 to $45 a month all in, plus a $6 standby if you want it always running.

**Option 2: AWS London (eu-west-2), the real two-AZ answer**

- **One EC2 instance (t4g.small, about $12 a month) in an Auto Scaling group of size 1 spread across two AZs**, with **EFS** (multi-AZ
  shared file system, about $0.30 per GB-month, so cents for a few GB of data) mounted at `DATA_DIR`. If the instance or its AZ fails, the
  group starts a replacement in the other AZ, it mounts the same EFS and carries on. Caddy on the instance handles TLS.
- Keep one **Elastic IP** and let the instance's start-up script re-attach it, which avoids paying for a load balancer (about $17 a month
  or more). Expect a few minutes of downtime on failover.
- Pictures can stay on EFS at first, or move to S3 later (cheapest per GB). Nightly backup to S3 with a lifecycle rule to expire old copies.
- Email through **SES** is much cheaper than Resend at volume (about $0.10 per 1000). The code already talks to a configurable URL, so this is a
  small adapter.
- Roughly $25 to $45 a month for the whole HA setup. This is **close to the DigitalOcean price and gives real two-AZ resilience**, which is
  the strongest reason to consider AWS. The cost is more things to learn (IAM, VPC, security groups, an ASG launch template). Write the
  whole thing as a short script or Terraform file once, and keep it in the repo.

**Other providers.** Hetzner is cheaper still and reliable, but offers data centres rather than AZs and has fewer managed services (a
reasonable fallback if cost ever matters more than resilience). GCP, Azure and OCI offer nothing here that is cheaper or simpler for this
shape of app, and Oracle's free tier has a history of reclaiming idle accounts, which is not what you want for people's data.
**Not recommended for this app:** Kubernetes, ECS or Fargate, Lambda, managed Postgres, Redis, queues or a CDN. Each adds cost and
maintenance without solving a problem you have.

**Recommendation.** Build the multi-tenant code first (it is independent of the host). Launch on DigitalOcean with Spaces backups.
If and when the two-AZ requirement becomes real, move to Option 2; because the data is plain folders, the move is "copy the folder, change
the mount". Do not design for it now beyond keeping all file access behind `T.dir` and a small storage helper.

### 7.4 Rough monthly running cost at about 1000 tenants

Assumes about 30 visits a month per tenant, which is a guess. Replace with your real figures once you have a few weeks of data.

| Item | DigitalOcean | AWS London |
|---|---|---|
| Server | about $24 | about $12 |
| Storage and backups | about $5 | about $2 to $10 |
| IP and DNS | included | about $4 |
| TLS | free (Caddy) | free (Caddy) |
| Email, about 100k a month | Resend paid plan, roughly $20 to $90 depending on tier | SES, about $10 |
| Monitoring | free tier (for example UptimeRobot) | free tier or CloudWatch basics |
| **Subtotal without SMS** | **about $50 to $120** | **about $30 to $40** |
| SMS, if every visitor were texted | **over £1,000** | same |

Email volume matters: three emails per visit (confirmation, reminder, owner notice) at 1000 tenants is about 100,000 a month, and per-tenant
sign-up codes add to it because people verify once per board. Check Resend's current free and paid limits, including its daily cap, against
that. SES, or any provider that bills per thousand, is the cheap lever if it is too high.

## 8. Cost controls (the part that protects your wallet)

- **SMS is off by default.** Email reminders are the default for everyone. A tenant owner turns SMS on, and only for UK mobiles (as today).
- **A monthly SMS allowance per tenant** (for example 30), shown to the owner as "texts left this month". When it runs out, reminders fall
  back to email and the owner is told. You can raise a tenant's allowance by hand, or by donation.
- **A global monthly SMS budget** with a kill switch in the operator console. Alert you by email at 50%, 80% and 100%.
- **Fraud and abuse.** SMS pumping (attackers triggering texts to premium numbers) is real. Keep UK-only numbers, require a verified
  account, rate-limit per IP, per account and per tenant, and never send an SMS to an unverified user. Sign-up and code requests are
  rate-limited the same way, because each one sends an email.
- **Storage caps.** Resize pictures on upload (make `sharp` a normal dependency for the multi-tenant build, or resize in the browser
  before upload, which keeps it dependency-free). Cap all pictures per tenant (the `pictures/` folder and visit pictures share one quota,
  for example 200 MB) and show the owner how much is used. Give visit pictures a retention period after the visit date, say 90 days,
  with a warning.
- **Free alternative to SMS:** Web Push notifications cost nothing per message and work on Android and on iPhones where the app is added to
  the Home Screen. Worth a later look, not part of this change.
- **Donations.** Put a plain "this is free; if it helps you, here is how to chip in" link on the sign-in page and let the operator console
  show the running cost, so people see why SMS has limits. No payments are handled in the app (a link to a donation page is enough, which
  keeps this out of payment-compliance territory).

## 9. Privacy and legal (UK GDPR)

I am not a lawyer; confirm these with the ICO guidance or an adviser before launch.

- **Special category data.** Notes about a person's visit or condition, and the identity of someone in hospital, may be health data.
  That needs a stricter basis and clear explanation. Stating that notes should be kept factual and minimal, and offering a switch to
  turn notes off per tenant, reduces the risk.
- **Who is the controller?** You run the service, so you are very likely a controller for the accounts and the platform. Tenant owners are
  also making choices about their own visitors. Write this down in a plain-English privacy notice and short terms for tenant owners.
- **Data protection fee.** Check whether you must pay the ICO fee or qualify for an exemption.
- **Processors.** DigitalOcean (or AWS), Resend (or SES) and Vonage process data on your behalf. Accept their data-processing terms, and
  list them in the privacy notice. Check where each stores data.
- **Rights.** Access and portability (board export, and "send me everything" across boards), correction (already editable), and **erasure**,
  which must work for one board and for **every board at once** (section 4.5), within one month of a verified request. Keep the "Erase me
  everywhere" page linked from the privacy notice and the sign-in page, and a contact address for anyone who cannot use it.
- **Backups and erasure.** Per-tenant backup folders and a short retention (14 to 30 days, stated in the notice) make "delete means gone" true
  within a known time. The erasure job scrubs a tenant's backups when it can, and the notice states the longest a copy can survive.
- **Children and vulnerable people.** Do not collect more than a name, email and optional phone. Photos of a patient are sensitive: keep the
  existing rule that only people in that tenant can see them, and add a one-line reminder at upload.
- **Breach plan.** Write down the three steps (contain, assess, tell the ICO within 72 hours if required, tell affected people) and where the
  contact list is. A leak is now limited to one board at a time, which should be stated in the plan.
- **Logs.** Do not log email addresses, phone numbers, messages or notes. The existing `redact()` helper is the model. The erasure log holds
  no email.

## 10. Operations (kept low-maintenance)

- **Monitoring:** a free external uptime check on a `/healthz` route (add one), email alert to you. Log errors to a file with rotation.
- **Backups:** nightly copy of changed tenant folders and `platform.json` to object storage, **encrypted with a key kept away from the
  backups**, with a lifecycle rule to expire after 30 days. **Test a restore every quarter**; an untested backup is a hope. Remember a
  restore brings erased people back, so keep the erasure log and re-run any erasure newer than the backup after a restore.
- **Deploys:** keep `deploy.sh` or the Docker image, and keep it from ever touching `DATA_DIR`. Restart is a few seconds and live games
  do not survive one, so deploy outside the 15:00 to 19:00 visiting window and warn on screen first.
- **Patching:** unattended security upgrades on the OS; pin Node's major version; rebuild the image monthly. No runtime dependencies means
  almost nothing else to patch.
- **Operator console:** tenant list (ids and counters, no labels), last active, SMS used, status; suspend and delete; budget switch; erasure
  jobs and their progress; recent errors (no content).
- **Support:** a single contact address on the sign-in page. Keep the Help site as the first line of support.

## 11. Build plan

Effort is a rough guess for one developer working with a coding agent, in focused days.

| Phase | What | Output | Days |
|---|---|---|---|
| 0 | Decisions in sections 5, 8 and 9; privacy notice and terms drafted | Written answers | 1 to 2 |
| 1 | **Tenant context with one tenant.** Introduce `T`, per-tenant `db.json` and folders, `platform.json`, signing key from the environment. All existing tests pass unchanged. Migration (section 6) and the restart-safety test | Same behaviour, new structure | 5 to 8 |
| 2 | **Tenant sign-in and joining.** Board label, email and password; per-tenant sessions and cookie paths; roles and `T.can()`; join link, QR code and join code; create-a-board flow; querystring entry and redirect; routes and history addresses; remembered boards on the sign-in page | Many tenants usable | 6 to 8 |
| 3 | **Account lifecycle and cross-tenant erasure.** Single-board deletion, owner handover, tenant deletion and export, "Erase me everywhere" and the operator route, the resumable background job, erasure log, "send me everything" | Deletion and portability correct everywhere | 4 to 5 |
| 4 | **Isolation and erasure test suites** (`tests/tenancy.test.js`, `tests/erasure.test.js`) and a security review; CSP and headers | Proof, not hope | 3 to 4 |
| 5 | **Cost controls.** SMS allowance and budget switch, storage caps, picture resize and retention, rate limits, operator console | Safe to open up | 3 to 5 |
| 6 | **Docs.** README (config, endpoints, data layout, deploy), Help (starting a board, joining, owner guide, erasing everywhere, privacy), screenshots, steering updates | Done per `workflow.md` | 3 to 4 |
| 7 | **Operations.** Server setup script, Caddy, encrypted Spaces or S3 backups, uptime check, restore drill | Live | 2 to 3 |
| 8 | **High availability** (later, only when needed): Option 2 above | Two-AZ recovery | 2 to 4 |

Phases 1 to 4 are the core. Do not skip phase 4: it is the one that lets you say the tenants cannot see each other, and that one person can be
erased from all of them.

## 12. Steering rules that change (signed off by the developer, 1 November 2026)

These existing "decisions already made" change under this plan. The developer has signed off on every item below. The steering files
(`product.md`, `tech.md`, `safety-and-data.md`), the README and `deploy.sh` are updated **as each change lands**, in phase 6 at the latest,
so they never describe code that does not exist yet:

- **Admins** (October 2026): "with `MASTER_ACCOUNT` set, only admin accounts open the admin section" becomes tenant owners for a board and
  the operator (set in the environment) for the platform.
- **Accounts:** "deleting an account removes everything it owns and takes it off everything shared" now applies inside one tenant, and a
  separate cross-tenant erasure exists. What happens to a tenant whose sole owner is erased needs your decision (section 5).
- **Talk board and games:** "everyone in the conversation" now means everyone in the same tenant.
- **Data layout:** `db.json` in `DATA_DIR` becomes `platform.json` plus per-tenant folders; the safety and tech steering files, the README and
  `deploy.sh` all describe the old layout. The session `secret` leaves the data file.
- **Safety:** "never read or edit `data/`" still stands; the migration runs only on a throwaway copy in tests.
- **Pictures:** visit pictures ("stored as files in `DATA_DIR/booking-photos`") and the `pictures/` folder both become per tenant,
  and the `PICTURES_DIR` environment variable goes (the README env table and `deploy.sh` change with it).

## 13. What I would deliberately not do

- No Kubernetes, containers per tenant, microservices, queues, caches or a shared SQL database before there is a measured need.
- No global users table, no cross-tenant account link, no shared sign-in across boards. (If it is ever wanted, add it as an opt-in later; it
  cannot be taken back once everyone's email sits in one place.)
- No subdomain per tenant, no custom domains, no tenant directory, no tenant-visible leaderboard across tenants.
- No payments, plans or tiers. Limits are fixed and the same for everyone, and you raise one by hand if there is a good reason.
- No active/active until a single server is genuinely too small, which at 1000 tenants it will not be.

## 14. Phase 1 as built (7 November 2026)

Built: `platform.json` plus `tenants/<id>/` (`db.json`, `pictures`, `booking-photos`, `thumbs`, `backups`); the migration of an existing
install (section 6, steps 1 to 3 and 5); the signing key from `SESSION_SECRET`, derived per tenant; one tenant (the original ward) served at
the site's root; tests in `tests/tenant-storage.test.js`. Existing tests pass with their data helpers pointed at the tenant's file; the four
game board tests now sign their cookies with the tenant's key.

Where it differs from the text above, and why (each is easy to change):

- **`T` is carried by `AsyncLocalStorage`, and `db` is a stand-in for the current tenant's db**, instead of every handler receiving `T`.
  The 160 or so uses of `db` did not have to change, and `db` (or a picture folder) used with no tenant in scope throws, which is the
  "crash in testing, not a leak in production" the plan asks for. It already caught one bug (a `req.on('close')` listener runs outside the
  request's context, so it is wrapped in `inTenant`). Phase 2 can still move handlers to `route(T, user, req)` one by one if wanted.
- **The old session `secret` is dropped, not copied** (as planned), which also means a pending sign-up code stops working and the admin
  calendar feed address changes if `ADMIN_PASSWORD` is not set (it was derived from that secret).
- **No `SESSION_SECRET` is not an error.** A key is made once in `DATA_DIR/session.key` (outside every tenant folder and backup) with a log
  warning, so an existing install keeps starting. Say if you would rather it refused to start.
- **Pictures are copied, not moved,** from `PICTURES_DIR` on migration, so the developer's `pictures/` folder is never touched. `PICTURES_DIR` is
  ignored after that. The folder watcher is gone: thumbnails are made on upload and when the gallery is opened.
- **Daily copies older than 30 days are deleted** (section 4.6). Safety copies such as `db-before-reset-*` are never pruned.
- **Not done yet:** loading and unloading tenants (LRU, section 4.6; with one tenant it stays loaded), `nextReminderAt` per tenant (the 04:00 UTC
  run now loops over every active tenant), roles, slugs in addresses, per-tenant access codes, and everything in phases 2 to 8. `MASTER_ACCOUNT`,
  `ACCESS_CODE` and `ADMIN_PASSWORD` still work as before, for the one tenant.
- The Talk board's live connection list (`talkClients`) is still one process-wide set keyed by board id. That is safe while there is one tenant;
  phase 2 must key it by tenant as well (section 5, point 7).

## 15. Phase 2 as built, server side (9 November 2026)

Built and tested (`tests/tenancy-signin.test.js`): addresses `/b/<slug>/` and `/?b=` entry; `POST /api/platform/find`; making a board with the emailed
code and the abuse limits (section 4.3); joining with a join code; roles and `can()`; owners reading and changing the join code; cookies scoped to
`Path=/b/<slug>` and signed per tenant; `Referrer-Policy: no-referrer`; per-board calendar feeds; removal of boards nobody confirms.

Not built (the browser side, which was left out on purpose): the slug in `parseRoute`, `routePath` and `api()`, the sign-in form with a board label, the
create and join pages, the QR code, remembered boards, redirecting the old root addresses, the README and Help for those screens. Under `/b/` there is
a holding page, because the app would otherwise talk to the original ward.

Where it differs from the text above, and why (each is easy to change):

- **The slug is an address, and the join code is the secret.** Rotating changes the code, not the slug, so people who already have an account keep their
  cookie (a new slug would move the cookie path and sign everyone out). Section 4.3 said "rotate the link and join code".
- **The password is chosen when the board is made,** with the email and name, as the existing sign-up does, and the code then confirms the email. Section
  4.3 had the password after the code. A board whose owner never confirms is deleted after 7 days.
- **`ALLOW_NEW_BOARDS` is off unless set,** so an existing install cannot start to make boards by upgrading. The optional approval step and the operator
  console are not built (phase 5).
- **`MASTER_ACCOUNT` and `ADMIN_PASSWORD` stay with the original ward** until the operator console exists. They do nothing on another board, and the
  calendar feed token of a board never uses `ADMIN_PASSWORD`.
- **Roles live on the account (`role`);** the older `admin: true` still reads as owner, and `/api/admin/users/admin` still works (owners only now).
  `can(user, action)` is the one place that decides; the Talk board's own owner and helper stay as they are.
- **Old root addresses are not redirected yet,** because the screens cannot run under `/b/`. The original ward is still the app at `/`.
- Still true from phase 1: `talkClients` is shared by the process, so the Talk board live connections must be keyed by tenant before boards are opened
  to the public (phase 4 tests for it).

## 16. Phase 3 as built, server side (10 November 2026)

Built and tested (`tests/tenancy-lifecycle.test.js`): leaving one board (`POST /api/auth/account/delete`); the handover rule (a board always has an owner);
the owner's board summary, zip download and deletion; "Erase me everywhere" and "Send me everything" by emailed code across all boards; the resumable
erasure job with its log. Live Talk streams are now keyed by tenant as well as by board (section 5, point 7).

Not built: the browser screens for any of it, the operator route (there is no operator identity until the console of phase 5), the inactive-board warning
(needs `lastActive` to be kept, phase 5), and Help pages (phase 6).

Where it differs from the text above, and why (each is easy to change):

- **One routine does the removing.** `eraseAccount()` is used by the admin's Delete, by a person leaving, and by the erasure job, on top of `purgeUser`.
  Administrators can no longer delete the only owner of a board.
- **Board deletion keeps a copy only if asked.** The default removes everything, as for account deletion (`eraseBackups`). With `eraseBackups: false`
  the database file (not pictures) stays in `DATA_DIR/deleted-boards/` for 30 days. A safety copy that sat inside the board folder would not survive the deletion.
- **The erasure job asks for ERASE, then runs without a second code.** The code proves the address; the ticket it earns lasts 15 minutes and works once.
  The summary shows boards as numbers only. A hand-over sheet ("give the board to someone first") is a screen for the browser phase; the server
  already refuses to let the only owner leave and tells them why.
- **The job record holds the email while it runs** (a keyed hash would not let it find accounts again after a restart), and is removed when it ends. The log
  never holds one.
- **The master account of the original ward is skipped by an erasure** and reported in the log, because `MASTER_ACCOUNT` is set on the server.
- **Boards are read one at a time without being kept in memory** when scanning for an address, so erasing does not load every board for good.
- **Export is built in memory** and the zip uses the standard library (no new dependency). Limit: five downloads an hour per address.
- **Code requests are 10 an hour per address**; one address is shut out after 8 wrong codes or passwords, as everywhere else.
