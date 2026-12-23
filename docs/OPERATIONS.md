# Operating the website

How to deploy, roll back, watch, back up, restore and recover the Coloma Bible Church website. Commands assume the [Azure CLI](https://learn.microsoft.com/cli/azure/) and [GitHub CLI](https://cli.github.com/) are installed and signed in. In Git Bash, run `export MSYS_NO_PATHCONV=1` first.

## Something is wrong

- **The site is down or shows errors:** read the [logs](#logs), and see what each [alert](#alerts) means.
- **A deploy broke something:** [roll back](#deploying-and-rolling-back).
- **A scheduled job is doing damage:** [pause the scheduled jobs](#pausing-the-scheduled-jobs).
- **A page, photo or recording was changed or deleted by mistake:** for a page's words, [restore an earlier version](#the-home-page); for a file, see [A deleted or replaced media file](#a-deleted-or-replaced-media-file). A page or sermon deleted outright is only in the database dumps: download one and look in it as in steps 1 and 2 of [The database](#the-database), type it in again, then delete the download as in step 5.
- **The database needs restoring:** [The database](#the-database).
- **This Sunday's bulletin is missing:** [A missing or wrong week](#a-missing-or-wrong-week).
- **Someone can't sign in:** they use **Forgot password** on the sign-in page (see [Accounts and roles](#accounts-and-roles)); if no email arrives, see [Email](#email).
- **The site is hacked:** [If the site is hacked](#if-the-site-is-hacked).
- **Everything is gone:** [Rebuilding from scratch](#rebuilding-from-scratch).

## What's where

Everything runs in the `rg-cbc-website` resource group (Central US) of the "Microsoft Azure Sponsorship" subscription.

| Resource                                         | What it is                                                                                                                       |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `app-heedy36tgrl2q`                              | App Service web app running the site and the Payload admin                                                                       |
| `pg-heedy36tgrl2q`                               | Azure Database for PostgreSQL flexible server: all the site's content and accounts, and the messages sent from the Contact page, in the `cbc` database (see [PostgreSQL](#postgresql)). |
| `stheedy36tgrl2q`                                | Storage account for media uploads: Media's photos and files and the bulletins' PDFs, in its `media` container. Anyone can download a file there whose address they know. The container itself can't be listed, but that hides nothing: the site's `/api/media` and `/api/bulletins` list every item, with its file's address, to anyone (see [Media](#media)). Pages load photos straight from it (see [How pages show photos](#how-pages-show-photos)). The website holds its key. |
| `staudheedy36tgrl2q`                             | Public storage account for sermon recordings and their [cleaned-up copies](#cleaning-up-recordings). Anyone can download one whose address they know, but nobody can list them. The website holds its key. |
| `strelheedy36tgrl2q`                             | Private storage account for the last build that passed the deploy's smoke test (`releases/last-good.zip`), which a failed deploy goes back to. The website has no key to it. |
| `stbakheedy36tgrl2q`                             | Backup storage account: database dumps, copies of the media and recordings, and logs. Geo-redundant (a copy in East US 2). The website has no key to it, and nothing in it can be deleted or overwritten for 120 days, by anyone (see [Backups](#backups)). |
| `logic-jobs-heedy36tgrl2q`                       | Calls `/api/payload-jobs/run` every 5 minutes, which runs scheduled publishing, the bulletin's Sunday snapshot (see [Google](#google)), any [bulletin previews](#bulletin-previews) still to make, the [calendar refresh](#the-calendar-refresh) and [recordings still to clean up](#cleaning-up-recordings). To stop them all, see [Pausing the scheduled jobs](#pausing-the-scheduled-jobs) |
| `no-reply@colomabible.org` (Microsoft 365)        | Shared mailbox the site sends password-reset and Contact page message emails from, through the web app's managed identity. The [staging site](#staging) sends its password resets from it too. |
| `ag-cbc-website` and the `alert-*` rules         | Alert emails to the `ALERT_EMAIL` GitHub variable                                                                                |
| The church's GroupMe bot ([dev.groupme.com/bots](https://dev.groupme.com/bots)) | Posts the admin's announcements to the church's GroupMe group. Its id is the `GROUPME_BOT_ID` secret (see [GroupMe announcements](#groupme-announcements)). |
| Google Cloud project `coloma-bible-church-website` | Owned by `webmaster@colomabible.org`. Holds the keyless service account `site-reader@coloma-bible-church-website.iam.gserviceaccount.com`, which the site acts as to read the bulletin Doc and the events calendar (see [Google](#google)). Free: no billing account. |

The deploy identity `id-cbc-website-github` (resource group `rg-cbc-website-identity`) lets GitHub Actions sign in to Azure. It's a Contributor on `rg-cbc-website` only. The restore drill has its own, `id-cbc-website-drill`, and its own resource group, `rg-cbc-website-drill`, which is empty between drills (see [The restore drill](#the-restore-drill)). The staging site, a test copy of the website for trying out branches, is in `rg-cbc-website-staging`, which its own identity, `id-cbc-website-staging`, deploys to (see [Staging](#staging)).

The PostgreSQL server and the media, recordings and backup storage accounts are protected by delete locks (`az lock list -g rg-cbc-website`). Remove a lock only to delete that resource on purpose. The PostgreSQL server's lock covers its firewall rules and its database too: they can be changed, but not deleted. The releases account has none: losing it loses only the build a failed deploy would go back to, and the next good deploy keeps a new one.

All of this is in the repository: [`main.bicep`](../main.bicep) has everything the "Deploy to Azure" workflow deploys, [`infra/bootstrap.bicep`](../infra/bootstrap.bicep) the resource groups and the deploy identity, and [`infra/protect.bicep`](../infra/protect.bicep) the locks. The last two need a subscription Owner, so [`scripts/setup-azure.sh`](../scripts/setup-azure.sh) applies them (see [Rebuilding from scratch](#rebuilding-from-scratch)).

### PostgreSQL

The site's content is in PostgreSQL, the database Payload supports best. The deploy gives the web app its address, as its `DATABASE_URL` setting. Nightly dumps from before the move from Cosmos DB for MongoDB on 2026-11-03 (ending in `.archive.gz`) stay in the backup account's `database` container until they expire, under `daily/` (kept 121 days) and `monthly/` (3 years).

- **The PostgreSQL server** (`pg-heedy36tgrl2q`) is the smallest kind: Burstable B1ms (1 processor core, 2 GiB of memory), PostgreSQL 17, with 32 GiB of storage that doubles itself rather than fill up. It costs about $18 a month. The deploy makes it, with the password in the `POSTGRES_ADMIN_PASSWORD` secret.
- **Burstable** means it normally runs at a fifth of its processor and banks credits while it does, which it spends to run faster when it's busy. If they run out, pages slow down, and an alert says so (see [Alerts](#alerts)).
- **The admin account** is `cbcadmin`, with the password in the `POSTGRES_ADMIN_PASSWORD` secret, which nobody needs to see: the deploy gives it to the server and to the site together. To change it, see [Rotating keys and secrets](#rotating-keys-and-secrets).
- **Connections.** The server allows about 35. The site keeps up to 10 open; while a deploy's preflight runs, its copy of the site keeps up to 10 more; the backup uses one or two.
- **Every client verifies the server's certificate** (`sslmode=verify-full`: the certificate must chain to a trusted root, and match the server's name). The site's `DATABASE_URL` says so in `main.bicep`. node-postgres 8 checks the certificate against Node's own CA list for `require`, `verify-ca` and `verify-full` alike, but its next major version (pg 9) gives `require` libpq's meaning, which checks nothing, so only `verify-full` keeps meaning the same. The command line tools (libpq: `psql`, `pg_dump`, `pg_restore`) never checked with `require`; [`scripts/pg.sh`](../scripts/pg.sh) now mounts the runner's CA list into the pinned PostgreSQL 17 image and points `PGSSLROOTCERT` at it (the image has none of its own). Microsoft's roots for Azure PostgreSQL are DigiCert Global Root G2 and Microsoft RSA Root Certificate Authority 2017 ([Microsoft's TLS page](https://learn.microsoft.com/azure/postgresql/security/security-tls)); both are in Node's list and in Ubuntu's. Intermediate certificates rotate without notice, so nothing here pins a certificate.
  - **From your computer,** a URL with `sslmode=verify-full` needs a CA list: set `export PGSSLROOTCERT=system` (libpq 16 or newer, using the system's list; on Windows the installer's `psql` may not find one, so give the path of a PEM file with those two roots instead, from Microsoft's page above).
- **Who can reach it.** It's on the internet, but its firewall lets in only the web app's outbound addresses (one `app-<address>` rule each), and only over an encrypted connection (TLS) with the admin password, which is long and random. Other customers' web apps in Azure share those addresses, so the password still matters. Anything else that connects opens a rule of its own for its address first, and closes it after, with [`scripts/pg-firewall.sh`](../scripts/pg-firewall.sh): `runner-deploy` for the deploy's preflight, `runner-backup` for the nightly backup, and `admin` for an admin's computer. Closing a rule points it at 192.0.2.1, an address no machine uses, since the delete lock keeps rules from being deleted; the old `every-address` rule, which let in every address, points there too. Each rule change takes the server about a minute, so every runner's open and close adds about a minute to its workflow.
  - **The web app's rules** are kept by the deploy (`scripts/pg-firewall.sh allow-app`, right after the Bicep step): it lists the rules once and adds an `app-…` rule only for an outbound address that has none, so a deploy with nothing to add makes no changes. Once every address has a rule, it narrows `every-address` to 192.0.2.1. If the app's addresses change (a plan change can do it), the next deploy adds the new ones. Rules for addresses the app has lost stay, since the lock forbids deleting them; they let in only addresses that were the app's. To close one: lift the lock briefly and delete it, or point it at 192.0.2.1 (`az postgres flexible-server firewall-rule create -g rg-cbc-website --server-name pg-heedy36tgrl2q -n app-<address with dashes> --start-ip-address 192.0.2.1 --end-ip-address 192.0.2.1`).
  - **From your computer**, to restore a dump or run a script with `DATABASE_URL` set to the site's database, open the server to your address first, and close it after:
    ```bash
    bash scripts/pg-firewall.sh open rg-cbc-website admin
    export PGSSLROOTCERT=system # the URL below verifies the server's certificate (see PostgreSQL)
    # ...psql, pg_restore or pnpm payload run...
    bash scripts/pg-firewall.sh close rg-cbc-website admin
    ```
  - **A workflow run canceled partway** may leave its rule open until that workflow next runs. To close it now: `bash scripts/pg-firewall.sh close rg-cbc-website runner-deploy` (or `runner-backup`). To see every rule: `az postgres flexible-server firewall-rule list -g rg-cbc-website --server-name pg-heedy36tgrl2q -o table`.
- **Cost.** About $18 a month.

On PostgreSQL, Payload keeps each collection in a set of tables, made by the migrations in [`src/migrations`](../src/migrations): see [Changing the database's tables](#changing-the-databases-tables).

## Accounts and roles

Each account on `/admin` has any combination of these roles, and can do what any of them allows:

| Role         | What it lets the person do                                                                                                                                                                                                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Admin**    | Everything, including adding and removing accounts and changing roles, choosing where Contact page messages are emailed (**Site settings → Contact form messages go to**), the activity log's entries about accounts, sign-ins and messages, and running the scheduled jobs (`/api/payload-jobs/run`) while signed in. |
| **Pages**    | The **Home page**, **About page**, **Sermons page**, **Resources page** and **Contact page**, extra pages in [**Pages**](#pages), photos and files in **Media** and its folders, **Menu links** (the links at the top and bottom of the website) and **Site settings** (except where messages are emailed). |
| **Sermons**  | **Sermons**, **Sermon audio** (the recordings), **Speakers** and **Series**, and the speaker check. They can add a photo to Media from a speaker's or series' form, but not change or delete Media's other photos. They can also read the old site's records.                                  |
| **Office**   | **Bulletins** (and whether the site can reach Google, above their list), **Hymns**, the Contact page's **Messages**, and **GroupMe posts** (posting announcements).                                                                                                                              |
| **Reviewer** | Changes nothing. Reads the pages, sermons and their recordings, speakers, series, Media, bulletins, hymns, the menu links and Site settings, drafts and earlier versions included, and previews drafts with **Live Preview** (a sermon with **Preview**): for checking wording before it's published.                 |

Everyone signed in can change their own name, email and password, and everyone with a role sees who changed what they can see in the [activity log](#activity-log). The admin's menu and dashboard show each person only what their roles let them change (and, for a Reviewer, what they read); what they can read but not change opens read-only. The menu groups them by task: **Website** (**Pages**, **Media**, the **Home page**, **About page**, **Sermons page**, **Resources page** and **Contact page**, **Menu links** and **Site settings**), **Sermons** (**Sermons**, **Speakers**, **Series** and **Sermon audio**), **Office** (**Bulletins**, **Hymns**, **Messages** and **GroupMe posts**) and **Admin** (**Users**, **Activity** and **Old site records**), each group's place set in [`src/utilities/adminMenu.ts`](../src/utilities/adminMenu.ts). Forms have no **API** tab, which would show an item's raw data: a developer signed in reads it at `/api/<collection>/<id>` or `/api/globals/<slug>` instead. So **Edit** shows only beside **Versions**, never as a tab by itself (`hideApiTabs` in `src/payload.config.ts`). An account with **no role** can sign in, but sees only "Your account has no access yet. Ask an admin to give it a role." and a link to change its name or password, and can read nothing more than a visitor can, apart from its own account.

To add someone, an admin opens **Users → Create New**, enters their name, email and a temporary password, and picks their roles. A new account has only the roles picked: with none, it can do nothing until it's given one. Every account needs a name: the activity log shows it, and GroupMe announcements are signed with it. The new person then uses **Forgot password** on the sign-in page to choose their own. To change someone's roles, open their account and change **Roles**; it takes effect the next time they open a page in the admin.

A sign-in lasts a week (Payload's default is 2 hours), and the admin keeps renewing it while it's in use, so people sign in about once a week. A stolen session cookie would work for as long, so on a shared or lost computer, sign out, which ends that session at once; resetting a password with the emailed link also ends every session of that account.

The site always keeps at least one admin: the last admin can't remove their own admin role or delete their account. Give admin only to people who need it.

On an empty database, the first account made on `/admin` becomes an admin. In production the site allows that only while the web app's `ALLOW_FIRST_USER` setting is `true`, which only a brand-new site with nothing to restore needs: set it with `az webapp config appsettings set -g rg-cbc-website -n app-heedy36tgrl2q --settings ALLOW_FIRST_USER=true`, create the account, then remove it with `az webapp config appsettings delete -g rg-cbc-website -n app-heedy36tgrl2q --setting-names ALLOW_FIRST_USER`. (The next deploy removes it too.)

### Adding a role later

For developers. What each role allows is written in one place, [`src/access/roles.ts`](../src/access/roles.ts): which collections and globals it edits (adds, changes, deletes and publishes), which it may only add to, and which it reads. Every collection's and global's access, the admin's menu and dashboard, the dashboard's shortcuts and the site's own endpoints ask that file, so changing what a role does is a change there alone. To add a role:

1. Add it to `ROLES` in `src/access/roles.ts`: its label, a sentence for the role picker, and what it `edits`, `adds` and `reads`, by collection or global slug. Give new roles a place at the end, so the database only adds an option.
2. Make its migration (see [Changing the database's tables](#changing-the-databases-tables)): roles are a select field, so the new one is a new option of the `enum_users_roles` type, which the migration adds. Read it: it should only `ADD VALUE`.
3. Add it to the expectations in [`tests/int/roles.int.spec.ts`](../tests/int/roles.int.spec.ts), which check what each role can read, add, change and delete, and what the admin shows it, and to the table above.

A new collection or global needs the same: give every operation a rule from [`src/access/byRole.ts`](../src/access/byRole.ts) and `admin.hidden: hiddenUnlessReader(<slug>)`, then add its slug to the roles that work on it. Payload's own default lets any signed-in account, even one with no role, do anything with a collection whose access leaves an operation out; the roles tests fail for any collection or global that does.

Removing or renaming a role is a removal (add before you remove): first deploy code that treats it as the roles it becomes, with a migration that gives its accounts those roles; then, in a later pull request, a migration that deletes its rows and the option.

## Activity log

**Activity** in the admin (under **Admin**) lists who changed what on the website, and when, newest first: who did it and their account, what they did, the item, and which of its fields changed. Use **Filters** to see one person, one kind of item (say, Sermons) or one sort of change. The dashboard shows the latest ten under **Recent activity**, each item's sidebar has a **History of this item** link, and each account a **What this person changed** link.

What it records:

- **Changes** to pages, sermons, speakers, series, sermon audio, hymns, bulletins, media and its folders, the home, About, Sermons, Resources and Contact pages, Menu links and Site settings, GroupMe posts and accounts: creating, changing and deleting them, replacing an upload's file (listed as `file`), and restoring an earlier version. For pages, sermons and the home, About, Sermons, Resources and Contact pages it tells **Saved a draft**, **Published** and **Unpublished** apart, whether one item is published or many at once. A publish lists the fields that changed on the website since it was last published; a first publish lists none, since all of it is new. Restoring an earlier draft over a published item, other than with **Restore as draft**, takes the item off the website, and says so; the home, About, Sermons, Resources and Contact pages refuse such a restore instead (see **Publishing** under [The home page](#the-home-page)).
- **The speaker check:** an editor saying a recording is by its sermon's speaker (**The speaker is right**), or taking that back. The site taking it back by itself, when the sermon's speaker or the recording's file changes, isn't recorded.
- **Who did it**, by their name and email at the time, which stay if the account is later renamed or removed. Anyone can give their account any name, someone else's included, but no two accounts share an email, so the email in **Who** is what tells people apart (the **Account** column links to the account, under its current name). A change nobody signed in made says what made it: "a visitor" (the Contact page's form), "scheduled publishing (set up by …)", a script such as "the sermon import", the weekly snapshot ("the Sunday bulletin snapshot"), or "the system."
- **Signing in:** each sign-in; each failed one, and why (a wrong password, no account with that email, or the account is locked), with the email typed: in full when it's an account's, mostly hidden (`j***@gmail.com`) when it isn't, and not at all when it doesn't look like an email address, since it may be a password typed in the wrong box; an account locked after 5 wrong passwords in a row (nobody can sign in to it for 15 minutes, unless an admin unlocks it, which is recorded too); a password reset asked for, when a reset email went to an account; and a password reset with the emailed link. Anyone can ask for a reset by typing an address, but only the account's owner gets the link.
- **Messages from the Contact page,** only as "A visitor sent a message from the Contact page", and staff ticking **Replied** or deleting one, by the field's name only.

Who sees what: everyone with a role sees the changes to what their roles let them see in the admin (someone with only the Sermons role, the changes to sermons, recordings, speakers and series). Only admins see account changes (new accounts, role and password changes, deleted accounts), signing in and messages.

What it never records:

- **What was in a field,** only which fields changed: never the words of a page, a password, or who sent a message and what it said.
- **Automatic draft saves** of pages and the home, About, Sermons, Resources and Contact pages, which come every few seconds while someone types. The publish that follows says what changed.
- **Saves that change nothing.**
- **Sign-in attempts the site turns away before checking them:** more than 10 in 15 minutes from one address are told "Too many attempts" (see [`src/proxy.ts`](../src/proxy.ts)).
- **Changes made around the site's usual saving:** the old-site import's own records, and anything done straight in the database.

Nobody can change or delete an entry, admins included. Entries are kept for good; each is a few hundred bytes. The log starts on the day it was deployed: nothing from before then is in it.

Recording never gets in the way of a change: if an entry can't be written, the change is saved anyway, and the app's logs say "Couldn't add to the activity log". In the database, the log is the `activities` table.

## Deploying and rolling back

- **Deploy:** push to `main`. The "Deploy to Azure" workflow runs checks, applies `main.bicep`, builds and deploys. Pushes that only change Markdown files don't deploy. Pull requests only run the checks.
- **FFmpeg** isn't on App Service, so each release carries it, at `bin/ffmpeg`, for [cleaning up recordings](#cleaning-up-recordings). [`scripts/copy-ffmpeg.sh`](../scripts/copy-ffmpeg.sh) takes the Linux build inside the `imageio-ffmpeg` wheel on PyPI, checks it by SHA-256 and tries it on made-up sound, so a bad one stops the deploy; a pull request's tests use the same build. It's from PyPI because a published file there is never replaced, and its makers' own monthly builds are deleted after a while.
- **FFmpeg for the browser** is in each release too, at `public/ffmpeg/<version>/`, so an editor's browser can clean up recordings. It's the npm package [`@ffmpeg/core`](https://www.npmjs.com/package/@ffmpeg/core) 0.13.0 (FFmpeg 9.0.2, the server's version), unchanged but for the wasm being stored gzipped, and [`scripts/copy-browser-ffmpeg.mjs`](../scripts/copy-browser-ffmpeg.mjs) copies it there before `pnpm dev`, `build` and `build:ci`. It's licensed under the GNU GPL, version 2 or later, so its license and where its source is go with it ([`scripts/browser-ffmpeg/`](../scripts/browser-ffmpeg/)). Browsers keep it for good, since the version is in its address. **To move to a newer version:** give `@ffmpeg/ffmpeg` and `@ffmpeg/core` in `package.json` the same new exact version, and change it in [`src/sermons/sound/browser/core.ts`](../src/sermons/sound/browser/core.ts) and `README.txt` (a test fails until they agree). Then clean up a recording in a browser and listen to it.
- **A fresh cache.** Each build keeps its own copy of what pages read (Next.js' data cache), so a deploy starts with nothing cached: pages read the database and Google afresh (the warm-up below does it for the main pages). The old build keeps running for some seconds after the new one starts, and both write the same cache folder; each build's entries are filed under its own id ([`src/utilities/cache.ts`](../src/utilities/cache.ts)), so neither reads the other's.
- **Preflight.** Before the new build replaces the live site, the deploy starts it on GitHub's runner with the web app's own settings, against the live database (which lets the runner in only while the job runs: see [PostgreSQL](#postgresql)), and requires `/api/health`, `/admin/login` (followed through its redirects) and `/` to answer 200 ([`scripts/preflight.sh`](../scripts/preflight.sh), [`scripts/check-site.sh`](../scripts/check-site.sh)), then `/api/health/previews`, which has the build draw a small made-up bulletin page (see [Bulletin previews](#bulletin-previews)). A build that can't start, or can't draw previews, is never deployed, and the site keeps the build it has: the run fails at **Preflight** with the build's output, secrets masked. Before that, the build job checks the assembled package has what drawing previews needs and draws a page with it ([`scripts/check-preview-runtime.mjs`](../scripts/check-preview-runtime.mjs)).
  - **Time:** a minute or two when the build is good; up to about 5 minutes before it gives up on one that isn't.
  - **In a container.** The build runs in a Docker container (a pinned Node 24 image) that sees only its own folder and the app's settings: not the runner's files, processes or environment. So its code, every npm package in it, can't reach the job's Azure sign-in, its GitHub tokens or the tools later steps run: it gets what it gets on App Service. (A separate Linux user isn't enough, since the runner image leaves the Azure CLI's and Node's folders writable by everyone.) CI tests this on a stand-in release ([`scripts/test-preflight.sh`](../scripts/test-preflight.sh)).
  - **What it does to the database** is what the deploy would have done: Payload runs any new migrations and runs `onInit`. Jobs and email don't run on the runner. These stay even when the build is blocked, so a blocked build's new collections and indexes may need removing by hand if the fix renames or drops them. As with any deploy, a change must still work with the build before it, which the live site runs until the deploy.
  - **What it can't catch:** `main.bicep` changes, which the infra job applies first, and anything that only fails on App Service itself.
- **The zip deploy tries again** (up to 4 tries, 90 seconds apart, [`scripts/zip-deploy.sh`](../scripts/zip-deploy.sh)) when App Service's deploy service answers with a gateway error (HTTP 502, 503 or 504), a conflict with a deploy still finishing (409) or a dropped connection, and once when it reports a container start failure, which can be stale. It deploys the same zip each time, so a repeat is safe. Any other failure, and the last try's, fails the step at once and the rollback below takes over; the smoke test judges the site either way, so a retry can't pass a build that doesn't work. CI tests the retry rules ([`scripts/test-zip-deploy.sh`](../scripts/test-zip-deploy.sh)).
- **Automatic rollback.** Each build that passes the smoke test is kept as `last-good.zip` in the private storage account `strelheedy36tgrl2q`, whose key the website doesn't have (never as an Actions artifact: a build holds the app's keys; the build's artifact is deleted as soon as the deploy job has it). If the zip deploy started but the site then fails the smoke test, the deploy puts that build back and checks the site again; the run still fails, so GitHub emails about it. Canceling the run during the zip deploy or smoke test tries the same, but GitHub stops a canceled job after 5 minutes, which may cut it short: after canceling, check the site, and if it's broken, run the deploy again or roll back by hand. Rolling back restores only the code, not settings `main.bicep` changed.
  - **Smoke test:** [`scripts/check-site.sh`](../scripts/check-site.sh) on the live site: the same three addresses, each request giving up after 20 seconds, retried for up to 6 minutes.
  - **When the old build fails too,** the problem is more likely the database or Azure than the code; the rollback says so, and so does the preflight when the live site's health check fails as well.
  - **Rollback drill:** `gh workflow run "Deploy to Azure" -f rollback_drill=true` deploys as usual and then rolls back to the build it just kept, to show rolling back works.
- **Warm-up.** Once the smoke test has passed and the build is kept to roll back to (above), the deploy visits the main pages once: `/`, `/about`, `/sermons`, `/events`, `/bulletins`, `/resources`, `/contact`, and this year's and this month's events pages ([`scripts/warm-site.sh`](../scripts/warm-site.sh)). A new build loads each page's code on its first visit and starts with an empty cache, and the events pages wait for Google, so without this the first visitor to each page waited a second or two. It prints each page's status and time in the run's log, gives up on a page after 30 seconds, and never fails the deploy. The staging deploy does the same. CI tests it ([`scripts/test-warm-site.sh`](../scripts/test-warm-site.sh)).
- **Redeploy without code changes** (for example after changing a GitHub secret or variable): `gh workflow run "Deploy to Azure"`
- **Roll back by hand:** `git revert <bad commit>` and push. This keeps the current infrastructure and restores the old code. The automatic rollback doesn't change `main`, so after it, revert too, or the next deploy brings the bad code back (its preflight stops a build that can't start). If the rollback said the old build failed too, check the database and Azure before reverting anything: the code may be fine.
- **Never** use "Re-run all jobs" on an older workflow run. It re-applies that commit's `main.bicep`, including its app settings.

### Approving production deploys (optional, later)

The live site's deploy could also wait for someone's approval in GitHub before it changes anything: a GitHub environment `production` with required reviewers, and `environment: production` on `deploy.yml`'s `infra` and `deploy` jobs. A job in an environment signs in to Azure with a different subject (`...:environment:production`), so `id-cbc-website-github` would need a second federated credential for it, keeping `github-main` for the nightly backup, which runs outside any environment. Not set up.

## How pages are made

The web app has one processor core (App Service B1), and every page a visitor loads is made on it, so the site keeps the work for each page small:

- **Each visit makes the page.** The deploy builds with `pnpm build:ci`, which only compiles (`next build --experimental-build-mode compile`, as the build has no database to read) and prerenders nothing. So no page is cached whole: the server makes each one for each request, and the `revalidate` the home, About, Resources and Pages pages export (an hourly remake) does nothing on the live or staging site; only a full `pnpm build` uses it. What's cached is what pages read, in Next.js' data cache (`cached()` in [`src/utilities/cache.ts`](../src/utilities/cache.ts)): each read is kept until a save expires it (as each page's section below says), and most for at most an hour.
- **Links don't prefetch.** Next.js' links normally prefetch each page they point to as they come into view. For pages made for each request, that fetches only the outline of the page's route and its metadata (its title and description), never the page itself: a click still asks the server for the page, so it's no faster. Yet each prefetch is a render on the server, competing with visitors' pages: on 2026-12-19 a page made 8 to 22 of them as it loaded, 44 to 52 on a scrolled `/sermons`, many of them twice. So every link on the site is its own `Link` ([`src/components/Link`](../src/components/Link/index.tsx)), Next.js' link with prefetching off, and the linter turns away any other (`no-restricted-imports` in [`eslint.config.mjs`](../eslint.config.mjs)); the sermon and site search forms don't prefetch either ([`SearchForm.tsx`](../src/components/Sermons/SearchForm.tsx)). A click still changes the page without reloading it all, with one request to the server. A link may still ask to prefetch (`prefetch`), at a render each time it comes into view.
- **The admin bar only while previewing.** Payload's bar across the top of the site's pages for someone signed in (**Dashboard**, and **Exit preview mode** while previewing) asks the server who's signed in (`/api/users/me`) on every page it's on, for every visitor. So it's there only while someone previews drafts (draft mode, from **Preview** or the live preview), to leave the preview. Visitors, and editors who aren't previewing, never load it; the admin is at `/admin`.
- **A sermon's page** adds the date to its title when another published sermon has the same title. It checks against one cached list of the published sermons' titles, which saving a sermon expires, rather than searching the database for each page.

**To check it** on the staging site: open the browser's developer tools on the **Network** tab, signed out, and load a few pages. Loading a page makes no request with `?_rsc=` in its address or a `Next-Router-Prefetch` header, clicking a link makes exactly one `?_rsc=` request, and nothing asks for `/api/users/me`.

## Pausing the scheduled jobs

The jobs timer (`logic-jobs-heedy36tgrl2q`) runs everything the site does on a schedule: scheduled publishing, the Sunday bulletin snapshot, the bulletin previews, the calendar refresh, the daily clearing of empty Pages drafts and [cleaning up recordings](#cleaning-up-recordings) left waiting. To stop them all at once, say because a job is doing damage, switch it off:

```sh
az resource update -g rg-cbc-website -n logic-jobs-heedy36tgrl2q --resource-type Microsoft.Logic/workflows --set properties.state=Disabled --query properties.state -o tsv
```

or, in the Azure portal, open `logic-jobs-heedy36tgrl2q` and choose **Disable**. A run already going finishes (a few seconds). Check the timer's **Run history**: no new runs should start.

- **It stays off through deploys.** Each deploy reads the timer's state first and keeps it ([`scripts/jobs-timer-state.sh`](../scripts/jobs-timer-state.sh), the `jobsTimerState` parameter in [`main.bicep`](../main.bicep)).
- **Switching it back on:** the same command with `properties.state=Enabled`, or **Enable** in the portal.
- **Cleaning up recordings doesn't stop altogether.** One already going finishes, in some minutes, and saving a new recording or trim still starts one. An editor's browser still does its own. Only retries, and those waiting in line, stop until the timer is on again.
- **What's missed meanwhile.** Sermons scheduled to publish while it's off publish at its first run after it's back on. A Sunday snapshot that falls while it's off isn't taken later: upload that week's PDF by hand (see [A missing or wrong week](#a-missing-or-wrong-week)). So switch it back on before Sunday at 10:30 AM Eastern. Without the [calendar refresh](#the-calendar-refresh), the first events page to need the calendar snapshot once it's 15 minutes old reads all of it again, so changes still show within 15 minutes, on every events page at once, but a visitor sometimes waits a second or two for the calendar.

## Staging

The staging site is a test copy of the website, for trying out a branch or pull request on a recent copy of the real content before it reaches the live site: above all a change to the database's tables, whose migration then runs on real data first. It's at `https://app-staging-<unique>.azurewebsites.net` (the address is in each "Deploy to staging" run's summary), every page says it's the staging site, and search engines are kept away.

- **What it is.** Everything in the `rg-cbc-website-staging` resource group, made by the same [`main.bicep`](../main.bicep) as the live site, with `siteEnvironment=staging`: a B1 web app (`app-staging-<unique>`), a Burstable B1ms PostgreSQL server (`pg-staging-<unique>`) of its own, its own media and recordings storage accounts, its own secrets, and a jobs timer, so scheduled publishing works there too. It has none of the live site's alerts, backup account, backup check or log archive: it's refreshed from the live site's backups instead.
- **Who signs in.** The live site's editors and admins, with their own accounts, which a refresh copies without their passwords: each sets one there with **Forgot password?** (see [Signing in](#signing-in)). Two test accounts are there too, for the deploy's own check and for testers.
- **Cost:** about $30 a month: about $13 for the web app and $16 for the PostgreSQL server with its storage, plus the storage accounts, which cost about 2 cents a month for each GB of media and recordings copied into them.
- **It runs the last build that passed its preflight,** with no rollback. A ref that fails to build, or fails its preflight, never replaces what the staging site has; one that fails after the zip deploy stays, for looking into, until the next deploy. After a refresh, until a build passes, the site answers only "being refreshed" (see [Refreshing its data](#refreshing-its-data)). Nothing done on it reaches the live site, and it can't reach the live site's resources.

### Deploying a branch

```bash
gh workflow run "Deploy to staging" --ref main -f ref=<branch>
gh workflow run "Deploy to staging" --ref main -f ref=refs/pull/<number>/head   # a pull request
gh workflow run "Deploy to staging" --ref main -f ref=<branch> -f refresh_data=true   # with fresh data first
```

Always `--ref main`: the workflow ([`deploy-staging.yml`](../.github/workflows/deploy-staging.yml)), the scripts and `main.bicep` always come from `main`, and only `main` may use the GitHub environment `staging` and its secrets. `-f ref=` names the code to deploy: a branch, a tag, a full commit SHA, or `refs/pull/<number>/head` for a pull request. It takes about 10 minutes; the first run, which builds the site and adds the database's firewall rules, about 45. One run goes at a time: a run started while another is in progress waits for it, but only one can wait, so starting a third cancels the one that was waiting.

It deploys as the live site's deploy does (see [Deploying and rolling back](#deploying-and-rolling-back)): applies `main.bicep`, builds the ref with the staging site's address (assembled by the ref's own [`scripts/assemble-release.sh`](../scripts/assemble-release.sh), or `main`'s for a ref from before it), gives the [test accounts](#test-accounts) their passwords, starts the build on the runner against the staging database first (the preflight, where the ref's new migrations run), zip deploys it and checks that it answers, that `robots.txt` disallows everything and that pages send `X-Robots-Tag: noindex`. A ref's own `main.bicep` changes aren't applied: staging always gets `main`'s. When the ref is `main`, it also checks that the test admin can sign in; no other ref is sent a test account's password.

A ref from before the staging site's code (one that doesn't show the staging band) only gets the `robots.txt` the workflow writes: it sends `X-Robots-Tag: noindex` only from its `azurewebsites.net` address, and the run warns about it. It also sends email as the live site would, with the staging site's identity: password resets without "[Staging]", and forms' emails, which the refresh's placeholder addresses keep from reaching anyone on staff. Merge `main` into it before deploying it to staging with [a domain of its own](#a-domain-of-its-own-optional).

**If a run fails, start a new one** with the same command, not **Re-run failed jobs**: the build holds the staging site’s draft-mode and Server Actions keys, so each run deletes it as it ends, and a re-run of the deploy alone finds no build (“Artifact not found for name: staging-webapp”). A run whose data refresh already finished needs no `refresh_data=true` again.

Deploy only code you've read, a fork's pull request above all: it runs with the staging site's secrets and database. The job that builds it can sign in to nothing, and the deploy takes only the build's zip from it, so the ref's code runs only in the preflight's container and on the staging site itself.

### Refreshing its data

`-f refresh_data=true` replaces everything in the staging database with the live site's newest nightly dump, with people's details taken out, before deploying. Do it before trying out a migration, and to undo what a branch's migrations did to the staging database. The live site and its database aren't touched: the refresh reads only the backups.

1. It downloads the newest dump from the backup account and restores it into a throwaway PostgreSQL on GitHub's runner, never the staging site's.
2. There, [`scripts/staging-sanitize.sql`](../scripts/staging-sanitize.sql) takes people's details out, in one transaction that checks itself and stops at anything unexpected (below).
3. Once the ref has built (a ref that can't build leaves the staging site as it was), it replaces the staging site's build with a placeholder that answers "being refreshed", so no branch's code runs against the database while it's replaced, nor makes its migrations again afterwards, then empties the staging database ([`scripts/empty-postgres.sql`](../scripts/empty-postgres.sql)) and restores the result into it. It refuses any database but a `pg-staging-…` server's.
4. It makes the staging site's own storage accounts hold just the media (the bulletins' PDFs among them) and recordings (with their [cleaned-up copies](#cleaning-up-recordings)) that the sanitized data names, copied from the backups: never a file the live site has deleted, which the backups keep, and nothing from before the refresh that the data no longer names (files the live site has deleted since, or that were uploaded on the staging site). Only what's missing or has changed is copied, so after the first refresh it's quick. Then the speaker model. The run's summary gives counts only. The live site's storage is never written to; the staging site has no key to it.
5. The deploy then gives the [test accounts](#test-accounts) their passwords before the ref's build first starts. If the deploy fails, the next one, refreshed or not, adds them. Everyone else's password is gone after a refresh, so each person asks for a new one (see [Signing in](#signing-in)).

What the sanitizing takes out, and what it keeps:

- **Emptied:** every account's sessions and saved preferences; the [activity log](#activity-log); the Contact page's messages; voiceprints, which identify people by their voice (the staging site makes them again from the recordings when someone asks for speaker suggestions); GroupMe posts, which went to the church's members-only group and can name people and their news; and Payload's document locks, job queue (scheduled publishing, as the accounts that set it up) and scratch store.
- **Changed:** every account keeps its name, email address and roles, but nothing that signs in: its password becomes one that no password can match (its stored hash and salt become `staging: no password`, which Payload can't read as a hash at all), and any reset link, failed sign-ins and lock are cleared (accounts have no API keys). So that no staff address is in the copy, Site settings' "Contact form messages go to" becomes `forms@staging.example.test`.
- **Kept:** everything the site shows, with drafts and earlier versions (pages, sermons, speakers, series, recordings' and media's details, bulletins, hymns, the home, About, Sermons, Resources and Contact pages, Menu links and Site settings), who confirmed each recording's speaker, the old site's records and the migrations that have run.

The script lists every table the migrations make as emptied or kept, and every column of accounts as kept or changed, and stops if the database has one it doesn't know (a table newer than the dump, merged since the last nightly backup, has nothing to take out, so it's skipped). So a pull request that adds a collection must add its tables to one list or the other, and one that adds a field to accounts (or turns on API keys) must add its columns, clearing anything that signs in: until then its checks fail ([`tests/int/stagingSanitize.int.spec.ts`](../tests/int/stagingSanitize.int.spec.ts), which also runs it on a sample of accounts, and the **Tests on PostgreSQL** check runs the script on the migrated tables). Empty a table that holds anything a visitor or an account typed about a person.

A pull request whose migration drops tables takes them out of the lists. A dump made before that migration ran in production still has them, so it stops the script as tables it doesn't know: after deploying such a migration, run "Back up database" by hand before the next refresh. The refresh stops before it touches the staging site, so trying it first does no harm.

### Signing in

Everyone with an account on the live site has the same account on the staging site, as of its last refresh: the same name, email address and role. Its password isn't copied, so to sign in the first time, and again after each refresh:

1. Open `/admin` on the staging site and choose **Forgot password?** under the sign-in form (the sign-in page says so).
2. Enter your email address. The staging site emails you a reset link, with the subject "[Staging] Reset your Coloma Bible Church website password". The email says first that it's from the test copy.
3. Choose a password with the link. It works on the staging site only, until the next refresh; your password on the live site doesn't change. Use a different one from your live password: a branch being tried out runs on the staging site, and sees what's typed there.

Like the live site, it sends at most one reset email to an account every 15 minutes. An account made on the staging site lasts until the next refresh. Someone without an account on the live site can use a [test account](#test-accounts), or an admin can add them on the staging site.

The staging site sends the reset email and no other (see [What's switched off](#whats-switched-off)), once its identity may send email: a [one-time setup](#setting-it-up) by the Microsoft 365 admin. Until then, the reset email never arrives (or **Forgot password?** shows an error), and only the test accounts can sign in.

Anyone signed in to the staging site can see who has accounts (names, email addresses and roles), as on the live site, and so can every branch deployed there: deploy only code you've read.

### Test accounts

Every deploy to staging adds two accounts, or puts them back as they should be:

| Account                       | Role   |
| ----------------------------- | ------ |
| `staging-admin@example.test`  | Admin  |
| `staging-editor@example.test` | Pages, Sermons and Office |

They're for the deploy's own check that signing in works, and for testers without an account of their own. Their passwords are in the accounts file that [`scripts/setup-staging.sh`](../scripts/setup-staging.sh) made, `~/.cbc-website/staging-accounts.txt` on the computer it ran on, outside the repository, and in the staging environment's `STAGING_ADMIN_PASSWORD` and `STAGING_EDITOR_PASSWORD` secrets, which GitHub never shows again. Each deploy gives the accounts those passwords and just their roles, unlocks them and signs them out ([`scripts/staging-accounts.sh`](../scripts/staging-accounts.sh)), before the ref's build starts. To try another combination of roles, an admin can change the editor's on the staging site; the next deploy puts them back. Share the passwords only with people who test the site and may see who has accounts, and never in the repository, an issue or a pull request. Anyone signing in to a branch's build hands it the password they type, so sign in only to code you've read.

- **New passwords** (if they've been shared too widely, or the file is lost): `scripts/setup-staging.sh --new-passwords`, then deploy to staging. The old ones work until then.
- **Forgot password?** is no use for them: `example.test` addresses can't receive email. Use the passwords above.

### What's switched off

The web app's `SITE_ENVIRONMENT` setting is `staging` ([`src/utilities/siteEnvironment.ts`](../src/utilities/siteEnvironment.ts)), which switches these off in the code, and `main.bicep` withholds what they'd need anyway:

- **Email, but for password resets.** It sends the password-reset email that **Forgot password?** asks for, as the live site does, through Microsoft 365 as `no-reply@colomabible.org` with its own managed identity, with "[Staging] " before the subject and a first line saying it's from the test copy ([`src/email/adapter.ts`](../src/email/adapter.ts)). It sends nothing else: not the Contact page's messages (its form still keeps what's sent under **Messages**), nor a form's emails, nor anything else a branch's code asks Payload to send. For each of those it logs "Email not sent: the staging site sends only password-reset emails", with the number of addresses and the subject. Exchange lets its identity send only as `no-reply@colomabible.org`, as it does the live site's, and read no mail.
- **GroupMe.** It has no bot id, and the admin's form says posting is switched off.
- **Google.** It has no Google settings, and Google doesn't trust its identity: no Sunday snapshot (upload bulletins by hand to try them out). The admin says Google is switched off. It reads the church's public calendar only with an API key of its own, when it has one (below); without it, the events pages show their fallback, and the home, About and Contact pages show no service times (they come from the calendar: see [Weekly services and cancellations](#weekly-services-and-cancellations)). The copy of the weekly services the live site keeps for when Google is down isn't there either: the staging data refresh empties `payload_kv`, which holds it, so staging never shows times the live site read.
- **Search engines.** `robots.txt` disallows everything, every response has `X-Robots-Tag: noindex`, and every page a `noindex` meta tag. The workflow writes the `robots.txt` itself, so even a branch from before the staging site can't change it; such a branch sends the header only from the `azurewebsites.net` address (see [Deploying a branch](#deploying-a-branch)).
- **Saying so.** A yellow band at the top of every page, above the admin, and on the admin's sign-in page says it's the staging site.

### The calendar, with an API key

Google trusts only the live web app's identity, so the staging site can't sign in. The church's events calendar is public, though, so the staging site reads it with a Google API key instead: the same events, through the same code, as the live site shows. Only the calendar: never the bulletin Doc.

- **What the key can do.** It's made in the church's Google Cloud project `coloma-bible-church-website`, and restricted to the **Google Calendar API**, so it can only read calendars anyone may see; it can't read the bulletin Doc, change anything, or act as the service account. Like any key it's a secret all the same: anyone holding it could make requests that count against the project's free Calendar API quota.
- **Where it goes.** The `staging` environment's `STAGING_GOOGLE_CALENDAR_API_KEY` secret. The staging deploy hands it to `main.bicep` in its parameters file (never on a command line), which gives it to the staging web app as its `GOOGLE_CALENDAR_API_KEY` setting, with the live site's `GOOGLE_CALENDAR_ID`. The live site never gets it: it keeps reading as the service account. The site sends the key in a request header, not the address, and never logs it or shows it in the admin; Google's errors are written with `<API key>` in its place.
- **Without the secret** the staging site stays as before: no calendar, so the events pages show their fallback and the home, About and Contact pages show no service times, with the About page's rows showing only their names. To see the times there, set the secret.
- **Making it** (once, by whoever administers the Google project): in the [Google Cloud console](https://console.cloud.google.com/apis/credentials?project=coloma-bible-church-website), **Create credentials → API key**. Edit it: name it `staging calendar`, leave **Application restrictions** at **None** (App Service's outgoing addresses can change), and under **API restrictions** choose **Restrict key** and tick only **Google Calendar API**. Save, copy the key, then `gh secret set STAGING_GOOGLE_CALENDAR_API_KEY --env staging` and paste it when asked, and deploy to staging. The admin's check above the list of bulletins then says it reads the calendar "with an API key".
- **Changing or revoking it:** make a new key as above, set the secret, deploy to staging, then delete the old key in the console. Deleting the key alone stops the staging site reading the calendar at once: the check above the list of bulletins says the key can't read it, and the events pages show what they read last, for up to a day, as whenever Google fails, then their fallback.
- **If the calendar stops being public** (in Google Calendar, **Settings and sharing → Access permissions for events**, **Make available to public** with **See all event details**), the key can't read its events, and the staging site's events pages show their fallback (after what they read last, for up to a day). The live site, which reads as the service account, is unaffected.

### Who can do what

- **`id-cbc-website-staging`** (in `rg-cbc-website-identity`) applies `main.bicep` and deploys. It's a Contributor on `rg-cbc-website-staging` only, and GitHub can sign in as it only from a job in the `staging` environment, which only `main` may deploy to. The deploy's preflight runs the ref's build on a runner signed in as it, but in a container that can't reach the sign-in, as in the live site's deploy. That job takes only `release.zip` from the build's artifact, downloaded away from `main`'s scripts and checked for links and paths outside its folder, and holds no token that can change workflow runs: a last job of its own, which signs in to nothing, deletes the artifact.
- **`id-cbc-website-drill`**, the restore drill's identity, refreshes the data: it reads the backups' `database`, `media`, `sermons` and `voice-models` containers, and is a Contributor on `rg-cbc-website-staging` and `rg-cbc-website-drill`. The refresh job runs only `main`'s scripts and pinned tools, none of the ref's code.
- **The staging web app** holds only its own storage accounts' keys and database password, and the calendar's API key once it has one ([above](#the-calendar-with-an-api-key)): no key to the live site's storage or the backups. Its managed identity may only send email as `no-reply@colomabible.org` (Exchange's "RBAC for Applications", as for the live site; see [Email](#email)); it has no Azure roles, and Google doesn't trust it. The site's code sends only password resets with it, but a branch's code could send any email as that mailbox, to anyone: another reason to deploy only code you've read.
- **Its secrets** are the staging environment's, all starting `STAGING_` (`STAGING_PAYLOAD_SECRET`, `STAGING_PREVIEW_SECRET`, `STAGING_CRON_SECRET`, `STAGING_POSTGRES_ADMIN_PASSWORD`, `STAGING_ADMIN_PASSWORD`, `STAGING_EDITOR_PASSWORD`, and the optional `STAGING_GOOGLE_CALENDAR_API_KEY`), with the identity's client id as `AZURE_STAGING_CLIENT_ID`. Their names differ from the live site's, so a missing one stops the workflow rather than falling back to the live site's secret; only the calendar's key may be missing, which leaves the staging site's calendar switched off. The resource group is the `STAGING_RESOURCE_GROUP` repository variable.

### Setting it up

Once, by an Owner of the Azure subscription and admin of the repository, after [`scripts/setup-azure.sh`](../scripts/setup-azure.sh):

```bash
scripts/setup-staging.sh --dry-run   # what it would do
scripts/setup-staging.sh
gh workflow run "Deploy to staging" --ref main -f ref=main -f refresh_data=true
```

The script makes no resources that cost money: the resource group, the identity and its access, the `staging` environment with its secrets (made on your computer, handed to `gh` on its standard input, never shown), and the test accounts' passwords. It's safe to run again. The workflow's first run builds the site.

Then, once, so that people can [sign in](#signing-in) with their own accounts, the Microsoft 365 admin lets the staging web app's identity send the password-reset emails, after a deploy to staging from `main` has given the web app its identity. As for the live site (see [Email](#email)), it needs PowerShell 7.6+, the ExchangeOnlineManagement module and the Azure CLI signed in to the church's tenant:

```powershell
pwsh -File scripts/setup-email.ps1 -Admin <your Microsoft 365 admin address> -Staging
```

It gives the staging identity the live site's permission, limited the same way to `no-reply@colomabible.org`, and checks it can't send as anyone else. It changes nothing for the live site. Exchange can take up to two hours to let the first email through. Run it again if the staging site is ever taken down and set up again, which gives its web app a new identity.

### A domain of its own (optional)

To give it `staging.colomabible.org` instead of its `azurewebsites.net` address:

1. In Cloudflare's DNS for `colomabible.org`, add a `CNAME` record `staging` → `app-staging-<unique>.azurewebsites.net`, **DNS only** (gray cloud), and a `TXT` record `asuid.staging` with the web app's verification id, which this prints: `az webapp show -g rg-cbc-website-staging -n app-staging-<unique> --query customDomainVerificationId -o tsv`. Leave the `CNAME` DNS only for good: Azure can issue and renew the certificate only if it points straight at the web app.
2. Add the name, then a free certificate managed by App Service (the B1 plan includes it), and bind it:
   ```bash
   az webapp config hostname add -g rg-cbc-website-staging --webapp-name app-staging-<unique> --hostname staging.colomabible.org
   az webapp config ssl create -g rg-cbc-website-staging -n app-staging-<unique> --hostname staging.colomabible.org --query thumbprint -o tsv
   az webapp config ssl bind -g rg-cbc-website-staging -n app-staging-<unique> --ssl-type SNI --certificate-thumbprint <thumbprint>
   ```
   The certificate can take several minutes. If the second command prints nothing, wait, then get the thumbprint with `az webapp config ssl list -g rg-cbc-website-staging --query "[?subjectName=='staging.colomabible.org'].thumbprint" -o tsv`. DigiCert issues it, so if the domain ever gets `CAA` records, one must be `0 issue "digicert.com"`.
3. Once `https://staging.colomabible.org` loads without a certificate warning: `gh variable set STAGING_SITE_URL --body https://staging.colomabible.org`, then deploy to staging again, so the site uses its new address. Not before: the site calls itself at that address, and signing in there works only after this deploy.

Search engines stay away whatever its address, from any ref with the staging site's code; see [Deploying a branch](#deploying-a-branch) for older ones.

### Taking it down

There's no cheaper pause: the web app's plan costs the same stopped or running. To stop paying for it, delete it, and `scripts/setup-staging.sh` can bring it back later:

```bash
az group delete -n rg-cbc-website-staging
az identity delete -g rg-cbc-website-identity -n id-cbc-website-staging
gh api -X DELETE "repos/{owner}/{repo}/environments/staging"
gh variable delete STAGING_RESOURCE_GROUP
```

Then remove the drill identity's read access to the backups' `voice-models` container (`az role assignment list --all --assignee <the drill identity's principal id> -o table` lists it), the `staging` DNS records if there are any, and the accounts file. In Exchange Online PowerShell, remove the staging identity's permission to send email (`Get-ManagementRoleAssignment -Role 'Application Mail.Send'` lists it as `Website Mail.Send (app-staging-<unique>)`; remove it with `Remove-ManagementRoleAssignment`, and its service principal with `Remove-ServicePrincipal`): the deleted identity can't use it, but it's tidier gone.

## The live site's domain

The live site is `app-<unique>.azurewebsites.net` until the `SITE_URL` variable gives it another address. Search engines are let in only at `colomabible.org` and `www.colomabible.org` ([`search-hosts.json`](../search-hosts.json)), so the preview address stays out by itself. After either change below, the `azurewebsites.net` address still works, stays out of search engines, and accepts sign-ins, but emails link to the new address.

### The preview address

The [staging steps](#a-domain-of-its-own-optional), with `preview` for `staging`, `-g rg-cbc-website` and the live web app's name: add the `CNAME` and `TXT` records, add the name, create and bind the certificate, and once `https://preview.colomabible.org` loads, `gh variable set SITE_URL --body https://preview.colomabible.org` and `gh workflow run "Deploy to Azure" --ref main`.

### Launch day

Choose the site's address, `colomabible.org` or `www.colomabible.org`; the other one redirects to it. Prefer `www`: the current website permanently redirects the root to it, browsers remember that, and redirecting `www` back to the root could loop for returning visitors. Until step 2, `colomabible.org` and `www` stay as they are: they're the current website. Don't touch the `MX` or other `TXT` records, which email needs. `ftp` is a `CNAME` to the root, so it moves when the root's record changes, whichever you choose: if anyone still needs it, first give it an `A` record with the root's present address.

1. **Ahead of time**, add the `TXT` record for the chosen name, `asuid` for the root or `asuid.www`, with the verification id (the command above), then `az webapp config hostname add` with that name. Nothing changes for visitors.
2. **DNS.** Point the chosen name at the web app, **DNS only**. For the root: change its `A` record to the address that `az webapp config hostname get-external-ip -g rg-cbc-website --webapp-name app-<unique>` prints. For `www`: change its `CNAME` to `app-<unique>.azurewebsites.net`. The old website is now gone from that name. For the root, `www` moves too, being a `CNAME` to it, and gets errors until it redirects: do step 4 right away, before step 3.
3. **Certificate.** At once, `az webapp config ssl create` and `ssl bind` for the chosen name, as for staging. It can only be issued after step 2, so browsers warn for a few minutes. The root's certificate also needs the web app open to the internet (no IP restrictions), as it is.
4. **Redirect**, in Cloudflare. Set the other name's record to **Proxied** (orange cloud), so Cloudflare answers it with its own certificate: for `www`, its `CNAME` to `colomabible.org`; for the root, an `A` record to `192.0.2.1`, which is never reached. Then add a Redirect Rule (under **Rules**) from that hostname to the chosen one: 301, keeping the path and query.
5. **`SITE_URL`.** Once the new address loads, `gh variable set SITE_URL --body https://colomabible.org` (or `https://www.colomabible.org`, with no slash at the end), then `gh workflow run "Deploy to Azure" --ref main`. This opens the site to search engines.
6. **Check** both directions: `curl -sI <the new address>` shows no `X-Robots-Tag`, its `/robots.txt` lists the sitemaps, and `curl -sI https://preview.colomabible.org` shows `X-Robots-Tag: noindex`. Sign in and send a Contact page message at the new address. The preview address now refuses both, so remove its DNS records and hostname (`az webapp config hostname delete`), or redirect it too.

## Alerts

Alerts are emailed to the address in the `ALERT_EMAIL` GitHub variable (`gh variable set ALERT_EMAIL --body <address>`, then redeploy).

| Alert                      | Meaning and first steps                                                                                       |
| -------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Site down                  | The 5-minute jobs call failed twice in 15 minutes. Open the site, then check the logs.                        |
| Server errors (HTTP 5xx)   | 5 or more errors in 15 minutes. Check the logs for the error.                                                 |
| PostgreSQL CPU credits     | The PostgreSQL server has had almost no CPU credits for an hour, so it runs at a fifth of its speed and pages are slow. Usually a burst of visitors or a heavy import; it recovers once things are quiet. If it keeps happening, the next size up (Standard_B2s, in `main.bicep`) is faster, but costs several times as much: check the price first. |
| PostgreSQL storage         | The server's disk is over 80% full. At 90% Azure doubles it by itself; when that happens, raise `storageSizeGB` in `main.bicep` to match, or every deploy fails (a disk can't shrink). |
| PostgreSQL failed connections | 25 or more connections failed in 15 minutes. If the site is down too, the password it has may be wrong: redeploy (`gh workflow run "Deploy to Azure"`). If the site works, a workflow or script may have the wrong password, or someone is trying passwords from an address the firewall lets in, such as another app sharing the web app's addresses (see [PostgreSQL](#postgresql)); the long random password stops them. |
| Resource health            | Azure reports a resource in this group as unavailable or degraded. Usually an Azure-side problem.            |
| Service health             | Azure outages, planned maintenance and retirements affecting this subscription's services in Central US.     |
| Backup late                | The newest database dump is over 2 days old, or the check can't list the dumps. See [Backups](#backups).   |

## Logs

- **Live:** `az webapp log tail -g rg-cbc-website -n app-heedy36tgrl2q`
- **Recent, as a zip:** `az webapp log download -g rg-cbc-website -n app-heedy36tgrl2q --log-file logs.zip`
- **Archive (121 days):** in `stbakheedy36tgrl2q`, containers starting with `insights-logs-`. `insights-logs-appservicehttplogs` has every request, `insights-logs-appserviceconsolelogs` has the app's own output.

## Backups

| What                      | Where                                                       | Kept                                     |
| ------------------------- | ----------------------------------------------------------- | ---------------------------------------- |
| Database, daily dump      | `stbakheedy36tgrl2q` → `database/daily/`                    | 121 days (immutable for the first 120)   |
| Database, monthly dump    | `stbakheedy36tgrl2q` → `database/monthly/` (1st of month)   | 3 years                                  |
| Database, PostgreSQL's own backups | Inside the PostgreSQL server, restorable to any moment, in Central US only | 35 days                    |
| Media, deleted or replaced | `stheedy36tgrl2q` soft delete and versions                 | 120 days                                 |
| Media, nightly copy       | `stbakheedy36tgrl2q` → `media`                              | Indefinitely; replaced files' old versions 121 days |
| Recordings and cleaned-up copies, deleted or replaced | `staudheedy36tgrl2q` soft delete and versions         | 120 days                                 |
| Recordings and cleaned-up copies, nightly copy | `stbakheedy36tgrl2q` → `sermons`                            | Indefinitely; replaced files' old versions 121 days |

The "Back up database" workflow runs nightly at 08:17 UTC. It dumps the database to a `.dump` file (`pg_dump`'s own compressed format, which `pg_restore` reads). It proves the dump restores, into a throwaway PostgreSQL, and compares a random sample of the media and recording copies with their sources, byte for byte. Run it by hand before risky changes: `gh workflow run "Back up database"`. GitHub emails whoever last edited the workflow if a scheduled run fails.

PostgreSQL also keeps its own backups, for 35 days, from which Azure can make a new server as the database was at any moment in that time (see [The database](#the-database)). They stay in Central US; the nightly dumps are the copy that outlives the region.

Azure watches too, in case GitHub stops running the workflow: every 6 hours the `logic-backup-check-heedy36tgrl2q` Logic App lists the daily dumps, and the "Backup late" alert emails when the newest is over 2 days old. It lists them with a link that can only list that container and lasts a year from the latest deploy, so if nothing has been deployed for a year, the alert fires until the next deploy renews it.

The dumps contain password hashes and messages, so they're kept only in the backup account. Never attach them to workflow runs or commit them: this repository may become public. Don't share download links to the backup account.

Everything in `stbakheedy36tgrl2q` is immutable for 120 days, and the policy is **locked** (since 2026-10-29): deleting or overwriting anything in it fails for its first 120 days, whoever tries, a subscription Owner or someone with the account's key included. So neither a mistake, the website, nor someone who takes over the Azure subscription or GitHub can destroy a recent backup. Files that were there before the lock had their own policies locked the same day. Locking can't be undone: the 120 days can only be lengthened, and Azure won't delete the account while it holds protected files, so retiring it means stopping the backups and waiting 121 days. The delete lock stops the account from being deleted by mistake meanwhile.

The account is geo-redundant: Azure keeps a copy in East US 2, the region paired with Central US, so the backups survive the loss of Central US. If that happens, Microsoft fails the account over, or you can (`az storage account failover`), and the restore steps below then work as written.

## Restoring

### A deleted or replaced media file

1. In the Azure portal, open `stheedy36tgrl2q` → Containers → `media`, and turn on "Show deleted blobs".
2. For a deleted file, choose **Undelete**. For a replaced file, open the file's **Versions** tab and choose **Make current version**.
3. If it's older than 120 days, copy it back from `stbakheedy36tgrl2q` → `media`.
4. For a file whose item is still in **Media** (the file was replaced, not the item deleted), open the item in the admin, change its **Alt text** a little and **Save** (then change it back and save again, if you like). Browsers keep a Media file at the address a page gives it (for up to a year at the site's own address), which changes only when its item is saved (see [How pages show photos](#how-pages-show-photos)), so without a save, visitors who saw the wrong file could go on seeing it.

Sermon recordings work the same way, in `staudheedy36tgrl2q` → `sermons`, with the nightly copy in `stbakheedy36tgrl2q` → `sermons`.

### The database

1. Download a dump into a folder outside the repository, so it can't be committed by mistake. For example, the last one before the problem started:
   ```bash
   mkdir -p ~/cbc-restore && cd ~/cbc-restore
   az storage blob list --account-name stbakheedy36tgrl2q --auth-mode key -c database --prefix daily/ --query "[].name" -o tsv
   az storage blob download --account-name stbakheedy36tgrl2q --auth-mode key -c database -n daily/<name>.dump -f cbc.dump
   ```
2. Inspect it locally first, in a throwaway PostgreSQL 17. Start it, wait a few seconds, then:
   ```bash
   docker run -d --name cbc-restore -e POSTGRES_PASSWORD=dev postgres:17
   docker cp cbc.dump cbc-restore:/tmp/cbc.dump
   docker exec cbc-restore createdb -U postgres cbc
   docker exec cbc-restore pg_restore -U postgres -d cbc --no-owner --no-privileges /tmp/cbc.dump
   docker exec -it cbc-restore psql -U postgres cbc
   ```
   Remove it afterwards with `docker rm -f cbc-restore`.
3. Restore into production during a quiet time. Stop the web app (`az webapp stop -g rg-cbc-website -n app-heedy36tgrl2q`), so nobody uses the site while its database is empty, and switch off the jobs timer, `logic-jobs-heedy36tgrl2q` (see [Pausing the scheduled jobs](#pausing-the-scheduled-jobs); the backup check's Logic App can stay on). This needs PostgreSQL 17's `psql` and `pg_restore` (on Windows, from the PostgreSQL installer, choosing only its command line tools). From the repository's root:
   ```bash
   bash scripts/pg-firewall.sh open rg-cbc-website admin
   url=$(az webapp config appsettings list -g rg-cbc-website -n app-heedy36tgrl2q --query "[?name=='DATABASE_URL'].value | [0]" -o tsv)
   export PGSSLROOTCERT=system # or a PEM file's path; see "From your computer" in PostgreSQL
   psql "$url" -v ON_ERROR_STOP=1 -f scripts/empty-postgres.sql
   (cd ~/cbc-restore && pg_restore --dbname="$url" --no-owner --no-privileges --exit-on-error cbc.dump)
   bash scripts/pg-firewall.sh close rg-cbc-website admin
   ```
   The first and last lines let your computer reach the server, and then stop it (see [PostgreSQL](#postgresql)). `$url` says `sslmode=verify-full`, so `PGSSLROOTCERT` must be set, as in [PostgreSQL](#postgresql). `$url` is the site's database, password included: don't paste it anywhere. [`scripts/empty-postgres.sql`](../scripts/empty-postgres.sql) drops every table in it, with its rows, so check `$url` is the database you mean first: this is the step that can't be undone.
4. Start the web app (`az webapp start -g rg-cbc-website -n app-heedy36tgrl2q`). As it starts, it runs any migrations newer than the dump (a dump from before `drop_template_tables` is fine: the site drops those tables again as it starts). Then switch the jobs timer back on, as [Pausing the scheduled jobs](#pausing-the-scheduled-jobs) says (`properties.state=Enabled`, or **Enable** in the portal), and check that its **Run history** shows new runs. A deploy doesn't switch it on, and nothing alerts while it's off, with no scheduled publishing, Sunday bulletin, bulletin previews or calendar refresh. The accounts come back with the data, so the restore never needs a first account or the `ALLOW_FIRST_USER` setting (see [Accounts and roles](#accounts-and-roles)).
5. Delete `~/cbc-restore`: the dump holds password hashes and messages.
6. After restoring an older dump, [run the clean-up batch](#running-the-batch): it makes again any cleaned-up copy that the database names but storage no longer has, and any made since the dump.

**From PostgreSQL's own backups**, for a moment in the last 35 days that no dump has: `az postgres flexible-server restore -g rg-cbc-website -n pg-restore-<date> --source-server pg-heedy36tgrl2q --restore-time <UTC time, like 2026-12-01T09:00:00Z>` makes a new server, with the database as it was then and the same password. Dump it to `~/cbc-restore/cbc.dump`, where step 3 reads it (with `PGSSLROOTCERT` set as in step 3, `mkdir -p ~/cbc-restore && (cd ~/cbc-restore && pg_dump --format=custom --file=cbc.dump "<the site's $url, with pg-restore-<date> as the server>")`; if it can't connect, add a firewall rule for your address with `az postgres flexible-server firewall-rule create`), restore that dump as in steps 3 to 5, then delete the new server (`az postgres flexible-server delete -g rg-cbc-website -n pg-restore-<date>`), which costs money while it exists.

The restore drill rehearses this every month. Still, practice it yourself against a local database now and then, so it's familiar before it's needed.

## Rebuilding from scratch

For when the resource group or the subscription is lost, or the site moves to another subscription. Everything but the content is rebuilt from the repository; the content comes back from the backup account (`stbakheedy36tgrl2q`, or wherever its copies are).

You need to be an Owner of the Azure subscription and an admin of the GitHub repository, with the Azure CLI, GitHub CLI and Node.js installed and signed in.

1. **Build the site, empty.** From the repository's root:

   ```bash
   scripts/setup-azure.sh --alert-email webmaster@colomabible.org
   ```

   It creates the resource groups and the deploy identity, sets the repository's secrets and variables, runs the "Deploy to Azure" workflow and adds the delete locks. Add `--resource-group <name>` to build into a new resource group (its resources get new names). The script generates the `POSTGRES_ADMIN_PASSWORD` secret if it's missing, and the deploy makes the PostgreSQL server.

   The deploy starts the site once, which makes its tables. Then stop it until the database is restored, so nobody uses an empty site: `az webapp stop -g <resource group> -n <web app>`. Don't create an account on `/admin` or set `ALLOW_FIRST_USER`: everyone's accounts come back with the database.

2. **Restore the database** as in [The database](#the-database) above, steps 1 and 3 to 5, with the new resource group and web app names in place of the ones there, downloading from the old backup account. The web app is already stopped. There too, switch the new jobs timer off first and on after (`az resource list -g <resource group> --resource-type Microsoft.Logic/workflows -o table` shows its name, which starts `logic-jobs-`).

3. **Restore the media and recordings** from the backup account's copies, with a read SAS on the source container and a write SAS on the destination container (`az storage container generate-sas`, as in [`backup.yml`](../.github/workflows/backup.yml)):

   ```bash
   azcopy copy "https://<backup account>.blob.core.windows.net/media/*?<sas>" "https://<media account>.blob.core.windows.net/media?<sas>" --recursive
   azcopy copy "https://<backup account>.blob.core.windows.net/sermons/*?<sas>" "https://<audio account>.blob.core.windows.net/sermons?<sas>" --recursive
   ```

4. **Email and Google.** The new web app has a new identity, so run `scripts/setup-email.ps1` again (see [Email](#email)), and `scripts/setup-google.sh` (see [Google](#google)).

5. **The domain.** Set it up on the new web app as in [The live site's domain](#the-live-sites-domain). Until `SITE_URL` is `colomabible.org` or `www.colomabible.org`, search engines are kept away.

6. **Check** that `/api/health` answers, editors can sign in (everyone's sessions ended with the old `PAYLOAD_SECRET`), a sermon plays and `/podcast.xml` lists episodes. Then run "Back up database" by hand, and update the names in [What's where](#whats-where).

## The restore drill

On the 3rd of every month, the "Restore drill" workflow ([`restore-drill.yml`](../.github/workflows/restore-drill.yml)) proves that the backups bring the site back. It restores the newest nightly dump. In the empty resource group `rg-cbc-website-drill`, it:

1. Builds a copy of the site from `main.bicep`, with `drill=true`: no alerts, scheduled jobs or backup account, but a PostgreSQL server of its own, with a random password. Only the workflow's own runner can reach the copy's web app. The copy's database takes connections from the runner and from anywhere in Azure, any customer's address included, since its web app has too many possible addresses to list; its long random password, which the workflow never puts on a command line, is what keeps others out for the hour or so it exists.
2. Restores the dump into the empty database first, then starts the copy, which runs any migrations newer than the dump, as the site would after a restore.
3. Checks that the backup account has every media file and recording (cleaned-up copies included) the restored database names, then copies the media and the newest recordings into the copy.
4. Checks that pages, sermons, the podcast feed and playback work, and that signing in works, as a temporary admin it adds straight to the copy's database.
5. Deletes everything in the resource group ([`scripts/empty-drill-group.sh`](../scripts/empty-drill-group.sh)), even when an earlier step fails or times out. That script refuses any resource group whose name doesn't end in `-drill`.

It takes about an hour, and the copy's database, billed by the hour, costs a few cents for it. The run's summary says which dump it restored and what it checked, with counts only. GitHub emails whoever last changed the workflow when a scheduled run fails. To run it by hand: `gh workflow run "Restore drill"`.

It signs in to Azure as `id-cbc-website-drill`, which can manage only `rg-cbc-website-drill` and read the backup account's `database`, `media` and `sermons` containers (not its logs). [`scripts/setup-azure.sh`](../scripts/setup-azure.sh) sets it up. It also refreshes the [staging site](#staging)'s data, for which [`scripts/setup-staging.sh`](../scripts/setup-staging.sh) lets it manage `rg-cbc-website-staging` and read the backups' `voice-models` container too. Like the deploy identity, it trusts any workflow run on `main`, so the jobs that sign in run no third-party JavaScript: the site is built in a job that can't sign in, as in the deploy. The deploy's preflight runs the built site, but in a container with only the app's settings, which can't reach the job's sign-in.

If the "Delete the copy" step fails, delete what's left by hand (`az resource list -g rg-cbc-website-drill`): a copy's PostgreSQL server costs about 60 cents a day.

Once the repository is public, GitHub turns off scheduled workflows after 60 days without activity in it, without telling anyone. That would stop the nightly backups as well as the drill. If a scheduled run is overdue, check the Actions tab and turn it back on with `gh workflow enable "Back up database"` and `gh workflow enable "Restore drill"`.

## If the site is hacked

1. **Don't delete anything.** Request logs are already archived in the backup account.
2. **Rotate every key and secret** (below). This signs everyone out and cuts off anything the attacker took.
3. **Fix the cause**, usually a dependency update (see Dependabot alerts in the repository's Security tab), and deploy. If the attacker may have had Azure access, first delete `releases/last-good.zip` in `strelheedy36tgrl2q`, so a failed deploy can't roll back to a build they planted; the next good deploy keeps a new one.
4. **Review admin users** in Payload and remove anyone unexpected.
5. **Restore** the database and media from before the problem started, if content was changed.
6. Check who has access to the GitHub repository and the Azure subscription.

## Rotating keys and secrets

The site returns errors for a few minutes, until the redeploy finishes, and all editors are signed out.

```bash
# New app secrets (values are generated and never shown)
for s in PAYLOAD_SECRET PREVIEW_SECRET CRON_SECRET; do
  node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))" | gh secret set $s
done
# A new PostgreSQL password: the deploy sets it on the server and in the site's settings together
openssl rand -base64 32 | tr -d '/+=\n' | gh secret set POSTGRES_ADMIN_PASSWORD
# New media and recording storage keys
az storage account keys renew -g rg-cbc-website -n stheedy36tgrl2q --key primary
az storage account keys renew -g rg-cbc-website -n stheedy36tgrl2q --key secondary
az storage account keys renew -g rg-cbc-website -n staudheedy36tgrl2q --key primary
az storage account keys renew -g rg-cbc-website -n staudheedy36tgrl2q --key secondary
# Rebuild the app settings with the new values
gh workflow run "Deploy to Azure"
```

The GroupMe bot's id can't be renewed this way: replace the bot as in [Changing the bot id](#changing-the-bot-id).

The [staging site](#staging)'s secrets are its own: to renew one, delete it (`gh secret delete STAGING_PAYLOAD_SECRET --env staging`, say) and run `scripts/setup-staging.sh`, which makes any that's missing, then deploy to staging. Its storage keys renew as above, in `rg-cbc-website-staging`.

## The home page

**Home page** in the admin holds what the home page says, and its photos, in tabs in the order the page shows them: the top of the page, the mission (only a note: see below), What to expect, Our community, and the headings of the three colored boxes near the bottom. Editors change the words and choose photos; they can't remove, add or reorder the page's sections, which the design fixes.

**The mission** in the navy band under the photo is written once, in **About page > Why and who > Why we exist**, and the home page shows the About page's *published* words (so Home's live preview doesn't show an About draft, and publishing the About page updates the home page too). Home's **Mission** tab only says so. The old Home page field is hidden and no longer read; its column stays for now, since the previous build still reads it during a deploy, and a later release drops it. **What to expect** stays its own words, which echo the About page's Morning Worship lines (**About page > Services**): when you change one, look at the other.

What comes from elsewhere, by itself:

- **The service times** at the top: the same services as the About page's **Services** rows, in their order (so the Contact page's list is the same), each as "Morning Worship · Sun 11:00 am", with names, days and times from the church's Google Calendar, so there are no short names. The box is left out when there are none to show (for example before the calendar has ever been read). A line wraps in its name, never inside the day and time, and the dot between them is hidden from screen readers. A change in Google Calendar reaches the page within 15 minutes, and the page's description for search engines, which lists the times as "Sundays 9:45 am, 11:00 am and 6:00 pm; Wednesdays 6:30 pm", follows it (see [Weekly services and cancellations](#weekly-services-and-cancellations)). The 5-minute calendar refresh also keeps a copy for when Google can't be read (see [The calendar refresh](#the-calendar-refresh)).
- **This Week's Bulletin:** the newest Sunday in **Bulletins** (see [the Sunday snapshot](#the-sunday-snapshot)), a picture of its first page (see [Bulletin previews](#bulletin-previews)) linked to its PDF, with a link to the earlier ones.
- **Most Recent Sermon:** the newest published sermon that has a recording, with a play button. Until a new sermon's recording is uploaded, the one before it shows. It's the same sermon as the Sermons page's latest sermon, shown the same way: its title, speaker and day, and once a visitor has started it, the time left.
- **New Hymns:** the three newest in [Hymns](#hymns).

**Photos:** each photo left empty uses one built into the site, from Pexels (free under the Pexels License; who took each is in `src/HomePage/images/credits.ts`). Choosing a photo from Media replaces it. Its **Alt text** in Media describes it for people who can't see it, and its focal point keeps the important part in view where it's cropped. The photo at the top of a page is the exception: it's only a backdrop, and the heading over it says what the page is, so screen readers skip it and its alt text isn't read (on every page, and in Pages). Only images can be chosen.

**Publishing:** changes are drafts until **Publish**. The live preview beside the form follows the draft as you type, and **Preview** opens it in a tab of its own; only people signed in see drafts. A publish shows on the site at once. To go back to an earlier version, open **Versions** at the top of the form, choose one marked **Previously Published**, and **Restore this version**: it's on the site at once. A version marked **Draft** or **Autosave** can't be restored while the page is published, as it would take the page off the site: the admin says there was a problem restoring it. Copy what you need from it into the form and publish instead. The fixed pages can't be unpublished in the admin: where **Unpublish** would be, the three-dot menu says how to go back to an older version. Until the Home page is first published, the site shows the words it started with (`src/HomePage/defaults.ts`), which are also what the admin's form starts with. A button's address is a page on the site, starting with `/` (like `/about#services`), or another website, starting with `https://`.

The page is made for each visit (see [How pages are made](#how-pages-are-made)); what it shows is cached, and refreshed when the Home page is published, a photo in Media changes, Site settings change, or a sermon, bulletin or hymn changes, and at least hourly otherwise. The service times follow the calendar on their own schedule (above).

## The About page

**About page** in the admin holds what `/about` says, and its photos, in tabs in the order the page shows them: the top of the page, Why and who (the navy and orange bands), Services, What we believe, Constitution, the Invitation band at the bottom, and Search engines and sharing. As on the home page, editors change the words and photos, not the page's sections. The big words WHY, WHO, SERVICES and WHAT are part of the design and fixed. The Home page's buttons link to its **Services** (`/about#services`) and **What we believe** (`/about#beliefs`) sections.

- **Services:** one row for each of the church's regular services, in the order people see them, each with one to three short lines and a photo. One line shows as a sentence, two or three as a list. **These rows decide which services the home page's Service Times, the Contact page's Join us and the page's description for search engines list, and in what order**: exactly these, so the home and Contact pages never list a service this page doesn't. Each row's name, day and time come from the church's Google Calendar (below), so a change is made there, once, and every page follows within 15 minutes ([Weekly services and cancellations](#weekly-services-and-cancellations)). There is no name or time to type here (the old **Name on the About page** is gone: the name is the calendar's title).
  - **Service** is a list of the weekly services on the calendar now, each as "Morning Worship · Sun 11:00 am" (placeholder "Pick a service"; all-day ones as "Sun, all day"). It's the list the home page's weekly services come from, over the next 120 days: a weekly event shows once it's meeting within the next week and until its last date. The row remembers the service as it was when picked (its title, day and time, in `calendar_service`) and looks it up on every visit ([`src/AboutPage/serviceRows.ts`](../src/AboutPage/serviceRows.ts)): by all three, then by the same title at the nearest time, then by the same day and time when only one unclaimed service is there. The row's **label** in the admin shows the service as the calendar has it ("Morning Worship · Sun 11:00 am"); comparing versions names it from the stored pick, without asking the calendar.
  - **Under the list,** warnings never stop a save or a publish: "On the calendar this is now Lord’s Day Worship · Sun 11:00 am, which the page shows. Saving keeps it that way." (a renamed or moved service); "The website can’t read the church’s Google Calendar right now. This list is what it read on …" (the saved copy); and "The website hasn’t read the church’s Google Calendar yet, so this list is empty. Your choice is kept." (never read).
  - **Following.** Saving the About page (a draft or an autosave too) stores each followed row's service as the calendar has it now, so the row keeps following it however it changes next. If the calendar can't be read, the rows stay as they were and the save goes ahead.
  - **A row the pages leave out** gets a warning too, as soon as the pick is made: one with no service ("No service is picked, so the page leaves this row out. Pick the service this row is about, from the church’s Google Calendar."), one no longer on the calendar ("This service is no longer on the church’s Google Calendar, so the page leaves this row out. Pick another, or delete the row.") and one another row already shows ("Another row already shows Morning Worship · Sun 11:00 am, so the page leaves this row out. Pick a different service, or delete this row."). The page can still be published, without that row, and nothing is warned of when the calendar has never been read. The usual cause of "no longer on the calendar" is renaming an event and changing its time in one edit (see [Weekly services and cancellations](#weekly-services-and-cancellations)). Once the page is published, the **Weekly services** line in [the connection check](#checking-the-connection) names such rows too.
  - **Left out, never broken.** A page never fails for a row's service: a row with no service, a gone row and a repeated one are left out of this page and the home and Contact pages; with the calendar never read, a row shows its stored title without a day or time, and the home and Contact pages show no times.
  - The starting rows (`src/AboutPage/defaults.ts`) pick the four services by their calendar titles, days and times.
- **Photos:** each photo left empty uses one built into the site, from Pexels (free under the Pexels License; who took each is in `src/AboutPage/images/credits.ts`). A row of one of the four starting services keeps that service's photo, whatever the row's place: the photo follows the service's title (Sunday School, Morning Worship, Evening Worship, Bible Study and Prayer Meeting, as the calendar has it now, or as the row stored it), else its day and time, so a rename in Google Calendar keeps the photo too. Any other service takes one they don't use, and a fifth or sixth service reuses them in order. Choosing a photo from Media replaces it, as on the home page. On the pages' **Photo rows** sections, leave a regular service's time out of the **Second line**, and add an **Invitation** section with a button to `/about#services`, where the times follow the church's Google Calendar.
- **The address and phone number** at the bottom are the footer's, from **Site settings**.

**Empty drafts clear themselves.** Opening **Pages → Create New** saves a draft at once, so a page abandoned before anyone types a title stays in the list as `<No Title>`. A daily job (8:17 UTC, which is 3:17 or 4:17 AM in Coloma, [`tidyEmptyDrafts.ts`](../src/collections/Pages/tidyEmptyDrafts.ts), run by the same Logic App calls as the other [scheduled jobs](#pausing-the-scheduled-jobs)) deletes the Pages that were never published, are still as Create New made them, and haven't changed for over a day. A page with a title, any other content (words or a photo in its heading, a second section, words for search engines), any published version (even if unpublished since), or a change within the day is never touched. A page is judged by its latest draft, autosaves included. These deletions leave no [activity log](#activity-log) entry; the job's own runs show under **Payload Jobs**, and the server log says how many it deleted. Its migration only adds the job's name to the jobs' task names.

**Publishing** works as on the home page: changes are drafts until **Publish**, the live preview and **Preview** show the draft to people signed in, and a publish shows on the site at once. Until it's first published, the site shows the words it started with (`src/AboutPage/defaults.ts`). To go back to an earlier version, restore one marked **Previously Published**: it's on the site at once. Restoring one marked **Draft** or **Autosave** is refused while the page is published, because Payload writes a restored version over the published page, so a draft would take the page off the site (`refuseDraftRestore` in `src/utilities/pageGlobal.ts`). The same holds for the home, Sermons, Resources and Contact pages. Nor can any of the five be unpublished in the admin: the three-dot menu says how to go back to an older version instead. The page is made for each visit; what it shows is cached, and refreshed when the About page is published, Site settings change or a photo in Media changes, and at least hourly otherwise.

## The Sermons page

**Sermons page** in the admin holds the words and photo of `/sermons`, in tabs in the order the page shows them: **Top of the page** (the heading and photo), **Latest sermon** (the navy band's heading and a short introduction), **Sermon archive** (the heading over the list of all sermons, and an introduction under it, which the design doesn't have, so it starts empty and shows nothing until someone writes one) and **Search engines and sharing**, whose description and picture serve every page of the list, searches included. The rest fills itself in from [Sermons](#sermons):

- **The latest sermon:** the newest published sermon that has a recording, with a play button. Until a new sermon's recording is uploaded, the one before it shows (the archive below lists the new one already). It's the same sermon as the home page's Most Recent Sermon, shown the same way: its title, speaker and day, and once a visitor has started it, the time left. It shows only on the first page of the list, newest first, when nobody is searching or filtering.
- **The sermon archive:** every published sermon, a page at a time, with the search, the filters and the **Browse by series, speaker or service** links, whose words are fixed.

Screen readers say "Sermons:" before the heading at the top, so the page's main heading names the page whatever it says ("Sermons: Listen Now"); that's fixed in `src/SermonsPage/components/SermonsHero.tsx`. The photo left empty uses one built into the site, from Pexels (credit in `src/SermonsPage/images/credits.ts`). **Publishing** works as on the home page, with the words it started with in `src/SermonsPage/defaults.ts`. The page is made for each visit, since its address carries the search; what it shows is cached, and refreshed when the Sermons page is published, a photo in Media changes, or a sermon changes, and at least hourly otherwise.

## The Resources page

**Resources page** in the admin holds only the words and photo of `/resources`: the heading and photo at the top, the headings of the **New Hymns** and **Latest Bulletins** bands, and what search engines and shared links show. The rest fills itself in:

- **New Hymns:** the three newest in [Hymns](#hymns). A hymn with a YouTube link shows its video's picture with a play button; one without shows its title in a plain box. Nothing from YouTube loads until a visitor clicks play: the site's server fetches the pictures from YouTube (`i.ytimg.com`, allowed in `next.config.ts`), and the player is YouTube's privacy-enhanced one (`youtube-nocookie.com`), with a **Watch on YouTube** link beside it. If a Content-Security-Policy `frame-src` is ever added, it must allow `https://www.youtube-nocookie.com`.
- **Latest Bulletins:** the three newest Sundays in **Bulletins** (see [the Sunday snapshot](#the-sunday-snapshot)), newest first, each a picture of its first page (see [Bulletin previews](#bulletin-previews)) linked to its PDF, and a **View All Bulletins** button to `/bulletins`.

The photo left empty uses one built into the site, from Pexels (credit in `src/ResourcesPage/images/credits.ts`). **Publishing** works as on the home page, with the words it started with in `src/ResourcesPage/defaults.ts`. The page is made for each visit; what it shows is cached, and refreshed when the Resources page is published, a photo in Media changes, or a hymn or bulletin changes, and at least hourly otherwise.

## The Contact page

**Contact page** in the admin holds the words and photo of `/contact`, in three tabs: **Top of the page** (the heading and photo), **Words on the page** (a short introduction and an optional note, shown in a highlighted box, such as how to reach the pastor; empty the note to show no box) and **Search engines and sharing**. Under the facts and the map is a form for sending the church a message (see [Messages from the Contact page](#messages-from-the-contact-page)); its words are fixed.

The facts on the page aren't in the Contact page: the **address** (with a **Get directions** link to Google Maps), **phone number** (tapping it calls) and **email address** (tapping it writes) come from **Site settings**, so they're changed in one place, and a fact left empty there is left out of the page. The **Join us** list of services is the home page's **Service Times**, drawn by the same component (`ServiceTimeList`, `src/components/ServiceTimes`): the About page's **Services** rows, in their order, each as "Morning Worship · Sun 11:00 am", with names, days and times from the church's Google Calendar (see [Weekly services and cancellations](#weekly-services-and-cancellations)). It's left out when there are none to show. The map is the footer's (`ChurchMap` in `src/components/ChurchMap`), named for screen readers with Site settings' address; see [The menu and the footer](#the-menu-and-the-footer).

The photo left empty uses one built into the site: the chapel picture from the About page (credit in `src/AboutPage/images/credits.ts`). **Publishing** works as on the home page, with the words it started with in `src/ContactPage/defaults.ts`. The page is made afresh for each visit, since its form carries the time it was made; what it shows is cached, and refreshed when the Contact page is published, when Site settings or a photo in Media changes, when the About page is published, and at least hourly otherwise.

### Messages from the Contact page

Anyone can send the church a message with the form on `/contact`: their name, email address, phone number (optional) and the message, up to 5,000 characters. The form says their details are used only to reply. It works without JavaScript too: the page reloads and says the message was sent, or why it wasn't (in that case, a message that's turned away has to be typed again).

- **Where messages go.** Each message is saved under **Messages** in the admin, then emailed to `info@colomabible.org` from `no-reply@colomabible.org`, with the subject "Website message from" and the visitor's name. Replying to the email goes to the visitor, not to the website. An admin can send them to another address with **Site settings → Contact form messages go to** (one address; empty means `info@colomabible.org`); only admins see that setting. The code's default is `DEFAULT_MESSAGE_RECIPIENT` in [`src/messages/email.ts`](../src/messages/email.ts).
- **The Messages list** shows when each came, the name, the email address, whether it's been answered and whether it was emailed to the church, newest first; **Search** finds a name, address or words in a message. Accounts with the Office or Admin role can read them; nobody else can read or list one, and nobody can add one except through the form. Open one and tick **Replied** once someone has answered, so nobody answers twice. What the visitor sent can't be changed. The dashboard links to the list under **Common tasks**.
- **Spam protection,** which real people never notice ([`src/messages/endpoint.ts`](../src/messages/endpoint.ts)):
  - a hidden field that only robots fill in: such a message is dropped, though the robot is told it was sent;
  - the page signs the time it was made (with `PAYLOAD_SECRET`), and a message sent within 3 seconds of that, or from a page open over a day, or without the page's signature, is turned away with a request to send it again (with JavaScript, pressing **Send message** again works);
  - a name can't contain a link, and a message can have at most 3;
  - one address can send at most 5 messages in 15 minutes ([`src/proxy.ts`](../src/proxy.ts)).
- **Keeping messages.** A message is kept until someone deletes it, and after that in the database's backups for as long as they're kept: 121 days for the daily dumps, 3 years for the monthly ones (see [Backups](#backups)). Delete old ones you no longer need: open one, or tick several in the list, and **Delete**. The [activity log](#activity-log) records only that a visitor sent a message, never who or what, and the app's logs only its number.
- **If the emails stop arriving,** nothing is lost: every message is still saved. A message whose email failed has **Emailed to the church** unticked (in the message, and in the list's column of that name), and the app's logs say "Couldn't email message …" with the reason. Answer those from the admin, then fix the email as in [Email](#email): usually the web app's identity lost its permission to send (`ErrorAccessDenied`), which `scripts/setup-email.ps1` restores. A message whose email went out but never arrived can be traced in Exchange's **Message trace**.

## The menu and the footer

The site's main links are kept in one place: **Menu links** in the admin, under **Website** (on the dashboard, **Change the links at the top and bottom of the website in Menu links**). Its slug and its tables are still called `header`. They show in the menu at the top of every page, left to right (on a phone, behind the ☰ button), and in the footer at the bottom, top to bottom after **Home**, with the same words in the same order, so the two can't drift apart.

- **A link** has its words, where it goes (`/` and a page on the site, like `/about`, or `https://` and another website, as a button's address) and whether it opens in a new tab, which holds in both places. A link missing its words or its address is left out rather than shown broken. There can be six.
- **Home** comes first in the footer by itself (`footerLinks` in `src/Header/navLinks.ts`); the logo, at the top and in the footer, goes to the home page too. If one of the links already goes to the home page (`/`), the footer shows it where it is instead of adding a second Home.
- **The rest of the footer** comes from **Site settings**: the address (with **Get directions**) and the phone number, as on the Contact page.
- **The map,** in the footer and on the Contact page, is one Google Maps embed (`MAP_EMBED_URL` in `src/components/ChurchMap/index.tsx`), pinned to where the church is today: it doesn't follow Site settings' address, so if the church moves, a developer remakes it (Google Maps, the church, **Share → Embed a map → Copy HTML**, and the iframe's `src` goes in `MAP_EMBED_URL`). Its name for screen readers is made from Site settings' address. It loads only when it comes within 300px of the screen, so a page's first screen never waits for Google; until then its box keeps its place. Without JavaScript it's in the page from the start. The Contact page shows its own, larger copy beside the church's facts, so the footer's is left out there (`data-page-map`, in `globals.css`) and never loads.
- **A save shows at once,** at the top and the bottom alike: both read the same cached copy of Menu links, which saving it expires.

## Pages

**Pages** in the admin holds the site's extra pages, such as About the Pastor or Missions: anything that isn't one of the fixed pages (home, About, Sermons, Resources and Contact) or about sermons. Each is at its own address: `/` and its **Address**, in the sidebar, which is made from the title until someone changes it (`missions` is `/missions`). Nothing links to a new page by itself: add it to the site's main links in **Menu links**, which show in the menu and the footer (see [The menu and the footer](#the-menu-and-the-footer)), or point a button at it.

A page is made of sections, top to bottom, each drawn exactly as the part of a fixed page it comes from:

- **Page heading**, always first, and only once: the page's heading in white, on navy or on a photo darkened with navy, with an optional introduction. **Short**, or **Tall** like the top of the About page, which suits a photo. Left empty, the heading is the page's title. A new page starts with one.
- **Band**: navy, orange or off-white, with an optional heading and paragraphs (a blank line starts a new one), and, if wanted, a big thin word at the left, like WHY and WHO on the About page (a long one gets smaller on a phone, to fit). On orange the words are bold, so they stay easy to read.
- **Photo and text**: a photo beside a heading, paragraphs and an optional button, like What to expect on the home page. The photo is on the left or right on a computer, and above the words on a phone.
- **Photo rows**: rows of a photo beside a heading, an optional second line (a time or a role) and up to three lines, under an optional big word, like the About page's services.
- **Questions and answers**: questions that each open to show their answer when clicked, like What we believe on the About page.
- **Invitation**: a navy band with a heading and one button, like the bottom of the About page.
- **Text**: paragraphs, with headings, lists, bold, italics and links, for a page that's mostly reading.

**Add Section** adds one; drag a section to move it. Each section's bar shows its kind and its heading (or big word), so folded sections can be told apart. A button's or link's address starts with `/` for a page on the site (like `/about#services`) or `https://` for another site, as on the fixed pages. Only the fixed pages have sections with addresses of their own like `#services`: a link goes to a page in Pages as a whole, at its top. **Search engines and sharing** holds the page's description for search results (left empty, the introduction under the heading) and the picture shared links show. Photos are chosen from Media, whose **Alt text** describes each for people who can't see it (except the Page heading's photo, a backdrop that screen readers skip); a page has no built-in photos.

**Publishing** works as on the home page: changes are drafts until **Publish**, the live preview and **Preview** show the draft to people signed in, and visitors only ever see what's published. A page can't be published until it starts with its Page heading. A published page is made for each visit; what it shows is cached, and refreshed when it's published again, unpublished or moved to another address (the old address too), or a photo in Media changes, and at least hourly otherwise. The sitemap lists every published page.

**The site's own addresses:** a page can't be published at an address the site already uses for one of its own pages (`/about`, `/contact`, `/resources`, `/sermons`, `/bulletins`, `/events`, `/search`, and the admin's `/admin`, `/api` and `/next`), since it would never show; the list is in `src/utilities/builtInPages.ts`.

**Links to a page:** while a page is published and the menu links to it (**Menu links**, which the footer shows too), it can't be unpublished, deleted or published at another address, since those links would lead nowhere. The admin turns that away and names the links: "The menu link “Missions” goes to /missions. Change or remove it first, in Menu links, or it’d lead nowhere." A link to a part of the page (`/missions#trips`) counts. Drafts and autosaves are never turned away, so a new address can wait in a draft; restoring a version, other than with **Restore as draft**, is turned away when it would unpublish or move the page, and unpublishing several pages at once leaves a linked one published, with the same message. An address with no published page gets a warning under **Goes to**, in menu links, buttons and text, which never stops a save. Unpublishing, moving or deleting a page still isn't held back by a button that goes to it, so the page's **Address** help warns that changing it breaks links to the old address ([`keepLinkedPages.ts`](../src/collections/Pages/hooks/keepLinkedPages.ts)). To move a linked page, point its menu links at the new address, then publish the page there.

## Media

**Media** in the admin holds the photos the pages use, and any PDF or GIF someone uploads. Everything in it is public, as Media's own description in the admin says: the site's `/api/media` lists every item, with its file's address, to anyone, whether a page links it or not, and anyone can download the file. So a photo is cleaned before it's stored ([`src/hooks/cleanUploadedPhoto.ts`](../src/hooks/cleanUploadedPhoto.ts)), whether it's uploaded in the admin or through the API, as a new item or to replace one's file:

- **It loses its camera and location data:** everything a phone or camera writes in it (EXIF, including the GPS position where it was taken, and XMP and IPTC), and its color profile, its colors converted to the sRGB that browsers assume.
- **It's turned the right way up**, as the phone said, since that note goes too.
- **It's at most 2560 pixels on its longest side.** A bigger one is shrunk; a smaller one is kept its size.
- **It's stored as WebP**, quality 80, whatever it came as (JPEG, PNG, WebP or AVIF): `IMG_0412.JPG` becomes `IMG_0412.webp`. A PNG keeps its transparency. The smaller sizes the site shows are made from it, as WebP too.

The photo as it came isn't kept anywhere, so keep your own copy of anything you'll want at full size. A crop or focal point chosen in **Edit Image** while uploading applies to the stored photo. **Paste URL** works too: the browser fetches the photo and uploads it, cleaned like any other. The server itself won't fetch a file from an address given to the API (Media's `pasteURL` allows no address), since that file would be stored without cleaning. A GIF stays a GIF, with all its frames; saving it leaves out its comments and XMP (a GIF has no place for a camera's data). A PDF is stored exactly as it came, its own properties (such as its author) included. A JPEG, PNG or AVIF uploaded before this began (December 2026) keeps what it came with until its file is replaced: open it in Media, remove the file with the × beside it, choose the same photo again and **Save**. Copies of the old file in the [backups](#backups) stay as they were, private.

- **Alt text** describes a photo for people who can't see it: one plain sentence, like "Children coloring at a long table in the fellowship hall." A photo can't be saved without it, whether it's uploaded in Media or from a photo field's **Create New**; a PDF needs none. The field says so, and has the asterisk of a required field while its file is a photo or none is chosen yet ([`src/media/AltLabel.tsx`](../src/media/AltLabel.tsx)). Pages use it wherever they show the photo (except as a page's backdrop, which screen readers skip), so it's written once, here.
- **Deleting an item a page uses is turned away**, with where it's used: "This photo is used in Home page > Top of the page > Photo; Pages > Missions > Content > Section 2: Photo and text > Photo. Choose another photo there, or remove it, before deleting this one." The item's sidebar lists the same places under **Used in**, each linked. Every photo and PDF field counts, in the home, About, Sermons, Resources and Contact pages, Pages, Speakers and Series, found from the site's own settings, so a field added later counts too ([`src/media/usage.ts`](../src/media/usage.ts)). A page's published version and its latest draft both count: "(still published)" means the draft no longer has it, so publish the draft; "(draft)" means only an unpublished draft has it. Older versions don't: deleting an item empties its field in them, so restoring one that had it leaves the field empty (the built-in photo shows, or nothing). A bulletin's preview doesn't hold up deleting it, since the previews job makes it again.
- **Bulletins' previews**, which the site makes ([Bulletin previews](#bulletin-previews)), are marked as such (Media's hidden `bulletinPreview`), and the photo fields ([`src/fields/photo.ts`](../src/fields/photo.ts)) never offer them, nor PDFs. The ones made before the mark existed were marked by the migration that added it, `20261219_082723_media_bulletin_preview`, and the previews job marks any made without it since (as the build before does, while a deploy replaces it) on its next run. They still show in Media's list, in their folder.
- **Caption** is hidden: nothing on the site shows it. Its column goes in a later release, once no live build has it.

### How pages show photos

Media's files are in the `media` container of `stheedy36tgrl2q`, where anyone can download a file whose exact address they know. The container itself can't be listed, but `/api/media` lists every item's address anyway (see [Media](#media)). Pages load photos straight from there, not through the site: each photo lists the copies Payload makes of every photo (300, 600, 900, 1200, 1400, 1600 and 1920 pixels wide, never wider than the photo, and the photo itself; not the square and sharing crops), and the browser fetches the one its screen needs. A bulletin's preview is 800 pixels wide, and lists only the 600 copy and itself: a page of text drawn from the 300 copy in a box a little narrower than it (a small preview on a sharp screen) comes out gray and soft. An address looks like `https://stheedy36tgrl2q.blob.core.windows.net/media/church-600x400.webp?2026-12-15T02%3A29%3A50.884Z`: the ending is when the item was last saved, which Azure ignores, so a new photo gets a new address and nobody's browser shows the old one. The staging site's own media account is the same; a [restore drill](#the-restore-drill)'s copy, which holds files the live site has deleted, stays private.

The first deploy that makes a media account readable (a new account, or one switched from private) can fail at **infra** with `PublicAccessNotPermitted`: Azure takes a little while to let the account's containers be opened up after the account itself allows it. Re-run the failed jobs and it goes through. That happened once for the live site and once for staging on 2026-12-19; deploys after that don't change the setting, so it doesn't come back.

So the site's server resizes and serves no photo. Next.js' image optimizer refuses Media's addresses (`images` in [`next.config.ts`](../next.config.ts)), and resizes only the photos built into the site and the Resources page's YouTube thumbnails.

- **`MEDIA_PUBLIC_URL`**, an app setting `main.bicep` gives the site, is the container's address (`https://stheedy36tgrl2q.blob.core.windows.net/media`), which pages load photos from ([`src/media/publicUrl.ts`](../src/media/publicUrl.ts)). Unset or empty, as on your own computer, in the tests and on a drill's copy, pages use the site's own addresses (`/api/media/file/…`) for the same copies, served through Payload's file route. To go back to that, set it empty in `main.bicep` and deploy.
- **What keeps the site's own addresses:** the admin, the picture shared links show (`og:image`), the bulletins' PDFs (`/bulletins/<date>.pdf`, see [The bulletins' addresses](#the-bulletins-addresses)) and any link to `/api/media/file/…` another site has. Payload's file route serves them as before, with the time browsers may keep each ([`src/media/fileCache.ts`](../src/media/fileCache.ts)).
- **How long browsers keep them:** Azure sends no Cache-Control header, so a browser keeps each file for a while, longer the longer ago it last changed, then asks Azure whether it has changed; the answer, "not changed", is tiny and costs the site nothing. That's on purpose, to keep it simple: nothing sets a Cache-Control header on uploads, and nothing rewrites the stored files' headers.
- **Nothing private may ever go in Media or Bulletins.** Anyone who has, or guesses, a file's address can download it, without signing in and without the site knowing. The bulletins' PDFs are in the same container, under `bulletins/`, and public anyway. A deleted or replaced file stays downloadable for up to 120 days by anyone with its version id, as a recording does: to make one disappear now, delete its previous versions in `stheedy36tgrl2q` → Containers → `media`, as [Sermons](#sermons) describes for `staudheedy36tgrl2q` → `sermons`.

**Moving a photo's focal point** (Media > the photo > **Edit Image**) saves in under a second. Pages position the plain copies around the point themselves (CSS `object-position`), so only the two copies cut to a fixed shape depend on it: the sharing picture (1200 × 630) and the square one (500 × 500, which nothing shows yet). Edit Image sends every save as an image edit, which Payload answers by downloading the photo and remaking all nine copies, about 29 seconds on the site. So when the crop is the whole photo and no new file comes with it, the site saves just the point, then remakes those two after answering, exactly as Payload makes them, under the same names ([`src/media/focalPoint.ts`](../src/media/focalPoint.ts)). If that fails, the save stands, the two old copies stay, and the server's log says why; move the point again to retry. The save gives the files a new version before they're rewritten, so until they are, the site's file route tells browsers to check back every time (`no-cache`) instead of keeping them for a year. A real crop, or a new file, is processed by Payload as before.

**The photo at the top of a page** (each fixed page's **Top of the page > Photo**, and a Pages **Page heading**'s) fills a wide band across the screen, cropped around its focal point, so it wants a landscape photo at least 1600 pixels across, the copy a 1440-pixel-wide screen takes. Its help says so. A photo that's taller than it is wide, square, or narrower than that gets a warning right under the field as soon as it's chosen, saying what visitors will see: "This photo is taller than it is wide, so the wide band at the top shows only a slice of it. Choose a landscape photo at least 1600 pixels across." It's only a warning: the photo can still be saved and published, so editors decide. Other photo fields have no such warning. The checks and their words are in [`src/fields/warnings.ts`](../src/fields/warnings.ts), and the note under the field, which screen readers announce as it appears, is [`src/fields/FieldWarning.tsx`](../src/fields/FieldWarning.tsx), the one the dates of [sermons](#sermons) and [hymns](#hymns) use too.

#### Photos stored before the 1200 and 1600 copies

The 1200- and 1600-pixel copies were added in December 2026, for a photo across a phone (which took the 1400 copy before) and across a 1440-pixel-wide screen (which took the 1920): the home page's top photo, for one, comes down from 387 KB to about 300 KB on both. Payload makes them of every photo uploaded since. A photo stored before has the other copies only, and pages list just those, until [`scripts/regenerate-media-copies.ts`](../scripts/regenerate-media-copies.ts) makes its two ([`src/media/regenerateCopies.ts`](../src/media/regenerateCopies.ts) says how):

- **It makes each copy from the stored photo exactly as Payload makes it of a new upload**, around the photo's focal point, writes it beside the photo, and fills in that copy's columns. It never uploads the photo again: Payload would save it again, losing a little of it each time, perhaps under a new name.
- **It only adds.** No file is replaced or deleted, and each item's updatedAt stays as it was, so the photos' addresses don't change and browsers keep what they have of them. It writes no activity log entry.
- **It's safe to run again.** It skips photos that have their copies, PDFs, and pictures narrower than a copy (bulletins' previews among them), and reads each item back to check it.
- **Pages offer the copies within an hour**, as their cached reads expire, or at once after a deploy.

Run it after the deploy that adds the copies' columns (the `20261219_132542_media_copy_widths` migration), on the staging site first, then the live site. It needs that site's database, opened to your computer and closed after as in [PostgreSQL](#postgresql), and its media account; Payload loads `.env` for the rest. From the repository's root:

```bash
rg=rg-cbc-website-staging # then rg-cbc-website, once the staging site looks right
app=$(az webapp list -g $rg --query "[0].name" -o tsv)
setting() { az webapp config appsettings list -g $rg -n $app --query "[?name=='$1'].value | [0]" -o tsv; }
bash scripts/pg-firewall.sh open $rg admin
export PGSSLROOTCERT=system # see PostgreSQL
export DATABASE_URL=$(setting DATABASE_URL) AZURE_STORAGE_CONNECTION_STRING=$(setting AZURE_STORAGE_CONNECTION_STRING)
pnpm payload run scripts/regenerate-media-copies.ts -- --dry-run   # what it would make, writing nothing
pnpm payload run scripts/regenerate-media-copies.ts -- --limit 1   # one photo: check it, then
pnpm payload run scripts/regenerate-media-copies.ts
unset DATABASE_URL AZURE_STORAGE_CONNECTION_STRING
bash scripts/pg-firewall.sh close $rg admin
```

Both settings hold keys: don't paste them anywhere. The dry run lists each photo and the copies it would make, with their sizes. A photo it can't do (its file missing from storage, a copy's name already another item's file, or the item saved while it ran) is listed as failed, and the rest go on; run it again once that's settled. On the live site, the nightly backup copies the new files like any other.

## Hymns

**Hymns** lists the hymns the church has started singing: each one's title, a YouTube link if there's a recording of it, and the date it was introduced (today, unless changed). The three newest by that date show on the home page and the [Resources page](#the-resources-page); of two introduced the same day, the one added last shows first. A date after today is allowed, but gets a warning under it as soon as it's picked: "This date is in the future. Once saved, the hymn shows first on the home page and the Resources page right away. To show it from that day on, add it on that day instead." A hymn has no drafts: saving one puts it on the site at once, and deleting one takes it off. The link must be a YouTube video's address (`youtube.com/watch?v=…`, `youtu.be/…` or `youtube.com/shorts/…`); without one, the title shows without a link.

## Sermons

Sermons live under **Sermons** in the admin, with **Speakers**, **Series** and **Sermon audio** beside them. The words and photo of the `/sermons` page itself are in the **Sermons page** (see [The Sermons page](#the-sermons-page)).

- **Adding one:** create the sermon, then upload its recording (MP3 or M4A) from the **Audio** field. The file goes straight from the browser to `staudheedy36tgrl2q`, and the site reads its length a few seconds after the upload (**Sermon audio**'s list shows it as the player does, 45:10). The website then makes a [cleaned-up copy](#cleaning-up-recordings) of it by itself; publishing doesn't wait for that. Its **Date** is the day it was preached. The site sets the time from its **Service** (Sunday School 9:45 AM, Morning Worship 11:00 AM, Evening Worship 6:00 PM and Other noon, from `src/sermons/services.ts`), so sermons on the same day sort by their services, and sets it again whenever the day or the service changes. Several sermons for one service on one day (Sunday School and Other can have more than one) share its time. Sermons the import brought keep the times it gave them until their day or service changes. The admin shows the day by the computer's own time zone, so from Europe or farther east an evening sermon shows as the day after (picking a day there still saves the day picked). Add the Bible passages as book, chapter and verses; they drive the passage search. Publishing checks them against the book, with the message under the number to fix: a chapter the book doesn't have ("Jude has only 1 chapter."), a verse without its chapter, or an end before the start. A draft can be saved with them unfinished. Publish it, or schedule it to publish later. A **Date** after today in Coloma is allowed, but gets a warning under it as soon as it's picked: "This date is in the future. Once published, the sermon shows first in the lists, on the home page and in the podcast right away. To publish it later, use Schedule Publish instead." Whether a sermon is on the site goes only by whether it's published, never by its date, and the newest date comes first, so a mistyped year (2027 for 2026) would sit at the top of every list until it's corrected. Saving and publishing still go ahead: the warning only says so. **Schedule Publish** is in the menu beside **Publish**. A scheduled publish skips that check, since nobody is there to see its message, and publishes the passages as they are, so look them over before scheduling.
- **Its service** is named as the church calendar names the weekly events: **Sunday School**, **Morning Worship**, **Evening Worship** and **Other**, in the sermon's form, the filters, the service pages and every sermon's line ("Service: Morning Worship"). The labels match the calendar's titles on purpose; if someone retitles a weekly event, the connection check's **Weekly services** line says which service no longer matches (see [Checking the connection](#checking-the-connection)). The labels are in `SERVICES` in `src/sermons/services.ts`, which a developer changes.
- **Its address** (**Address**, in the sidebar) is made from the date and title when it's first saved: `/sermons/2026-12-06-grace-alone`. A second sermon with the same date and title, drafts included (a morning and an evening message), gets its service added by itself: `…-grace-alone-evening`, `…-sunday-school`, `…-morning` or `…-other`, then `-2` and so on for another at the same service. Sermons the import brought keep the `-am` and `-pm` it gave them. Changing the title later keeps the address; to change it, choose **Unlock** next to it, edit it and save. Speakers' and series' addresses (`/sermons/speakers/…`, `/sermons/series/…`) are made from the name or title when they're first saved, and kept the same way.
- **Deleting a speaker, series or recording** is turned away while any sermon uses it, drafts included, with a message naming the sermons: deleting it would quietly take it off them. The old site lost the preacher of hundreds of sermons that way, when his account was removed. Take it off those sermons, or give them another, first, and publish the change on a published sermon. Restoring an old version of a sermon can bring back a link to something deleted since, so check the sermon after restoring one.
- **Duplicates:** a recording belongs to one sermon, and each morning and evening service has one sermon a day (Sunday School and Other may have several). Giving a sermon a recording another published sermon has, or publishing a second sermon for the same service on the same day, fails with a message naming the other sermon. Only those changes are checked, so duplicates already on the site (the old site had some, and the import keeps them) don't get in the way of other edits. Restoring an old version that would publish a duplicate fails with only a general message: choose **Restore as draft** instead, then publish it to see why. Each publish is checked before it's saved, so two at the same moment (two editors, or a scheduled publish) could both get through; the note below then shows the pair. The **Possible duplicates** note in a sermon's sidebar lists sermons, drafts included, within two weeks that have a similar title, passage or a recording that looks like the same one uploaded twice, and any with the same recording. A recording uploaded within a week of another of about the same length and size shows it as **Possible duplicate of**; different sermons are often about the same length, so if these two are different, tick **Not a duplicate** there. To fix a duplicate, unpublish the extra sermon, take its recording off it, and then delete the recording if no other sermon uses it. If it was imported and the import may be run again, also add its **Id on the old site** (in its sidebar) to `SKIP_LEGACY_IDS` in `importMapping.ts`.
- **Renaming a speaker or series** updates search on all of their sermons. It can take a minute for someone with hundreds of sermons.
- **Apostrophes and quotes** can be typed either way. The site shows them curly ("God's Love" as “God’s Love”) in what visitors read: the titles of sermons, series and hymns and speakers' names wherever they appear, the podcast included, sermons' and series' descriptions, speakers' bios and roles, search descriptions, the pages' headings, paragraphs and buttons (but not a Text section's formatted text or the menu's links), and the calendar's event titles, places and descriptions. The admin and Google Calendar keep them as typed. So two sermons whose titles differ only in that look alike, and their pages' titles add the date, as for any two with the same title; and a calendar date retyped on a phone, which types curly ones, is still the weekly service as usual. Web and email addresses are left alone, and so is a mark for feet or inches after a number (6' 2", a 9x13" pan). Which way a quote at the start of a word faces is a guess: 'Twas and '26 get an apostrophe, but so does 'Round the World, taken for 'Round. If one comes out the wrong way, paste the curly one you want (‘ ’ “ ”) in its place: curly ones are always kept as they are.
- **Unpublishing** a sermon removes it from the site and the podcast. Its recording's `/sermons/audio/…` address stops working, but the file stays in storage, and its direct Azure address still works for anyone who saved it. Taking the recording off the sermon and then deleting it under **Sermon audio** stops that address working too, and deletes its [cleaned-up copy](#cleaning-up-recordings), a second file in the folder `cleaned/`, with an address of its own. A trim doesn't hide anything: the original stays whole, at its own address. Copies of both are kept:
  - **Still public, for up to 120 days.** A deleted or replaced recording becomes a previous version in `staudheedy36tgrl2q`, and anyone with its version id can still download it by adding `?versionid=<id>` to its old address. Azure sends the id with every download, so anyone who downloaded the recording may have it. Visitors can't list versions, so nobody else can find it.
  - **Privately, for longer:** after that, for 120 days in soft delete in `staudheedy36tgrl2q`, and indefinitely in the nightly copy in `stbakheedy36tgrl2q`.
  - **To make it disappear now,** open `staudheedy36tgrl2q` → Containers → `sermons` in the Azure portal, turn on "Show deleted blobs", open the file, and delete its previous versions on its **Versions** tab. Do the same for its cleaned-up copy, in `cleaned/`, and any earlier ones it had. Their names are random, so note the current one before you delete the recording: signed in to the admin, open `/api/sermon-audio/<number>?depth=0`, with the number at the end of the recording's address in the admin, and read `cleaned`, then `file`. They then stay in soft delete, privately, for 120 days; nothing can remove them sooner. To remove the last copy, delete the file in `stbakheedy36tgrl2q` → `sermons` once it's more than 120 days old.
- Lists, the podcast feed and the sitemap update as soon as a sermon is published or changed, and at least hourly otherwise.
- **Playing sermons.** Each sermon in a list (the archive, **Latest Sermon**, the series, speaker and service pages, search results), the home page's **Most Recent Sermon**, and each sermon's own page has a round orange play button that plays it in place. The whole site has one player: starting a sermon anywhere stops the one before, so only one ever plays. What visitors see, the same everywhere:
  - **A thin ring** inside the button's edge fills as the sermon plays. It's redrawn only when it has grown about half a pixel (every few seconds of a sermon), never more than once a second, and doesn't move at all while paused; with reduced motion turned on, it steps rather than easing.
  - **The time left,** in place of the length beside the date: "18:42 left" while it plays or is paused, "18 min left · Resume" for one started before and not finished (**Resume**, or the play button, carries on where they left off), and "Played" once it's finished. Stopping in the last half minute counts as finished. The home page's **Most Recent Sermon** and the Sermons page's **Latest Sermon** show the time left only once a sermon is started, since the design shows no length there, and so does a list for a recording whose length the site doesn't know.
  - **Screen readers** hear what the button does and where ("Play Babylon and the People of God", "Resume Babylon and the People of God at 7:12", "Pause …"), then how much is played ("7 of 25 minutes played", or "Played"), which changes at most once a minute. They're told when a sermon finishes or can't be played, never the time as it passes. The bar is a region named "Now playing"; its buttons say what they do ("Back 15 seconds", "Start over", "Close player"), and its slider where it is ("12:05 of 45:10"). While the keyboard is on the slider and the sermon plays, the slider moves on only once a minute, so screen readers don't read it out every second (the times beside it still count, and a key moves it at once). Everything works by keyboard, and in Windows' high contrast mode the slider is drawn in the mode's colors.
  - **Where it's kept.** Each visitor's browser remembers their place in each sermon, by its recording's public id, under `cbc-sermon-progress` in its local storage: nothing is sent to the site, and the server sends everyone the same page (the remembered places show once the page is interactive). The place follows where the visitor left each sermon. It keeps the 100 sermons heard most recently, and ignores anything stored that it can't read, which just starts afresh. Under 10 seconds in, it goes by how the sermon got there: just played that far (a click by mistake), nothing changes, so a sermon not started stays unstarted and a finished one stays **Played**; taken back there on purpose (the slider, the **Home** key on it, **Back 15** or **Start over**), the place is forgotten, so a sermon closed or left there starts from the beginning next time, with no **Resume** or time left. Clearing the browser's data for the site forgets it all.
  - **The now-playing bar.** From a sermon's first play, a navy bar along the bottom of every page shows it, as visitors go round the site (it keeps playing as they move from page to page): the same play button, the title (a link to the sermon's page) and speaker, **back 15 seconds** and **forward 30**, **Start over** (from 0:00, playing), a **playback speed** button (below), a slider to go anywhere in it with the time played and the time left, and **Close**, which stops the sermon and hides the bar, keeping its place for **Resume** (or, taken back to the start, starting there next time). Starting another sermon switches the bar to it. A full page load (typing an address, reloading, or a link from another site) can't keep audio playing, so the bar isn't there afterward; **Resume** on the sermon carries on. The bar sits at the bottom of the window, and at the very end of a page under the footer rather than over it. It's under the phone menu, and isn't printed.
  - **Playback speed.** After **Start over**, a button shows the speed ("1×") and opens a short menu: 0.75×, 1×, 1.25×, 1.5×, 1.75× and 2×, the current one ticked. The arrow keys move through it, **Enter** or **Space** picks, and **Escape** closes it and returns to the button; its name for screen readers and speech input is "Playback speed, 1.25×", as it shows (screen readers say the × as "times"). The speed carries from one sermon to the next for the visit (the bar and a sermon's page are one player), but is **not remembered**: nothing is stored, and the next visit starts at 1×. Voices keep their pitch, and the lock screen's controls follow the speed. The times, "18:42 left" included, stay in sermon time, as every length on the site is, not adjusted for speed. It's in `SpeedMenu.tsx`, with its state in `player.ts`.
  - **A sermon's own page** has the same controls as the bar, beside its play button, with **Download Audio** under them. A sermon already playing from a list shows there playing, where it's up to, and one left partway shows where it was left. The slider, skip buttons and **Start over** work there before it's played, starting it from that place (the skip buttons count from where the slider shows it: the end, for one finished).
  - **The lock screen and media keys.** Where the browser supports it (the Media Session API: most phones and computers), the lock screen and the system's media controls show the sermon's title, its speaker and "Coloma Bible Church" with the site's icon, and their play, pause, skip, seek and stop work it as the bar does. Stop is the bar's **Close**.
  - **Without JavaScript,** or before the page is ready, the play buttons in the lists go to the sermon's own page, and the player there is the browser's own, which doesn't use or change the remembered place. If it's playing when the page becomes ready, the site's player carries on from where it was.
  - The code is in `src/components/Sermons/player.ts` (the one audio element, saving places, the speed, and the Media Session), `progress.ts` (the wording, the ring and the stored format), `NowPlaying.tsx` (the bar), `SermonControls.tsx` (the controls the bar and the sermon's page share) with `SpeedMenu.tsx` and `SermonListen.tsx` (the sermon page's player).

### Speaker suggestions

When a sermon has a recording, the note under its speaker says who the recording sounds like, using voiceprints from [the voice model](#the-voice-model):
- **Every strong or possible match**, best first, each with a **Use** button.
- **"Close"** when the top two are near each other.
- **A warning** when the speaker chosen doesn't sound like the recording.

It never changes the speaker itself.

- **How it hears.** It listens to a 10-second stretch at each tenth of the recording (MP3s only: the 14 M4A phone recordings get no suggestion), turns each into a voiceprint, and averages them, leaving out stretches unlike the rest (a reading by someone else, music).
  - **Known voices** are the recordings of published sermons that name their speaker.
  - **A speaker with three or more of those** is compared with their average voice; one with fewer, such as a guest heard once, with each recording.
  - **Strong** is a similarity of 0.75 or more, and **possible** 0.55 or more. Measured on this church's 947 recordings with a known speaker (2026-10-30), holding each out in turn:
    - **Own speaker:** at least 0.76, and above 0.86 for 99% of them.
    - **Best other speaker:** never above 0.50.
    - **Result:** every speaker with two or more recordings was recognized, with no wrong suggestion.
- **First time per recording.** A recording is listened to the first time someone asks, which takes some seconds, and its voiceprint is kept. [`scripts/voiceprints.ts`](../scripts/voiceprints.ts) listens to all of them in one go (run it after importing many). New uploads are listened to when a sermon first uses them.
- **Speaker check.** The dashboard lists published sermons whose recording sounds strongly like someone other than their speaker, and not like them: likely a slip when the sermon was entered.
  - **The speaker is right.** An editor who's sure can say so, in the check or in the warning under the sermon's speaker, and the check then leaves that sermon out. The note under the speaker then says who confirmed it and when, with an **Undo** button.
  - **Where it's kept.** It's stored on the recording (shown read-only in its sidebar as **Speaker confirmed**), and only for that speaker. Saving the sermon with a different speaker, or replacing the recording's file, takes it back; saving it with the confirmed speaker doesn't, so it can be said before the sermon is first saved.
- **From a recording to its sermons.** A recording's sidebar links to the sermons list, filtered to that recording. Like the list itself, it goes by each sermon's latest version, drafts included: a published sermon whose newer draft switched recordings shows under the new one. Deleting a recording still checks both.
- **Voiceprints are kept private.** They identify people, so they're kept in a collection nobody can read through the API or see in the admin. They're deleted with their recording, or when its file is replaced, and used only for these suggestions. They're derived data: deleting them all loses nothing, since they're made again from the recordings.
- **A new model or new slicing** gives new voiceprints, kept beside the old ones, which are no longer compared. Run `scripts/voiceprints.ts` after deploying it. The old ones are harmless and can stay.

### The voice model

The admin suggests who preached a sermon from its recording's voice, with SpeechBrain's ECAPA speaker model ([speechbrain/spkrec-ecapa-voxceleb](https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb), Apache-2.0) exported to ONNX.

- **Building it.** The **Voice model** workflow (run by hand) builds it with [`scripts/voice/export-model.py`](../scripts/voice/export-model.py). It pins everything:
  - the model's Hugging Face commit, and the SHA-256 of each file it loads from there (`UPSTREAM` in `export-model.py`), checked before anything opens them, since loading them runs code;
  - the exact Python packages, by hash, in [`scripts/voice/requirements.txt`](../scripts/voice/requirements.txt);
  - Python 3.11.

  It checks the export against SpeechBrain itself on fixed test signals, refusing to store it if they differ. It builds in a job that can't sign in to Azure; a second job stores the result.
- **Where it's kept.** The `voice-models` container in `staudheedy36tgrl2q` (private) holds `ecapa-<sha256>.onnx`, plus the files it was built from, in case they leave Hugging Face. The nightly backup copies that container like the recordings.
- **Rebuilding.** Building again from the same pins on the same runner gives the same file; the workflow's summary says whether it matched the one the site uses. (A build on Windows differs in its bytes, though not in its results.) The site's model was built before the pinned packages' security updates of December 2026 (see [`scripts/voice/requirements.in`](../scripts/voice/requirements.in)), so a build now gives a different file. Its voiceprints should be the same: on stand-in weights, exports with the old and the new packages agree to within rounding. The site can keep its model.
- **Changing the model.** Change the pins (a new commit needs new hashes in `UPSTREAM`: Hugging Face's file listing of the commit gives the large files', and the small ones can be fetched at it and hashed), run the workflow, and put the new file's SHA-256 in `VOICE_MODEL` in [`src/sermons/voice/model.ts`](../src/sermons/voice/model.ts). Voiceprints made by the old model aren't compared with the new model's; see [Speaker suggestions](#speaker-suggestions).

### Cleaning up recordings

Recordings arrive much quieter than other podcasts, so the website makes a second, cleaned-up file of each and plays that. The original is always kept, untouched; the speaker suggestions, the duplicate check and the backups use it.

- **When.** A new recording, a replaced file or a new trim asks for a copy. The editor's own browser makes it when it can, starting as soon as a file is chosen, before Save; otherwise the website's server does, one recording at a time. It usually takes a few minutes. Publishing never waits: the site, the download and the podcast play the original (or the last copy) until the new one is ready.
- **What's done to it:**
  - A low-rumble cut (below 70 Hz).
  - Light noise reduction, only where the pauses are louder than -60 dB.
  - Leveling and light compression, always, so quiet speech can be heard.
  - Loudness to -19 LUFS for one channel, -16 for two, by turning the whole recording up or down, with a limiter that keeps the peaks under -1 dBTP. A recording whose peaks would have to be held back more than 12 dB stays quieter than that instead.
  - An MP3 with the original's channels (more than two are mixed down to two) and sample rate, at least its bitrate and at least 96 kbps (128 for two channels).
- **In the admin,** the recording's page (**Sound**) says what was done, or that it's waiting or running (with a progress bar) or failed, and why. Its track has **Start** and **End** calipers to cut off the ends of the copy, and one play button that says whether it's playing the copy or the original; clicking or dragging elsewhere on the track, or the arrow keys on its **Play position**, moves where it plays from. **Use the original** makes the site play the upload, whole. A trim that would leave under 10 seconds, or that's past the end, is ignored.
- **Where the files are.** In the same `sermons` container as the originals, as `cleaned/<random id>.mp3` (locally, `public/sermon-audio/cleaned/`). A replaced copy is deleted after a day. They add about 35 GB for the old archive, about $2 a month with the backups.
- **How it works.** FFmpeg listens to the recording, cleans it once into a temporary FLAC file (about 2 MB a minute for one channel), makes the MP3 from that, then measures the finished MP3. The browser and the server run the same steps with the same recipe. The browser downloads FFmpeg (about 12 MB, kept afterward) only when it has something to clean up, keeps the screen awake while it works, and uploads the finished copy.
- **A new trim of an older recording,** whose file isn't in the editor's page, is made in the browser too. It takes the job, then downloads the original straight from the storage account (often 20 to 60 MB) and keeps it until the editor leaves the recording's page, so another trim starts right away. The account's CORS rule in `main.bicep` lets the site's own pages read and upload files there. Only a save starts it: opening a recording that's waiting doesn't.
- **How they hand over.** Only one holds a recording at a time, and a copy made by one that no longer does isn't used.
  - After a save, the server waits 15 seconds for a browser to take the job.
  - A browser checks in every 10 seconds. If it's quiet for a minute (a locked phone, a lost connection), the server starts again from the beginning. Closing the page tells the server, which starts at once.
  - A browser that's stuck, with nothing moving for 3 minutes, gives up, and the server starts at once.
- **What the server checks in a browser's copy:** that it was made with the current recipe, and that it's in storage with the size the browser reported, as an MP3 as long as the recording (or its trimmed part). It doesn't listen to it, since the browser did before sending, so the loudness shown in the admin is the browser's measurement.
- **What's left to the server:** small devices and older browsers, very long recordings, a trim saved while the browser is still busy with another recording, and all but the file on screen in a bulk upload. If some other kind of device proves a problem, leave it to the server too: have `isAble` in [`src/sermons/sound/browser/work.ts`](../src/sermons/sound/browser/work.ts) return false for it.
- **A browser's failure is never shown to the editor:** the recording just waits, and the server does it.
- **Who did it.** The [logs](#logs) show each time a browser takes a job, finishes one or leaves it, with the editor's account id, and why it gave up. The server's own tries are logged as **Cleaning up a recording**.
- **If it stops or fails.** A deploy or restart stops the server's work halfway (a browser carries on); the jobs timer starts it again about 10 minutes after it began (longer if it had already failed or been stopped). A failure is noted on the recording and tried again after 10 minutes, then 20, 40 and so on, up to once a day. One try is stopped after 90 minutes. Nothing can stay "running": the claim on a recording lapses when it stops being renewed, after 5 minutes for the server and one minute for a browser. Details are in the [logs](#logs).
- **To change what's done,** change [`src/sermons/sound/recipe.ts`](../src/sermons/sound/recipe.ts), raise `RECIPE` there, deploy, and run the batch below, which makes every copy again. The site doesn't do that by itself.

#### Running the batch

[`scripts/clean-up-recordings.ts`](../scripts/clean-up-recordings.ts) cleans up, from an admin's computer, every recording with no up-to-date copy (the 969 from before the site did this, above all), with the same code as the site. The computer needs FFmpeg on its PATH (or `FFMPEG_PATH`).

- It takes them newest first and several at once, and prints a line for each. It's safe to stop (**Ctrl+C**) and run again: it skips what's done, and makes again any copy that's gone from storage. A failure is left for the next run.
- `--dry-run` listens to each and says what it would do, writing nothing. `--limit N` takes only the first N. `--recording ID` does just that one, even if it's done (the number is in its address in the admin). `--jobs N` sets how many at once (two fewer than the computer's threads, at most 8, unless given).
- It refuses to start if the database and the storage aren't the same site's.
- All 969 take about 3 to 5 hours with 8 at once, so keep the computer awake. About 30 GB comes down from Azure and 35 GB goes up.
- Pages show the new copies within an hour, or at once after a deploy. The `/sermons/audio/…` addresses use them at once.

In Git Bash, from the repository's root, on `main` after the release is deployed, with `pnpm install` done. **Staging first:**

```bash
rg=rg-cbc-website-staging
app=$(az webapp list -g $rg --query "[0].name" -o tsv | tr -d '\r')
setting() { az webapp config appsettings list -g $rg -n $app --query "[?name=='$1'].value | [0]" -o tsv | tr -d '\r'; }
bash scripts/pg-firewall.sh open $rg admin
export PGSSLROOTCERT=system
export DATABASE_URL=$(setting DATABASE_URL) AZURE_AUDIO_CONNECTION_STRING=$(setting AZURE_AUDIO_CONNECTION_STRING) AZURE_AUDIO_ACCOUNT_BASEURL=$(setting AZURE_AUDIO_ACCOUNT_BASEURL)

pnpm payload run scripts/clean-up-recordings.ts -- --dry-run --limit 10
pnpm payload run scripts/clean-up-recordings.ts -- --recording 123   # one with a sermon you know: listen to it
pnpm payload run scripts/clean-up-recordings.ts -- --limit 40        # a sample is enough here

unset DATABASE_URL AZURE_AUDIO_CONNECTION_STRING AZURE_AUDIO_ACCOUNT_BASEURL
bash scripts/pg-firewall.sh close $rg admin
```

**Then the live site:** the same, with `rg=rg-cbc-website` on the first line, and without `--limit 40`:

```bash
pnpm payload run scripts/clean-up-recordings.ts -- --dry-run --limit 10
pnpm payload run scripts/clean-up-recordings.ts -- --limit 1         # listen to it on the site
pnpm payload run scripts/clean-up-recordings.ts                      # all of them; run it again if it stops
```

A sample is enough on staging because the code is the same, and the next refresh after a nightly backup brings live's copies over.

### The podcast

The feed is at `/podcast.xml`, with every published sermon that has a recording, Sunday School included, whatever its date: the same sermons the site's lists show, so one dated ahead is in both as soon as it's published (see the Date warning under [Sermons](#sermons)). It's ready to submit to Apple Podcasts (Podcasts Connect) and Spotify (Spotify for Creators), but only after both of these:

1. **The site is on `colomabible.org`.** Directories remember the feed's address, so `feedUrl` in [`src/sermons/podcastConfig.ts`](../src/sermons/podcastConfig.ts) is fixed to `https://colomabible.org/podcast.xml`. Don't submit the `azurewebsites.net` address.
2. **There's artwork:** a square JPEG or PNG between 1400 and 3000 pixels. Put it under `public/` and set `image` in `podcastConfig.ts`. Give each new version a new file name, because podcast apps cache artwork by its address.

Apple and Spotify send ownership codes to the owner address in `podcastConfig.ts` (`webmaster@colomabible.org`), which is public in the feed.

Each episode's length, size and type are those of the file in use: the [cleaned-up copy](#cleaning-up-recordings) once there is one, unless **Use the original** is ticked. Episode ids don't change when the file does.

Episode links in the feed, and the download link under each sermon's player, go through `/sermons/audio/<public id>.mp3`, which redirects to Azure, so recordings can move without breaking anyone's subscription. A recording's public id is the site's own, never its id in the database, so moving to another database doesn't change it either. The site gives each new recording a random one, which nobody can change. Recordings uploaded before there were public ids got random ones too, as the first build with public ids started (in its deploy's preflight); their links changed then, before the site was public.

### Importing the old archive

[`scripts/import-sermons.ts`](../scripts/import-sermons.ts) copies the Church Plant Media archive into the site: recordings into `staudheedy36tgrl2q`, then speakers, series and sermons into Payload. Its header lists every option. It's safe to re-run: it matches what it imported before and leaves sermons alone once they exist, unless `--overwrite` is given.

To bring over sermons added to the old site since the last run, take a fresh export (below) and run it with that alone, pointing `DATABASE_URL` and the `AZURE_AUDIO_*` settings at the site, with the database opened to your computer (and closed after) as in [PostgreSQL](#postgresql):

```bash
pnpm payload run scripts/import-sermons.ts -- --old-site cms-old-site.json --dry-run
```

Then again without `--dry-run`. Don't pass `--overwrite`: sermons have been corrected on this site since they were imported (speakers, dates, recordings), and it would put the old site's values back.

- Run it with `--dry-run` first and read the warnings. They point out what the old site leaves unclear, such as two sermons sharing a recording. Settle them by editing the lists at the top of [`src/sermons/importMapping.ts`](../src/sermons/importMapping.ts).
- To delete an imported sermon for good, add its **Id on the old site** (shown in the sermon's sidebar) to `SKIP_LEGACY_IDS` in `importMapping.ts` first. Otherwise the next run creates it again.
- Taking a recording off an imported sermon is safe: later runs don't put it back, and don't copy it again if no other sermon uses it. They mention it in a warning, which `AUDIO_OVERRIDES` in `importMapping.ts` can silence.
- If some recordings fail to copy, run it again later. It links them to their sermons and lists which ones it linked.
- It writes slowly (`--delay`, 250 ms by default), so the site stays responsive while it runs.

#### Keeping everything the old site knew

[`scripts/export-old-site.js`](../scripts/export-old-site.js) saves every sermon's and file's page in the old admin as `cms-old-site.json`: every field (video, notes, featured and tags included), and what a file's page shows, such as who uploaded it and when. Sign in to the old admin, paste the script into the browser's console, and wait a few minutes for the download. It only reads. The old admin's lists skip some sermons that share a date with another, so the script also opens every id the lists left out. One of those that the old admin answers with an error (it answers sermon 1 with a 500) is skipped and named in a warning in the console: after one try, or four if the old admin was busy, which the warning says (running the script again later may get it). Any other page that won't load after four tries stops the script with an error, and so does being signed out, at any page: sign in again if it says so, and run it again.

Passing that file to the import as `--old-site` then:

- Gives it the sermons and recordings to import, in place of the older `cms-export.json` and audio records.

- Keeps each page as an **Old site record** (under **Admin**, at the bottom of the admin's menu), with the tags inside each recording, e.g. a preacher's name as its artist. They're read-only, and the list's search looks through all of it. A sermon's or recording's sidebar links to its record.
- Gives each recording its old file id.
- Brings over the recordings no sermon on the old site uses, so editors can give them sermons. Church Plant Media's `sample-audio.mp3` is left out. To delete one of these for good, add its file name to `SKIP_RECORDINGS` in `importMapping.ts` first; otherwise the next run copies it again.

## Upgrading Payload

Dependabot opens a grouped pull request for Payload packages each month. CI never connects to the live database, so a green check isn't enough:

1. Run "Back up database" by hand.
2. Merge during a quiet time and watch the logs during startup for migration errors.
3. An upgrade that changes Payload's own tables fails the **Tests on PostgreSQL** check until the pull request has a migration for it, as in [Changing the database's tables](#changing-the-databases-tables).

## Changing the database's tables

For developers. The site runs on PostgreSQL: a `DATABASE_URL` starting `postgres://` picks Payload's PostgreSQL adapter (`src/payload.config.ts`). Every collection is a set of tables, and the tables of any database not on your own computer come only from the **migrations** in [`src/migrations`](../src/migrations): SQL files that Payload runs in order and records in the `payload_migrations` table.

- **Production runs new migrations as it starts.** The deploy's preflight starts the new build against the live database before the zip deploy (see [Deploying and rolling back](#deploying-and-rolling-back)), so a new migration has already run there while the live site still runs the build before it. A migration stays when the deploy is blocked or rolled back: a rollback restores only the code.
- **A database on your own computer** (`localhost` or `127.0.0.1` in `DATABASE_URL`) is different: Payload changes its tables to match the code as it starts, without migrations. The tests do the same on theirs. Payload never does that to any other database, and nobody should: never run `pnpm payload migrate:fresh`, `migrate:reset`, `migrate:down` or `migrate:refresh` against the site's database.

When a change adds, removes or changes a field or a collection (a plugin's or an upgrade's included), in the same pull request:

1. Make the change, then write its migration: `pnpm payload migrate:create <short-name>` with a `postgres://` `DATABASE_URL` set (any will do: it compares the code with the latest snapshot, `src/migrations/*.json`, and doesn't connect), then `pnpm exec prettier --write src/migrations`. It writes the migration, its snapshot and a new `src/migrations/index.ts`, which `src/payload.config.ts` hands to Payload. When a change removes some tables, columns or enums and adds others, it asks of each new one whether it's a removed one renamed: choose the first answer (create) unless it truly is the same thing under a new name, whose rows the migration would then keep.
2. Read the SQL in the new file's `up`. It's what will run against the live database.
3. **Add before you remove.** Since the build before is still live when the migration runs, a migration may only add: tables, columns, indexes. To rename or remove a field, first deploy code that no longer uses it, and drop the column in a later pull request. A field still in the config, even hidden and unread, counts as used: Payload names its column whenever it reads the item, and may put a select field's options in its queries. So take the field out of the code first, deleting from that pull request's migration what `migrate:create` writes to drop its column (as `drop_unused_data` did for the About services' old time, and the calendar release did for their `service` and `name` and Site settings' service times), and drop the column in a later pull request, written by hand, since the snapshot already lacks it (as `drop_leftover_columns` did for all of those). Changing a field's type is a removal too. A new field that's required needs a `defaultValue`, or the migration fails on a table that has rows; so does a new unique field when existing rows share a value.
4. A new table must also go in one of the two lists in [`scripts/staging-sanitize.sql`](../scripts/staging-sanitize.sql): emptied, if it holds anything a visitor or an account typed about a person, or kept (see [Refreshing its data](#refreshing-its-data)). A table a migration drops leaves its list, and staging then needs a dump made after the drop's deploy.
5. Commit all of it. The **Tests on PostgreSQL** check fails while the code and `src/migrations` disagree, runs every migration on an empty database, and runs the tests on PostgreSQL. Never edit a migration that has been deployed; write a new one. A migration's own test is deleted once the migration has run on the live site.
6. Try it on real data before merging: deploy the branch to the [staging site](#staging) with fresh data (`gh workflow run "Deploy to staging" --ref main -f ref=<branch> -f refresh_data=true`), where its migration runs on a copy of the live database. Refresh again to undo it.

The code must have the same fields wherever it runs, or a migration made on your computer lacks columns that production writes. The Azure storage plugins add fields only when they're switched on, which is only in production, so `keepStorageFields` in [`src/plugins/index.ts`](../src/plugins/index.ts) adds the same ones when they're off: `prefix` and `_objectKey`, the folder a recording uploaded from the browser is kept in. The check compares the code with `src/migrations` both ways, with the storage plugins off and on.

To run the tests on PostgreSQL locally, set `TEST_DATABASE_URL` to a PostgreSQL server on your computer, e.g. `postgres://postgres:dev@127.0.0.1:5432/postgres`: each test file makes a database of its own there and drops it afterwards. Without it, they run on SQLite.

## Email

The site sends password-reset emails and the [Contact page's messages](#messages-from-the-contact-page) as the Microsoft 365 shared mailbox `no-reply@colomabible.org`, through Microsoft Graph:

- The web app signs in with its managed identity, so there's no password, secret or API key to store, rotate or leak.
- Exchange Online's "RBAC for Applications" lets that identity send only as `no-reply@colomabible.org`. It can't read mail or send as anyone else.
- Nobody reads the mailbox. An inbox rule on it deletes everything that arrives, including bounces, without telling the sender.
- Replies go to `webmaster@colomabible.org` (`EMAIL_REPLY_TO` in [`src/utilities/email.ts`](../src/utilities/email.ts)), except [messages from the Contact page](#messages-from-the-contact-page), whose reply-to is the visitor who sent the message.
- Emails aren't kept in Sent Items. To check whether one was delivered or bounced, use **Exchange admin center → Mail flow → Message trace** (last 90 days).

[`scripts/setup-email.ps1`](../scripts/setup-email.ps1) sets all of this up. Re-run it if the web app is ever recreated (that gives it a new identity), or to finish DKIM:

```powershell
pwsh -File scripts/setup-email.ps1 -Admin <your Microsoft 365 admin address>
```

The [staging site](#staging) sends only password-reset emails, from the same mailbox, with its own identity, which `-Staging` gives the same limited permission (see the staging site's [Setting it up](#setting-it-up)). Everything else it logs as "Email not sent" instead.

If sending fails, the error is in the app's logs ("Error sending email"). `ErrorAccessDenied` means the identity isn't authorized for the mailbox yet: re-run the script, and allow up to two hours for Exchange to pick up new permissions.

## GroupMe announcements

Accounts with the Office or Admin role post announcements to the church's GroupMe group from **GroupMe posts** in the admin. They write the announcement, check the preview, choose **Post to GroupMe…**, and confirm. Every message comes from the same bot, so the website ends each one with a line naming who posted it: a dash and the name on their account (for example "—Ann Smith"). Below the form, a list records every post: the text as written, who posted it, when, and whether GroupMe took it. Nobody can change or delete those records, admins included.

- **How it posts.** The website posts as a GroupMe bot, through GroupMe's Bots API (`POST https://api.groupme.com/v3/bots/post`), from the server: the browser never sees the bot's id.
- **One message, up to 1,000 characters.** Each announcement goes out as one GroupMe message. GroupMe's [API documentation](https://dev.groupme.com/docs/v3) limits a message to 1,000 characters (it gives no separate limit for bots, so the website assumes the same). The form counts the characters as you type, the line with your name included: most emoji count as two, and some (flags, skin tones, families) as more. It won't post more than 1,000, and neither will the website: shorten a longer announcement, or post it in two parts. Members read every message in the GroupMe app or on groupme.com, since GroupMe [stopped sending group messages by text](https://groupme.com/blog/goodbye-sms-mode) from August 2026.
- **Double posts.** The same text can't be posted again until 10 minutes after the first time, so a double click or a second editor doesn't send it twice. That goes for a post GroupMe gave no clear answer to as well (it didn't answer within 10 seconds, the connection broke, or GroupMe had a problem of its own, a 5xx): the message may have reached the group anyway. The editor is told to check the group, and the list shows the post as **Maybe posted: check the group**. If it isn't there, post it again once the 10 minutes are up. A post GroupMe clearly turned away (with a 4xx), or that never left because the website couldn't reach GroupMe at all, can be tried again straight away.
- **When GroupMe doesn't take it,** the editor sees why, and the record keeps GroupMe's HTTP status. A 400 means GroupMe didn't accept the message's text: try shortening it, and if a short test message fails too, an admin can check the bot (see [Changing the bot id](#changing-the-bot-id)). A 429 means wait a few minutes. A 5xx is GroupMe's own problem, and the message may have arrived anyway (see **Double posts**). Any other 4xx, such as 401, 403 or 404, usually means the bot was deleted or `GROUPME_BOT_ID` is wrong (see [Changing the bot id](#changing-the-bot-id)). The app's logs say "GroupMe didn't take an announcement", or "GroupMe didn't say whether it took an announcement", with the status.
- **Until it's set up,** or when `GROUPME_BOT_ID` is empty, the form says GroupMe isn't set up and won't post. That's normal for local development. Don't put the real bot id in a local `.env`: anything posted goes to the whole group. Copies made by [the restore drill](#the-restore-drill) and the [staging site](#staging) never get it either, so they can't post; the staging site refuses to post even with one.

### Setting it up

Once, by someone in the church's GroupMe group. The bot id is a secret: anyone who has it can post to the group as the bot. Keep it out of email, chat and the repository.

1. Sign in at [dev.groupme.com/bots](https://dev.groupme.com/bots) with your GroupMe account, and choose **Create Bot**.
2. Fill it in:
   - **Group:** the church's group. Check it's the right one: a bot only ever posts to the group it was made in.
   - **Name:** what members see as the sender, such as "Coloma Bible Church".
   - **Avatar URL:** optional.
   - **Callback URL: leave it empty.** See [Why there's no callback](#why-theres-no-callback).
3. Copy the new bot's **Bot ID** from the list of your bots, and save it as the repository's `GROUPME_BOT_ID` secret: run `gh secret set GROUPME_BOT_ID` and paste it when asked (or in GitHub: **Settings → Secrets and variables → Actions → New repository secret**).
4. Redeploy: `gh workflow run "Deploy to Azure"`. The deploy gives the web app the secret as its `GROUPME_BOT_ID` setting.
5. Post a short test announcement from the admin, and check that it arrives.

The bot belongs to the GroupMe account that made it, and only that account can delete it or see its id. If that person stops helping, have someone else make a new bot and change the id, as below.

### Changing the bot id

GroupMe can't give a bot a new id, so to change it (because it may have leaked, or the bot's owner is leaving), replace the bot:

1. Make a new bot, as in [Setting it up](#setting-it-up-1), steps 1 and 2.
2. Run `gh secret set GROUPME_BOT_ID` with the new bot's id, then `gh workflow run "Deploy to Azure"`.
3. Once the deploy has finished, the old bot's owner deletes it at [dev.groupme.com/bots](https://dev.groupme.com/bots). Its id stops working, so whoever has it can't post.
4. Post a test announcement.

To switch posting off, delete the secret (`gh secret delete GROUPME_BOT_ID`) and redeploy.

### Why there's no callback

A GroupMe bot can have a callback URL, to which GroupMe sends every message anyone posts in the group. The church's group carries prayer requests and other personal news meant only for its members. With no callback, GroupMe never sends any of it to the website, so none of it can end up in the site's database, logs or backups, or leak from them. The website only posts: it has no address for GroupMe to call, and of GroupMe's answer to each post it reads only the status code. All the website keeps is what editors post from the admin.

So keep the callback empty. If anyone ever sets one, GroupMe starts sending every message in the group to that address, whoever it belongs to.

## Google

The site reads two things from the church's Google account, `webmaster@colomabible.org`: the weekly bulletin Google Doc, which it saves as a PDF every Sunday, and the events Google Calendar, whose events it lists in the site's own style and whose weekly events give every page its service times. It never shows or links the live Doc: the church edits it all week, so visitors only ever see the PDFs saved here.

### How the site signs in

There's no key, password or secret anywhere. The web app already has an Azure identity (the one that sends email). Google is told to trust tokens that Microsoft issues for that one identity, and to let it act as a Google "service account", `site-reader@coloma-bible-church-website.iam.gserviceaccount.com`. The site sees only what's been shared with that address, and only to read it.

[`scripts/setup-google.sh`](../scripts/setup-google.sh) set all of this up on 2026-12-11: the Google project `coloma-bible-church-website`, the service account, the trust (a workload identity pool, `azure`, with a provider, `church-tenant`), and a Microsoft app registration, "Coloma Bible Church website: Google access", which only names the tokens the web app gets for Google. It has no permissions and no secret. Run the script again after the web app is made again (that gives it a new identity), or to check that everything is still there: it changes only what's missing. `--dry-run` shows what it would do.

The trust accepts only the live web app's identity. So on your own computer, in copies made by [the restore drill](#the-restore-drill) and on the [staging site](#staging), which switches it off in its code too, Google is switched off: the admin says so, no snapshot is taken, and pages show their fallback instead of events. That's expected. The one exception: a copy that can't sign in but has a `GOOGLE_CALENDAR_API_KEY` setting and the calendar's id reads the public calendar with that key, as the staging site does once it has one (see [The calendar, with an API key](#the-calendar-with-an-api-key)). On your own computer, a key of your own in `.env` does the same; never commit it.

### The settings

Four GitHub repository variables and a repository secret, which the deploy gives the web app as app settings of the same names. Leave any of them empty to switch that part off.

| Setting                    | Kind     | What it is                                                                                                   | Set by                    |
| -------------------------- | -------- | ------------------------------------------------------------------------------------------------------------ | ------------------------- |
| `GOOGLE_AUDIENCE`          | Variable | What the web app's Azure tokens for Google are issued for: `api://<app id>` of the app registration          | `scripts/setup-google.sh` |
| `GOOGLE_WORKLOAD_PROVIDER` | Variable | Google's trust: `projects/<project number>/locations/global/workloadIdentityPools/azure/providers/church-tenant` | `scripts/setup-google.sh` |
| `GOOGLE_SERVICE_ACCOUNT`   | Variable | The service account's address                                                                                | `scripts/setup-google.sh` |
| `GOOGLE_BULLETIN_DOC`      | Secret   | The bulletin Doc's id: the long part of its address between `/d/` and `/edit`                                | By hand                   |
| `GOOGLE_CALENDAR_ID`       | Variable | The calendar's id: in Google Calendar, the calendar's **Settings and sharing → Integrate calendar → Calendar ID** | By hand                   |

The Doc's id isn't a password, but it's a secret so that GitHub hides it in the deploy's logs, which anyone could read if the repository became public: if the Doc were ever shared by link, its id alone would open the live, unfinished bulletin. The site never writes it in its logs or the admin. The calendar's id is public anyway, since the calendar is, and the Events page's subscribe links contain it.

To change the Doc's id: run `gh secret set GOOGLE_BULLETIN_DOC` and paste it when asked (or in GitHub: **Settings → Secrets and variables → Actions → New repository secret**), then `gh workflow run "Deploy to Azure"`. To change a variable, such as the calendar's id: `gh variable set GOOGLE_CALENDAR_ID --body "<value>"`, then the same deploy.

### What's shared with the site

Share from Google, signed in as the account that owns each one, with the service account's address:

- **The bulletin Doc**, as a **Viewer**, with **Notify people** unticked. Share the Doc only, never its folder: the folder holds prayer sheets and other papers that aren't for the website.
- **The calendar**, with **See all event details**. The site reads every event's details that way, so it leaves out itself any event marked **Private** (or confidential), deleted or untitled events, and anything that isn't an ordinary event, such as out of office, focus time, birthdays or reservations Gmail added: those never reach the website. Mark an event Private in Google Calendar to keep it off the site.

`/events` lists the next 120 days, and the weekly services on every page of the site come from the same calendar (see [Weekly services and cancellations](#weekly-services-and-cancellations)). Each month has its own page, `/events/2027/01`, and each year one listing its months, `/events/2027`, from the calendar's first year with events through next year. All of them show one copy of the calendar, the *calendar snapshot* ([`src/google/calendarSnapshot.ts`](../src/google/calendarSnapshot.ts)): every event from the first day of last year through the last day of next year (a week more either side, so the first and last months show their weekly services as any other), and the calendar's first year, read at once and replaced as a whole. So all the events pages change together: a cancellation shows on `/events`, its month's page and its year's page at the same moment, never on one before another. Each page arranges its own span from the snapshot just as it did when it read that span itself, so visitors see the same pages as before. Months before last year, which rarely change, are each read on their own when someone visits them, as every month once was.

**Subscribe.** Each events page (`/events`, a year and a month) has **Subscribe to the calendar:** with links to add the calendar to Google Calendar, Apple Calendar or Outlook, or to copy its address (`SubscribeLinks` in `src/components/Events`, from the calendar id in `GOOGLE_CALENDAR_ID`). It needs nothing but the calendar being public.

Changes in Google Calendar reach the site within 15 minutes, usually within 5, on every events page at once: the [calendar refresh](#the-calendar-refresh) reads the snapshot every 5 minutes. If the jobs are paused, the first page to need the snapshot once it's 15 minutes old reads the whole of it again (one read at a time: other visitors meanwhile wait for that same read), so even then the first visitor after a quiet spell sees the calendar as it is now. However many events the snapshot holds, Google gives them up to 2,500 at a time (sometimes fewer), and the site reads on, up to twenty such pages: even at 250 a page, room for twice what three years of a dozen weekly services hold. Should it ever stop there, it logs a warning, since the later events would be missing. If Google can’t be reached, every events page keeps showing the last snapshot read, for up to a day, and otherwise says it can’t show the calendar right now. Then it tries again a minute later, rather than after 15. Signing in to Google starts with a token from the web app’s own Azure identity, which can be briefly unready (as just after a deploy), so the site asks for it up to three times, a few seconds apart.

#### The calendar refresh

So that no visitor waits for Google, the jobs timer's call every 5 minutes also runs the calendar refresh ([`src/google/refreshCalendar.ts`](../src/google/refreshCalendar.ts)). It reads the whole calendar snapshot (above): two requests to Google, the events from the first day of last year through the last day of next year and the calendar's first year, plus a request for each further page Google splits the events into, a second or two in all. After a good read it also saves the church's weekly services (the ones the home, About and Contact pages show) in Payload's key-value store, the `payload_kv` table that already exists, under the key `weekly-services` ([`src/google/weeklyServices.ts`](../src/google/weeklyServices.ts)): when they've changed, and at least once a day, so its date says when the calendar was last read. Every events page then finds the same copy, at most a few minutes old, and doesn't ask Google at all; only months before last year are read when someone visits them. The site has one App Service instance, so the job and the pages share what was read in the server's memory ([`src/google/calendarCache.ts`](../src/google/calendarCache.ts)). A restart empties that memory. What a page reads itself also goes in the data cache, which outlasts a restart (not a deploy), and which a page falls back on, up to a day old, if Google then fails.

- **When Google fails,** the run logs one error, "Couldn’t refresh the church calendar from Google, so the events pages show what was read last. …", and every events page keeps showing the last snapshot, for up to a day, as when a page's own read fails. The next run, 5 minutes later, tries again. A failed read saves nothing, so the saved copy keeps what was read last. If saving fails (the database), it logs "Couldn’t save the church’s weekly services…" and the read still counts. The home, About and Contact pages use the saved copy only when the snapshot is gone too (see [Weekly services and cancellations](#weekly-services-and-cancellations)).
- **Where the calendar isn't set up** (your computer, the restore drill, the staging site without its key), it does nothing and asks Google nothing. Nor does it save anything, so on a database that has never read the calendar the pages show no service times.
- **If the jobs stop,** the first page to need the snapshot once it's 15 minutes old reads all of it again, once for every page (see [Pausing the scheduled jobs](#pausing-the-scheduled-jobs)).

### Weekly services and cancellations

The site finds the weekly services itself, with nothing for editors to mark: a repeating event that falls on the same day of the week at the same time at least three weeks running is a weekly service. Each events page says them once, a day at a time ("Every Sunday: Sunday School 9:45 am, Morning Worship 11:00 am, …", using the events’ own titles and times, written the way the rest of the site writes times). `/events`, each year’s page and each month’s page say them the same way, in the same **Every week** box, which stays grouped by day. When one stops within what’s shown, it says "through" that date ("Every Wednesday through May 26: …"). When one began isn’t said: a series’ first date is when someone put it on the calendar, not when the church began meeting. Everything else is listed by date, and only those dates get a dot on a month's calendar. So a class that meets every other week, or once a month, is listed date by date.

**The same weekly services give the service times everywhere else.** The home page's **Service Times**, the About page's **Services** rows, the Contact page's **Join us** list and the home page's description for search engines all come from the calendar; none is typed in the admin or built into the code (the old **Site settings → Service times** are gone). Which of the weekly events they list is the About page's choice (see [The About page](#the-about-page)); their names, days and times are the calendar's, so the pages never disagree. A change in Google Calendar reaches them with the events pages, within 15 minutes.

- **Titles carry no day.** Name the events the way the pages show them: the site adds the day and time itself ("Morning Worship · Sun 11:00 am"). The four services are **Sunday School**, **Morning Worship**, **Evening Worship** and **Bible Study and Prayer Meeting**; the sermons' service labels are the same words (Sunday School, Morning Worship, Evening Worship, Other). Keep an event's title matching its sermons: if an event is retitled, the sermons filed under the old label no longer match any event, and the **Weekly services** line in [the connection check](#checking-the-connection) says so. Then retitle the event back, or a developer renames the label in `src/sermons/services.ts`.
- **What survives a change in Google Calendar.** Each About row remembers the service it picked (its title, day and time) and looks it up among the calendar's weekly services ([`src/AboutPage/serviceRows.ts`](../src/AboutPage/serviceRows.ts)): first by all three; then by the same title, at the nearest time (a time change); then by the same day and time, when exactly one service no row has claimed is there (a rename). So:
  - **A rename** (edit the event, **All events**): the pages show the new title at once. Publishing the About page, or saving it, stores the new title in the row.
  - **A time change** (**All events**), or a "this and following" split that changes the time: found by its title. While the old series still has dates, the pages show its time, then the new one's from the day the old one ends.
  - **A "this and following" split** with the same title and time: nothing changes; the site already counts it as one service.
  - **A rename and a time change at once** can't be told from a service that ended, so the row is lost: the pages leave it out, its row in the About page says to pick another service, and the **Weekly services** line says so. Do the two as separate edits, or pick the service again in the About page.
  - **Retitling the four events** with **All events**, before or after a deploy that changes the names: the row finds its service by its day and time until the new title is on the calendar, and by its title after.
- **When Google can't be read,** the pages show the weekly services of the last calendar snapshot, up to a day old, and after that the copy the calendar refresh saved (below), however old. The About page's picker says which: "The website can’t read the church’s Google Calendar right now. This list is what it read on …".
- **On a fresh database with Google down or switched off** (a new site, a restore, the staging site without its key), there's nothing to show: the home, About and Contact pages show no times, and the About page's rows show their stored titles without a day or time. The code never holds times of its own. The picker then says "The website hasn’t read the church’s Google Calendar yet, so this list is empty", and keeps what's picked.
- **The pages' service names are the calendar's titles,** so a service renamed in Google Calendar shows its new name on every page, but the sermons' labels don't follow it.
- **Weekly events that aren't services.** Every weekly event is in the About page's picker; only those with a row are listed on the home and Contact pages. The connection check mentions the others for information.

**To cancel one week of a weekly service**, in Google Calendar either:


- delete that one date (open it, **Delete**, then **This event**), or
- rename that one date so it starts with "Canceled", such as "Canceled: Bible Study and Prayer Meeting" (**This event** when asked). Anything written in its description shows too, such as why.

Either way the site shows it plainly: under the weekly services on every events page ("Not meeting Wednesday, December 23"), in that day's list with a **Canceled** label and the title struck through, with a cross on the month's calendar, and at the top of `/events` for the next three weeks. The home, About and Contact pages say it too, under that service's time, once it's the next date the service would have met. Only a weekly service's deleted date is shown: any other deleted event simply disappears, so to keep a one-off event on the site marked canceled, rename it "Canceled: …" instead of deleting it. Delete dates in Google Calendar itself (on the web or in its app); another calendar app may leave no trace of a deleted date for the site to find.

**An event's location** is optional, and worth filling in only where people need help finding the place: a bowling alley for Bowling Night, a park for a picnic. The events pages show it as a link to directions in Google Maps (opening in a new tab). A web address in the location (an online event) is linked as it is. If the location is the church's own address (it contains the street in **Site settings**), the site shows it the way the footer does, "211 Wilson St, Coloma, MI 49038", linked to directions to the church. A room typed before the address is kept ("Fellowship Hall, 211 Wilson St, Coloma, MI 49038"). Leave the location empty on the repeating services: everyone knows they meet at the church.

Other changes to one date of a weekly service are listed on that day: a date moved to another day or time says "Moved from …", and a date given its own title (say "Morning Worship: Missions Sunday") is listed under that title. Changing "this and following events" is fine: the site still sees one service.

To stop the site reading either one, remove the service account from its sharing.

### The Sunday snapshot

Every Sunday from 10:30 AM until noon, Coloma time, the site saves the bulletin Doc as a PDF in **Bulletins** in the admin, labeled with that Sunday's date ("Sunday, December 13, 2026") and named like `2026-12-13-bulletin.pdf`. Each entry says where it came from: **Weekly snapshot**, **Uploaded by an editor**, or **Restored from version history**. Only the site marks a weekly snapshot. **Restored from version history** is for the Sundays before the site took snapshots, made once from the Doc's past versions: an admin uploading through the REST API may send `source: history` when adding a Sunday; anyone else's upload, or any later change of file, is **Uploaded by an editor**.

- **How it runs.** The Logic App calls `/api/payload-jobs/run` every 5 minutes. On Sundays from 10:00 to 16:55 UTC, each call runs the snapshot job ([`src/bulletins/snapshot.ts`](../src/bulletins/snapshot.ts)), which checks the time in Coloma and does nothing outside 10:30 to noon. In the window it looks for a bulletin for that Sunday; if there's none, it exports the Doc as a PDF (what **File → Download → PDF Document** gives) and saves it. So it saves one PDF per Sunday, at about 10:30, and leaves alone a Sunday that already has one, an editor's upload included.
- **If it fails,** it logs why ("Couldn't save the bulletin for Sunday, …", with the step that failed and Google's answer) and tries again 5 minutes later, until noon. After that, nothing more happens for that Sunday: the list of bulletins then says the Sunday is missing.
- **Payload's scheduler** reads the job's cron in the server's time zone, which on App Service is UTC. It keeps one waiting job for the next run, and notes each check in a small `payload-jobs-stats` record, so a call to the endpoint costs a few database queries. A run cut off by a restart (a deploy on a Sunday morning, say) would keep Payload from queuing another, so the site clears away any run still unfinished after 30 minutes.
- **The PDFs** are in the media storage account's `media` container, under `bulletins/`, so the nightly backup copies them with the rest of the media. On your own computer they go in `public/bulletins/`, which Git ignores.

### A missing or wrong week

Anyone with the Office or Admin role can fix it, from **Bulletins** in the admin:

1. In Google Docs, open the bulletin and choose **File → Download → PDF Document**. For an older week, first open **File → Version history** and pick that Sunday's version.
2. **A missing Sunday:** choose **Create New**, pick the Sunday, upload the PDF and save. **A wrong one:** open that Sunday's bulletin, choose a new file and save. A Sunday still to come gets a warning under it: "This Sunday hasn’t come yet. Once saved, the website shows this PDF as the newest bulletin right away, and won’t save the Google Doc that Sunday."

The site uses the PDF as uploaded, and marks it **Uploaded by an editor**. A Sunday can have only one bulletin, and only a Sunday can have one: the admin says so if you pick another day.

### The bulletins' addresses

Each Sunday's PDF is at `/bulletins/<date>.pdf`, such as `/bulletins/2026-12-13.pdf`, and every page links there. The address stays the same when an editor replaces the PDF. It's served by [`src/app/(frontend)/bulletins/[file]/route.ts`](<../src/app/(frontend)/bulletins/[file]/route.ts>), which finds that Sunday's bulletin and passes the file on from Payload's own file route, with the same access rules (anyone may read bulletins), the file's ETag and ranges (which PDF viewers ask for), opening in the browser and saved as "Coloma Bible Church bulletin 2026-12-13.pdf". Browsers keep it for 5 minutes.

Payload's own addresses, `/api/bulletins/file/2026-12-13-bulletin.pdf?prefix=bulletins`, keep working, so links shared before still open. The `?prefix=bulletins` was only Payload's way of naming the folder in the `media` container that bulletins are kept in: the Azure storage plugin adds it to the address of every file stored in a folder, and the file route finds the file without it.

Every link to a bulletin's PDF (the home page's panel, Resources' bulletins, and the featured and earlier ones on `/bulletins`) opens it in a new tab, like the constitution's and the full statement's PDFs, and its name for screen readers ends "(PDF, opens in a new tab)" (the shared [`NewTabLink`](../src/components/NewTabLink/index.tsx)). The featured bulletin's button already says "Open the PDF", so its name ends "(opens in a new tab)" only.

### Bulletin previews

The website shows each bulletin as a small picture of its PDF's first page: on the home page, under **Latest Bulletins** on Resources, and on `/bulletins`, where this week's is larger and the earlier ones are a grid. Until a bulletin's picture is made, it shows a PDF icon instead.

- **Made by the site.** A minute or so after a PDF is saved (the Sunday snapshot, an editor's upload, or a new file chosen), the site draws the first page, 800 pixels wide, with [pdf.js](https://mozilla.github.io/pdf.js/) and a canvas ([`@napi-rs/canvas`](https://github.com/Brooooooklyn/canvas), which brings its own prebuilt binary, so the server needs nothing installed), and saves it as a WebP in **Media**, in a folder called **Bulletin previews** ([`src/bulletins/preview`](../src/bulletins/preview)). The bulletin's **Preview** field, in the admin's sidebar, shows it. Nobody edits these: a new PDF gets a new picture in place of the old one, and deleting a bulletin deletes its picture.
- **Never part of the save.** It's drawn after the save has answered, so a PDF that can't be drawn never stops one: the page shows the icon, the log says "Couldn’t make the preview of the bulletin for …" with the reason, and the site tries again later.
- **In a process of its own.** The page is drawn by a separate Node process ([`drawFirstPage.mjs`](../src/bulletins/preview/drawFirstPage.mjs)), one at a time, so the site goes on answering while it draws, and a PDF that's too much to draw stops only that process, never the site. The site stops it at 30 seconds, or (on the server's Linux) above 768 MB of memory, and Node stops it above 384 MB for JavaScript; Linux stops it before the site if the server runs short of memory. PDFs over 50 MB aren't drawn, and a picture in a PDF over 25 megapixels (the most Google Docs takes) is left off the page. A long, narrow page is shown by its top, at most twice as tall as it's wide. These limits are `DRAW_LIMITS` in [`render.ts`](../src/bulletins/preview/render.ts). Before drawing, the site notes the try on the bulletin as if it would fail, so if the site itself stops meanwhile (restarted, say), that bulletin waits its turn like any failure rather than being tried again at once.
- **The job that catches up.** Each call to the jobs endpoint (every 5 minutes) runs the **Bulletin previews** job ([`src/bulletins/preview/backfill.ts`](../src/bulletins/preview/backfill.ts)): it makes up to 5 missing previews, newest Sunday first, so after the deploy that brought previews, the bulletins already saved get pictures within about 40 minutes, with nothing for anyone to do. With none missing, it costs two small queries: the other one finds any preview not yet marked as one (see [Media](#media)). After a failure it waits 10 minutes before trying that bulletin again, then twice as long each time, up to a day.
- **Checked before each deploy.** The build job checks its package can draw a page, and the preflight asks the build to draw one in App Service's own Node image (`/api/health/previews`, which draws once per server and is otherwise instant). A build that can't is never deployed.
- **Shown as drawn.** Pages show the picture itself, a WebP of 20 to 100 KB, or the 600-pixel copy Media makes of it, whichever the box it's shown in needs (128 to about 290 pixels wide, twice or three times that on a sharp screen), straight from storage like every Media photo ([`src/components/BulletinPage`](../src/components/BulletinPage/index.tsx); see [How pages show photos](#how-pages-show-photos)). Never the 300-pixel copy: a small preview's text drawn from it comes out gray and soft on a sharp screen. Never through Next.js' image optimizer, which resized each one on the server for each size a page asked for (over a second a picture after each deploy emptied its cache), nor through the site, which passed them on from storage one at a time (3 to 5 seconds each with 12 on the Bulletins page). Only the ones in view load at first. Each address ends with when the picture's item was last saved, so a new picture gets a new address. The bulletins' PDFs keep their own 5 minutes (see [The bulletins' addresses](#the-bulletins-addresses)).

**If previews stop appearing** (new bulletins keep the icon):

1. Search the logs ([Logs](#logs)) for `make the preview of the bulletin` (the message itself has a curly apostrophe, "Couldn’t", which a search typed with a straight one misses). Each try also logs "Making the preview of the bulletin for … (try N)" before it draws. One bulletin failing again and again is usually its PDF: the reason says so ("took over 30 seconds", "needed over 768 MB of memory", "over the 50 MB a preview is drawn from", or pdf.js's own, such as "Invalid PDF structure"). Open it, and if it's broken or unusually heavy, upload it again from Google Docs (**File → Download → PDF Document**); a new file is tried at once. Every bulletin failing is the site: `GET /api/health/previews` answers with `"status": "ok"` when the site can draw pages, and HTTP 503 when it can't, with the reason in the log.
2. Check the jobs still run: the **Site down** alert would say if the Logic App's calls fail.
3. A preview deleted from Media by mistake is made again by the next run of the job. To make one again for any other reason, choose the bulletin's PDF again and save.

Drawing a bulletin's page takes a second or two and 100–300 MB, in its own process, one at a time; a 25-megapixel picture in it takes about 600 MB. The pictures are about 20–100 KB each, kept with the rest of Media (with the smaller copies Media makes of every picture), so the nightly backup copies them.

### Checking the connection

Above the list of bulletins, those with the Office or Admin role see whether the site can sign in to Google, read the bulletin Doc (with its name and when it was last edited) and read the calendar (with its name and how many upcoming events the site can show) and whether the pages show the church's weekly services as they should (the **Weekly services** line, below), with what to do about anything that fails, and whether last Sunday's bulletin is missing. The same check, as JSON, is at `GET /api/google-status` (the weekly services line is its `services`: `state`, `summary`, `notes` and `info`), for accounts with the Office or Admin role. The check asks Google at most every 3 minutes; it never shows a token or the Doc's or calendar's id.

What its answers usually mean:

- **Signing in failed** at "exchanging the Azure token": the web app has a new identity, or `GOOGLE_AUDIENCE` or `GOOGLE_WORKLOAD_PROVIDER` is wrong. Run `scripts/setup-google.sh` again. At "acting as the service account": the same, or `GOOGLE_SERVICE_ACCOUNT` is wrong.
- **Can't read the bulletin Doc or the calendar** (HTTP 404 or 403): it isn't shared with the service account, or its secret has the wrong id.
- **The API is switched off** ("has not been used in project" or `SERVICE_DISABLED`): run `scripts/setup-google.sh` again, which turns the APIs on.
- **Weekly services** is a green tick when the home, About and Contact pages show the church's weekly services from the calendar, with the list of them ("The home, About and Contact pages show 4 weekly services from the calendar: Sunday School · Sun 9:45 am; …"). Otherwise it's a "!", highlighted like a failure, with a note for each thing to fix ([`src/google/serviceCheck.ts`](../src/google/serviceCheck.ts)):
  - **A sermon service with no matching weekly event.** "Sermons are filed under the service “Evening Worship”, but no weekly event on the calendar has that title (the calendar has: …)." The sermons' service labels are the weekly events' titles (see [Sermons](#sermons)), so someone retitled an event. Retitle it back in Google Calendar, or a developer renames the label in `src/sermons/services.ts` (the stored value and the addresses stay). Only services that have sermons are checked, and Other never is.
  - **An About row whose service is gone.** "About page > Services has “Evening Worship”, which is no longer a weekly event on the calendar, so the About, home and Contact pages leave it out." Pick another service for that row, or delete it. This is what a rename together with a time change looks like (see [Weekly services and cancellations](#weekly-services-and-cancellations)).
  - **An About row with no service picked** ("About page > Services has a row with no service picked, so the About, home and Contact pages leave it out.") or **a service picked in more than one row** ("About page > Services has “Morning Worship · Sun 11:00 am” in more than one row, so the About, home and Contact pages show it for the first only."). The About page can be published with such rows, with a warning under each, so this line says so too.
  - **No weekly events**, or no rows on the About page: the home, About and Contact pages show no service times.
  - **The calendar hasn't been read yet** (a new database with Google out of reach): the pages show no times.
  If the About page couldn't be read, the tick lists the calendar's weekly services and says which of them the pages show wasn't checked. Two things are only for information, with no "!": a weekly event with no row on the About page ("“Youth Group · Fri 7:00 pm” meets every week on the calendar but has no row on the About page, so only the Events pages list it."), and the calendar being unreadable right now, when the pages show the weekly services the site read earlier (with the date, if it's the saved copy). The line is left "not checked" where the site can't read the calendar at all (your computer, the staging site without its key).

### If the bulletin moves to a new Doc, or the calendar changes

1. Share the new Doc or calendar with the service account, as above. Remove the service account from the old one's sharing.
2. Set the `GOOGLE_BULLETIN_DOC` secret (`gh secret set GOOGLE_BULLETIN_DOC`) or the `GOOGLE_CALENDAR_ID` variable (`gh variable set GOOGLE_CALENDAR_ID --body "<id>"`) to the new id, and run the deploy.
3. Check the connection above the list of bulletins.

Saved bulletins stay as they are: they're PDFs on the site, not links to the Doc.

## Yearly checklist

- Check the sponsorship's remaining balance and end date in the Azure portal.
- Node.js 24 reaches end of life in April 2028. Update `linuxFxVersion` in `main.bicep` and `node-version` in the workflows before then.
- PostgreSQL 17 reaches end of life in November 2029. Before then, upgrade the server (Azure upgrades a flexible server's major version in place) and change `version` in `main.bicep` and the `postgres:17` images in the workflows and [`scripts/pg.sh`](../scripts/pg.sh) to match. Run "Back up database" first.
- Move FFmpeg to the newest [`imageio-ffmpeg`](https://pypi.org/project/imageio-ffmpeg/#files) wheel: change its address and SHA-256 together in [`scripts/copy-ffmpeg.sh`](../scripts/copy-ffmpeg.sh). It opens files people upload, so it should be current. The browser's build moves separately: see [Deploying](#deploying-and-rolling-back).
- Remove admin accounts for people who no longer help with the site.
- Confirm the nightly backups are still succeeding in the Actions tab.
