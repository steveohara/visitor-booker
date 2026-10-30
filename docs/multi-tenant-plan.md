# Making Visit booker multi-tenant

A plan for turning the one-ward, one-patient app into a free service that many families can use side by side, kept as cheap and as
simple to run as possible. Written 29 October 2026 against the `multi-tenant` branch. Nothing here has been built.

Prices are from memory and are approximate. Check the providers' current pricing pages before committing to any number.

## 1. The short version

- A **tenant** is one person being visited (one ward, one patient, one family). Everything they own is theirs alone: settings,
  bookings, blocks, games, leagues, Talk boards, visit pictures.
- A **user** is one account (one email). A user can belong to several tenants, with a different role in each (owner, helper, visitor).
- **Isolation by construction, not by discipline.** Each tenant gets its own data file and its own folder of pictures. A request loads
  exactly one tenant and the rest of the code is only ever handed that tenant's data. A forgotten `WHERE tenant = ?` is then impossible,
  because there is no shared table to forget it on.
- **Keep the architecture.** One Node process, no framework, no runtime dependencies, in-memory state, atomic file writes. The change is
  mostly "the global `db` becomes `T.db` for the tenant this request is about", plus accounts and memberships.
- **Stay on one small server at first** (about 1000 tenants is well within one 2 vCPU / 4 GB machine). High availability comes later as
  active/passive (one live server, one ready to take over), not active/active. That keeps the in-memory design intact and the bill low.
- **The real cost risk is SMS, not hosting.** Hosting for 1000 tenants is roughly the price of a takeaway a month. Text reminders to
  every visitor could be well over a thousand pounds a month. SMS needs caps from day one (section 8).
- **The real legal risk is the notes and photos.** Notes about a patient may count as health data under UK GDPR. You need a privacy
  notice, a deletion and export route, and a short retention period for backups (section 9).

## 2. What is in the app today (and why it matters)

Findings from `server.js` (about 2,550 lines) and `public/index.html` (about 4,900 lines):

| Today | Consequence for multi-tenancy |
|---|---|
| One in-memory `db` object holds `config`, `bookings`, `blocks`, `users`, `games`, `talk`, leagues and the session `secret`, written whole to `data/db.json` | Everything is global. About 175 places read or write `db.*` (`config` 57, `users` 41, `bookings` 33, `games` 23, `talk` 10). That is the main refactor. |
| `db.config` is one site's settings (person name, location, hours, capacity, timezone, notice) | Becomes per-tenant. Timezone must be per-tenant too (the reminder scheduler uses it). |
| `db.users` is the account list, with `MASTER_ACCOUNT` as the one super admin and `u.admin` as a site-wide flag | Users become global; admin becomes a role per tenant. `MASTER_ACCOUNT` becomes the platform operator (you). |
| `db.secret` signs the session cookie and lives in `db.json` | The secret must move out of tenant data (environment or a platform file), or one tenant's backup would leak the key for everyone. |
| `accessToken()` / the `vc` cookie gate the whole site behind one shared code | Becomes a per-tenant join code or invite link. |
| `PICTURES_DIR` (about 148 MB of pictures) and `DATA_DIR/booking-photos` | Visit pictures must be per tenant. Decide whether `pictures/` is a shared library or per tenant (section 5). |
| `save()` rewrites the whole file on every change and keeps one dated backup a day | Fine for one site, not for 1000 in one file. Becomes one small file per tenant. |
| Talk board and games keep live state in memory and push it over Server-Sent Events | Needs one process to own each tenant at a time. This is why active/active is not worth it (section 7). |
| SMS and email go out through one Vonage and one Resend account (`smsSend`, `mailLater`) | Stays one account each, but needs per-tenant caps and a global budget switch. |
| `purgeUser`, `userMetrics` and the delete sheet assume one database | Account deletion must walk every tenant the user belongs to. |

## 3. Options considered

| Approach | Verdict |
|---|---|
| **A. One deployment per tenant** (own server and data each) | Rejected. 1000 servers at even $4 to $6 each is $4,000 to $6,000 a month and 1000 things to patch. |
| **B. One shared database, `tenant_id` column on every table** (Postgres or SQLite) | The standard SaaS answer, and it works, but one missed filter leaks PII across tenants, and it means rewriting every query in an app that has no database today. Too risky for this data. |
| **C. One data file per tenant, one shared process** | **Recommended.** Strong isolation (the data for tenant B is not even in memory when serving tenant A, unless it is cached separately), tiny change to the existing code, trivial per-tenant backup, export and deletion (copy or delete a folder), no new dependencies. |
| **D. Move to SQLite or Postgres first, then tenants** | Not needed yet. Revisit if a single tenant's file gets large or you need active/active (section 7). Keep the storage code behind a small interface so this stays possible. |

## 4. Target design

### 4.1 Identity: global users, per-tenant membership

```
DATA_DIR/
  platform.json              users, tenant registry, platform settings (small, hot)
  tenants/
    <tenantId>/
      db.json                config, members, bookings, blocks, games, talk, leagues
      booking-photos/        visit pictures for this tenant only
      backups/               this tenant's daily copies
```

- `platform.json` holds: `users` (email, password hash, name, phone, `tv` token version, verified, blocked), the `tenants` registry
  (id, slug, name for operator use, created, status, SMS and storage counters, next reminder time) and the session secret (or take the
  secret from the environment, which is better).
- Each tenant's `db.json` holds its `members` list: `{ uid, role, blocked, joinedAt }`. Roles: `owner`, `helper`, `visitor`.
  Putting membership **inside the tenant** means deleting the tenant removes it all, and nothing outside the tenant can grant access to it.
- `platform.json` also keeps a derived index `userId -> [tenantId]` so the "my boards" picker needs no scanning. It can be rebuilt from
  the tenant files.
- A user's email and phone live on the user. A tenant owner or helper can see them only for people who are members of that tenant
  (this matches the current "contact details are visible only to the person and the admin" rule, narrowed to the tenant).
- Roles replace today's flags: the old site-wide `admin` becomes tenant `owner` (and optionally `helper`). The Talk board's existing
  owner and helper concepts map onto the same roles.
- **Platform operator** (you): `MASTER_ACCOUNT` keeps its meaning but now means the whole platform. The operator console shows
  **metadata only** (tenant count, sizes, SMS counts, status, errors) and can suspend or delete a tenant. It does not show tenant
  content. If you ever need to look inside, make that a deliberate, logged action.

### 4.2 How a request finds its tenant

Recommended: **path-based**, `https://visits.example/b/<slug>/...`, with a random slug.

- Why not a subdomain per tenant: it needs a wildcard DNS record and a wildcard TLS certificate (DNS-01 challenge), which adds moving parts.
  A single hostname and a single certificate (Caddy gets it automatically) is simpler to run for ever.
- The trade-off is that all tenants share one browser origin. That is acceptable here because the app already builds the DOM with `h()` and
  text nodes (no `innerHTML` with user text). Add a strict `Content-Security-Policy` to make that a hard guarantee rather than a habit.
- **The slug must not be the patient's name.** The address of a ward board is personal data. Use a random slug of 10 to 12 characters.
  There is no public directory of tenants and no "search for a ward".
- Unknown slug, no membership and no join code all return the same "not found", as the Talk board already does.
- Server work: a single `tenantFor(req)` that parses the slug, loads the tenant and checks the caller's membership, producing a context `T`.
  Every tenant route is written as `route(T, user, req)`. Nothing below that point can reach `platform.json` or another tenant.
- Client work: `parseRoute`, `routePath` and `APP_PATH` (already the single source of addresses) gain the slug prefix. `api()` adds it.
  The existing history and Back/Forward rules stay exactly as they are. Old root URLs (`/`, `/admin`) redirect to the original ward, which
  becomes tenant number one (section 6).

### 4.3 Joining a tenant

1. The owner creates the board (verified email required) and gets a **join link** and a short **join code** to share with friends and family.
2. A visitor opens the link, signs in or creates an account, and becomes a `visitor` member. The owner can block or remove anyone.
3. A person in several tenants gets a **My boards** screen after sign-in. One tenant goes straight in.
4. The owner can rotate the join link and code at any time (this replaces today's shared access token).

### 4.4 Tenant lifecycle

| Action | What happens |
|---|---|
| Create | Self-service for a verified account, with a limit on tenants per account (say 3). Consider an approval step for the first few months if you see abuse. |
| Suspend | Operator or abuse control. Data kept, nobody can enter, reminders stop. |
| Owner leaves | A tenant must always have an owner. Last owner cannot delete their account until they hand over or delete the tenant. |
| Delete tenant | Owner types `DELETE`, sheet shows real counts, safety copy is taken, then the whole folder (data, pictures, backups) is removed. Same pattern as the existing destructive actions. |
| Delete account | Walks every tenant the user is in, applying today's `purgeUser` rules to each ("Former member" stays on others' boards). |
| Inactive tenant | Warn the owner by email after 12 months of no activity, then archive or delete. A free service needs this or it fills up with abandoned boards. |
| Export | A "Download my board" zip of the tenant folder, for the owner. Cheap to build and answers data-portability requests. |

### 4.5 Storage inside the process

- Load a tenant's `db.json` on first request and keep it in an LRU map. Unload after about 30 minutes idle (write first).
  A tenant file is small, but 1000 loaded at once is the budget to watch (assume 1 to 5 MB each in memory).
- `save()` becomes `T.save()`: atomic temp-file rename for **that tenant only**, debounced as `saveSoon` is now. Daily backup copy per
  tenant, **keep 14 to 30 days and prune** (today they are not pruned).
- Reminders: the scheduler must not load 1000 files every minute. Keep `nextReminderAt` per tenant in the `platform.json` registry; the
  scheduler wakes only the tenants that are due, and each is evaluated in **its own timezone**.
- Live state (Talk drafts, game rounds) stays in memory per tenant and is dropped when the tenant is unloaded and idle.
  Never unload a tenant with an open SSE connection or a running game round.
- Shared, read-only, in memory once: the word lists and dictionaries.

## 5. Security and cross-tenant protection

Defence in depth, in order of importance:

1. **Structural isolation** (the design above). A handler receives `T`, not `db`. Make the old global `db` unreachable by deleting it from
   scope once the refactor is done, so any leftover use is a crash in testing rather than a leak in production.
2. **Authorisation in one place.** `tenantFor()` is the only code that decides whether a caller may enter a tenant, and it returns the
   caller's role. Role checks (`T.can(user, 'manage')`) replace scattered `isAdmin` calls. The existing rule "never check `ADMIN_PASSWORD`
   directly" becomes "never check a role outside `T.can`".
3. **Identifiers.** Keep booking, game and board ids random and unguessable, but never rely on that. Every lookup is inside `T`.
4. **Files.** Tenant pictures are served only through a route that resolves `T` first, then a path built from `T.dir`, with the existing
   `path.basename` and extension checks. Thumbnails move under the tenant folder. No static file serving of `tenants/`.
5. **Live streams.** SSE channels are keyed by tenant and board, and the subscribe call checks membership. Test that a connected
   stream for tenant A never receives an event from tenant B.
6. **Cookies and sessions.** One session cookie per user (the identity is global), `HttpOnly`, `Secure`, `SameSite=Lax`. Add a
   `Content-Security-Policy`, `X-Content-Type-Options` and `Referrer-Policy`. Password change keeps bumping `tv` to sign out other devices.
7. **Secrets** out of tenant data, so a tenant export or backup never contains a session key.
8. **Encryption.** Disk and object storage encrypted at rest (DigitalOcean volumes and Spaces, or AWS EBS, EFS and S3 with default
   encryption), TLS everywhere. Application-level encryption of notes is possible later but adds key management; skip it at first.
9. **Operator access.** The operator console shows metadata only. Shell access to the server is the real exposure, so keep it to SSH keys
   only, no password logins, and few people.
10. **Rate limits** per IP, per account and per tenant for sign-up, code requests, joins and SMS. Keep today's lockouts.

**The test that proves it.** Add `tests/tenancy.test.js` that creates tenants A and B with data in every area (bookings, blocks, games,
leagues, Talk board, pictures, members), then, signed in as A's owner, as a member of both, as a member of only B and signed out, calls
**every route** with B's ids and expects "not found" or "forbidden", and checks that no response body, SSE event or file contains B's
data. Generate the route list from the server's route table so a new route cannot be forgotten. Run it in `npm test`.

### Decisions needed before building

- Is `pictures/` (the shared picture library, about 148 MB) **one shared library** for everyone, or **per tenant**? A shared library
  is cheapest. Per-tenant uploads would need quotas. Suggested: shared library read-only, plus a small per-tenant upload quota.
- Do a person's name and phone live on the account (shared across tenants) or are they entered again per tenant? Suggested: on the
  account, with a clear line at join time ("the owner of this board will see your name, email and phone").
- Should a bare visitor see who else has booked? Today `showNames` is a per-site setting; it stays per tenant.

## 6. Migration of the existing site

1. Take a manual copy of `data/` first (outside the app).
2. On first start with the new code, a one-off migration splits `data/db.json` into `platform.json` (users, secret, registry) and
   `tenants/<id>/db.json` (everything else), moves `booking-photos` and `backups` under the tenant, and keeps the old file as
   `db.json.pre-multitenant`.
3. The original ward becomes tenant 1, with the current admin accounts as owners. Existing bookmarks (`/`, `/admin`, `/talk...`) redirect to
   `/b/<slug>/...`.
4. Existing sessions keep working (same cookie format and secret).
5. Test it the way `safety-and-data.md` asks: write data, kill hard, start the new version on the same folder, check everything is there.

## 7. Hosting, cost and high availability

### 7.1 How big is "1000 tenants"?

Small. A visiting app is busiest on weekday afternoons and evenings. Even with 5% of tenants active at once and a few Talk boards open,
that is tens of requests a second at most, and a few hundred open SSE connections, which one Node process handles easily. Face tracking runs
in the visitor's browser, so it costs the server nothing. **One 2 vCPU / 4 GB machine is enough for 1000 tenants.** Storage is the thing that
grows, and it grows through visit pictures.

### 7.2 Why active/passive, not active/active

Talk boards and games keep their live state in one process's memory and push it with SSE. Two live servers would each need to know about
the other's state, which means a shared database, a message bus and sticky routing. That is exactly the complexity you want to avoid.
**One live server, one ready to take over** gives you recovery in a few minutes and keeps the code unchanged. For a free visiting service, a
brief outage during a rare failover is the right trade. If you ever need more than one live server, pin each tenant to one server by
a hash of its id (still no shared state) rather than rewriting for a shared database.

### 7.3 Two sensible shapes

**Option 1: stay on DigitalOcean (cheapest and simplest now)**

- One Droplet (about $24 a month for 4 GB), Caddy for automatic TLS, the app under systemd or Docker, a block volume for `DATA_DIR`.
- Visit pictures and backups go to **Spaces** (S3-compatible, about $5 a month including 250 GB).
- Nightly (and optionally write-behind on save) copies of each changed tenant folder to Spaces. A cold standby Droplet (or just a snapshot
  you can restore) rebuilds from Spaces on demand.
- **Honest limitation:** DigitalOcean has one data centre in London (LON1) and does not expose availability zones. A second Droplet protects
  against a failed host, not against a data centre outage.
- Roughly $30 to $45 a month all in, plus a $6 standby if you want it always running.

**Option 2: AWS London (eu-west-2), the real two-AZ answer**

- **One EC2 instance (t4g.small, about $12 a month) in an Auto Scaling group of size 1 spread across two AZs**, with **EFS** (multi-AZ
  shared file system, about $0.30 per GB-month, so cents for a few GB) mounted at `DATA_DIR`. If the instance or its AZ fails, the group
  starts a replacement in the other AZ, it mounts the same EFS and carries on. Caddy on the instance handles TLS.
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
| Monitoring | free tier (e.g. UptimeRobot) | free tier or CloudWatch basics |
| **Subtotal without SMS** | **about $50 to $120** | **about $30 to $40** |
| SMS, if every visitor were texted | **over £1,000** | same |

Email volume matters: three emails per visit (confirmation, reminder, owner notice) at 1000 tenants is about 100,000 a month. Check Resend's
current free and paid limits, including its daily cap, against that. SES, or any provider that bills per thousand, is the cheap lever if it is too high.

## 8. Cost controls (the part that protects your wallet)

- **SMS is off by default.** Email reminders are the default for everyone. A tenant owner turns SMS on, and only for UK mobiles (as today).
- **A monthly SMS allowance per tenant** (for example 30), shown to the owner as "texts left this month". When it runs out, reminders fall
  back to email and the owner is told. You can raise a tenant's allowance by hand, or by donation.
- **A global monthly SMS budget** with a kill switch in the operator console. Alert you by email at 50%, 80% and 100%.
- **Fraud and abuse.** SMS pumping (attackers triggering texts to premium numbers) is real. Keep UK-only numbers, require a verified account,
  rate-limit per IP, per account and per tenant, and never send an SMS to an unverified user.
- **Storage caps.** Resize pictures on upload (make `sharp` a normal dependency for the multi-tenant build, or resize in the browser
  before upload, which keeps it dependency-free). Cap visit pictures per tenant (for example 200 MB) and give pictures a retention period
  after the visit date, say 90 days, with a warning.
- **Free alternative to SMS:** Web Push notifications cost nothing per message and work on Android and on iPhones where the app is added to
  the Home Screen. Worth a later look, not part of this change.
- **Donations.** Put a plain "this is free; if it helps you, here is how to chip in" link on the sign-in page and the operator console shows the
  running cost, so people see why SMS has limits. No payments are handled in the app (a link to a donation page is enough, which keeps this
  out of payment-compliance territory).

## 9. Privacy and legal (UK GDPR)

I am not a lawyer; confirm these with the ICO guidance or an adviser before launch.

- **Special category data.** Notes about a person's visit or condition, and the identity of someone in hospital, may be health data.
  That needs a stricter basis and clear explanation. Stating that notes should be kept factual and minimal, and offering a switch to
  turn notes off per tenant, reduces the risk.
- **Who is the controller?** You run the service, so you are very likely a controller for account data and the platform. Tenant owners are
  also making choices about their own visitors. Write this down in a plain-English privacy notice and short terms for tenant owners.
- **Data protection fee.** Check whether you must pay the ICO fee or qualify for an exemption.
- **Processors.** DigitalOcean (or AWS), Resend (or SES) and Vonage process data on your behalf. Accept their data-processing terms, and
  list them in the privacy notice. Check where each stores data.
- **Rights.** Access and portability (tenant export, account export), erasure (account and tenant deletion, already designed), correction
  (already editable).
- **Backups and erasure.** Short backup retention (14 to 30 days, stated in the notice) plus per-tenant backup folders makes "delete means
  gone" true within a known time. Today's "scrub the backups" option can stay for immediate removal.
- **Children and vulnerable people.** Do not collect more than a name, email and optional phone. Photos of a patient are sensitive: keep the
  existing rule that only members of that tenant can see them, and add a one-line reminder at upload.
- **Breach plan.** Write down the three steps (contain, assess, tell the ICO within 72 hours if required, tell affected people) and where the
  contact list is.
- **Logs.** Do not log email addresses, phone numbers, messages or notes. The existing `redact()` helper is the model.

## 10. Operations (kept low-maintenance)

- **Monitoring:** a free external uptime check on a `/healthz` route (add one), email alert to you. Log errors to a file with rotation.
- **Backups:** nightly copy of changed tenant folders and `platform.json` to object storage, with a lifecycle rule to expire after 30 days.
  **Test a restore every quarter**; an untested backup is a hope.
- **Deploys:** keep `deploy.sh` or the Docker image, and keep it from ever touching `DATA_DIR`. Restart is a few seconds and live games
  survive no restart, so deploy outside the 15:00 to 19:00 visiting window and warn on screen first.
- **Patching:** unattended security upgrades on the OS; pin Node's major version; rebuild the image monthly. No runtime dependencies means
  almost nothing else to patch.
- **Operator console:** tenant list with size, last active, SMS used, status; suspend and delete; budget switch; recent errors (no content).
- **Support:** a single contact address on the sign-in page. Keep the Help site as the first line of support.

## 11. Build plan

Effort is a rough guess for one developer working with a coding agent, in focused days.

| Phase | What | Output | Days |
|---|---|---|---|
| 0 | Decisions in sections 5, 8 and 9; privacy notice and terms drafted | Written answers | 1 to 2 |
| 1 | **Tenant context with one tenant.** Introduce `T`, per-tenant `db.json` and folders, `platform.json`, secret out of the data. All existing tests pass unchanged. Migration (section 6) and the restart-safety test | Same behaviour, new structure | 5 to 8 |
| 2 | **Memberships and roles.** Replace `admin` flags and the shared access token; `tenantFor()`, `T.can()`; join link and code; My boards screen; create, suspend, delete tenant; routes and history addresses | Many tenants usable | 5 to 7 |
| 3 | **Account-level flows.** Account deletion across tenants, `userMetrics`, owner handover, tenant export | Deletion and portability correct | 2 to 3 |
| 4 | **Isolation test suite** (`tests/tenancy.test.js`) and a security review; CSP and headers | Proof, not hope | 3 to 4 |
| 5 | **Cost controls.** SMS allowance and budget switch, storage caps, picture resize and retention, rate limits, operator console | Safe to open up | 3 to 5 |
| 6 | **Docs.** README (config, endpoints, data layout, deploy), Help (starting a board, joining, owner guide, privacy), screenshots, steering updates | Done per `workflow.md` | 3 to 4 |
| 7 | **Operations.** Server setup script, Caddy, Spaces or S3 backups, uptime check, restore drill | Live | 2 to 3 |
| 8 | **High availability** (later, only when needed): Option 2 above | Two-AZ recovery | 2 to 4 |

Phases 1 to 4 are the core. Do not skip phase 4: it is the one that lets you say the tenants cannot see each other.

## 12. Steering rules that need your sign-off

These existing "decisions already made" change under this plan, so I would not touch them without you saying yes:

- **Admins** (October 2026): "with `MASTER_ACCOUNT` set, only admin accounts open the admin section" becomes tenant owners for a tenant and
  the master account for the platform.
- **Accounts:** "deleting an account removes everything it owns" now has to define what happens to a tenant it owns.
- **Data layout:** `db.json` in `DATA_DIR` becomes `platform.json` plus per-tenant folders; the safety and tech steering files, the README and
  `deploy.sh` all describe the old layout.
- **Safety:** "never read or edit `data/`" still stands; the migration runs only on a throwaway copy in tests.
- **Visit pictures:** "stored as files in `DATA_DIR/booking-photos`" becomes per tenant.

## 13. What I would deliberately not do

- No Kubernetes, containers per tenant, microservices, queues, caches or a shared SQL database before there is a measured need.
- No subdomain per tenant, no custom domains, no tenant directory, no tenant-visible leaderboard across tenants.
- No payments, plans or tiers. Limits are fixed and the same for everyone, and you raise one by hand if there is a good reason.
- No active/active until a single server is genuinely too small, which at 1000 tenants it will not be.
