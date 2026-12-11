# Operating the website

How to deploy, roll back, watch, back up, restore and recover the Coloma Bible Church website. Commands assume the [Azure CLI](https://learn.microsoft.com/cli/azure/) and [GitHub CLI](https://cli.github.com/) are installed and signed in. In Git Bash, run `export MSYS_NO_PATHCONV=1` first.

## What's where

Everything runs in the `rg-cbc-website` resource group (Central US) of the "Microsoft Azure Sponsorship" subscription.

| Resource                                         | What it is                                                                                                                       |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `app-heedy36tgrl2q`                              | App Service web app running the site and the Payload admin                                                                       |
| `db-account-heedy36tgrl2q`                       | Cosmos DB for MongoDB (free tier): all pages, posts, users and form submissions, in the `cbc` database, until the site moves to PostgreSQL |
| `pg-heedy36tgrl2q`                               | Azure Database for PostgreSQL flexible server: where the site's content moves to, in its `cbc` database. Made once the `POSTGRES_ADMIN_PASSWORD` secret is set (see [Cosmos DB and PostgreSQL](#cosmos-db-and-postgresql)). |
| `stheedy36tgrl2q`                                | Storage account for media uploads. The website holds its key.                                                                    |
| `staudheedy36tgrl2q`                             | Public storage account for sermon recordings. Anyone can download a recording whose address they know, but nobody can list them. The website holds its key. |
| `strelheedy36tgrl2q`                             | Private storage account for the last build that passed the deploy's smoke test (`releases/last-good.zip`), which a failed deploy goes back to. The website has no key to it. |
| `stbakheedy36tgrl2q`                             | Backup storage account: database dumps, copies of the media and recordings, and logs. Geo-redundant (a copy in East US 2). The website has no key to it, and nothing in it can be deleted or overwritten for 120 days, by anyone (see [Backups](#backups)). |
| `logic-jobs-heedy36tgrl2q`                       | Calls `/api/payload-jobs/run` every 5 minutes, which runs scheduled publishing                                                   |
| `no-reply@colomabible.org` (Microsoft 365)        | Shared mailbox the site sends password-reset and form emails from, through the web app's managed identity                        |
| `ag-cbc-website` and the `alert-*` rules         | Alert emails to the `ALERT_EMAIL` GitHub variable                                                                                |
| The church's GroupMe bot ([dev.groupme.com/bots](https://dev.groupme.com/bots)) | Posts the admin's announcements to the church's GroupMe group. Its id is the `GROUPME_BOT_ID` secret (see [GroupMe announcements](#groupme-announcements)). |

The `cbc` database shares the free tier's 1000 RU/s among its collections, but Cosmos DB lets at most 25 collections share a database's throughput. The site has 27, so two of them have 400 RU/s of their own. In production those are `groupme-posts`, for [GroupMe announcements](#groupme-announcements), and `activities`, for the [activity log](#activity-log), and so they are in any new copy of the site: the deploy makes them first, with their own throughput, before the site starts and makes the rest ([`scripts/dedicated-collections.sh`](../scripts/dedicated-collections.sh)). The free tier doesn't cover those collections, so they cost about $23 a month each (about $46 in all), paid from the sponsorship. A developer adding a collection needs to make room for it first: see [Adding a collection](#adding-a-collection).

The deploy identity `id-cbc-website-github` (resource group `rg-cbc-website-identity`) lets GitHub Actions sign in to Azure. It's a Contributor on `rg-cbc-website` only. The restore drill has its own, `id-cbc-website-drill`, and its own resource group, `rg-cbc-website-drill`, which is empty between drills (see [The restore drill](#the-restore-drill)).

Cosmos DB, the PostgreSQL server and the media, recordings and backup storage accounts are protected by delete locks (`az lock list -g rg-cbc-website`). Remove a lock only to delete that resource on purpose. The PostgreSQL server's lock covers its firewall rules and its database too: they can be changed, but not deleted. The releases account has none: losing it loses only the build a failed deploy would go back to, and the next good deploy keeps a new one.

All of this is in the repository: [`main.bicep`](../main.bicep) has everything the "Deploy to Azure" workflow deploys, [`infra/bootstrap.bicep`](../infra/bootstrap.bicep) the resource groups and the deploy identity, and [`infra/protect.bicep`](../infra/protect.bicep) the locks. The last two need a subscription Owner, so [`scripts/setup-azure.sh`](../scripts/setup-azure.sh) applies them (see [Rebuilding from scratch](#rebuilding-from-scratch)). The PostgreSQL server gets its lock only once it exists, so after the server is first made, an Owner runs `az deployment group create -g rg-cbc-website -n cbc-website-protect -f infra/protect.bicep -p postgres=true` (or `scripts/setup-azure.sh` again, which checks).

### Cosmos DB and PostgreSQL

The site is moving its content from Cosmos DB to PostgreSQL, the database Payload supports best. For a while there are both, and the `DATABASE` GitHub variable says which one the site uses: `cosmos` (or unset) or `postgres`. The deploy gives the web app that database's address, as its `DATABASE_URL` setting. [Moving to PostgreSQL](#moving-to-postgresql) has the steps, and the way back.

- **The PostgreSQL server** (`pg-heedy36tgrl2q`) is the smallest kind: Burstable B1ms (1 processor core, 2 GiB of memory), PostgreSQL 17, with 32 GiB of storage that doubles itself rather than fill up. It costs about $18 a month. The deploy makes it, empty, once the `POSTGRES_ADMIN_PASSWORD` secret is set; until then, there isn't one.
- **Burstable** means it normally runs at a fifth of its processor and banks credits while it does, which it spends to run faster when it's busy. If they run out, pages slow down, and an alert says so (see [Alerts](#alerts)).
- **The admin account** is `cbcadmin`, with the password in the `POSTGRES_ADMIN_PASSWORD` secret, which nobody needs to see: the deploy gives it to the server and to the site together. To change it, see [Rotating keys and secrets](#rotating-keys-and-secrets).
- **Connections.** The server allows about 35. The site keeps up to 10 open; while a deploy's preflight runs, its copy of the site keeps up to 10 more; the backup and the move use one or two.
- **Who can reach it.** It's on the internet, but its firewall lets in only the web app's outbound addresses (one `app-<address>` rule each), and only over an encrypted connection (TLS) with the admin password, which is long and random. Other customers' web apps in Azure share those addresses, so the password still matters. Anything else that connects opens a rule of its own for its address first, and closes it after, with [`scripts/pg-firewall.sh`](../scripts/pg-firewall.sh): `runner-deploy` for the deploy's preflight, `runner-backup` for the nightly backup, and `admin` for an admin's computer. Closing a rule points it at 192.0.2.1, an address no machine uses, since the delete lock keeps rules from being deleted; the old `every-address` rule, which let in every address, points there too. Each rule change takes the server about a minute, so every runner's open and close adds about a minute to its workflow.
  - **The web app's rules** are kept by the deploy (`scripts/pg-firewall.sh allow-app`, right after the Bicep step): it lists the rules once and adds an `app-…` rule only for an outbound address that has none, so a deploy with nothing to add makes no changes. Once every address has a rule, it narrows `every-address` to 192.0.2.1. If the app's addresses change (a plan change can do it), the next deploy adds the new ones. Rules for addresses the app has lost stay, since the lock forbids deleting them; they let in only addresses that were the app's. To close one: lift the lock briefly and delete it, or point it at 192.0.2.1 (`az postgres flexible-server firewall-rule create -g rg-cbc-website --server-name pg-heedy36tgrl2q -n app-<address with dashes> --start-ip-address 192.0.2.1 --end-ip-address 192.0.2.1`).
  - **From your computer**, to restore a dump or run a script with `DATABASE_URL` set to the site's database, open the server to your address first, and close it after:
    ```bash
    bash scripts/pg-firewall.sh open rg-cbc-website admin
    # ...psql, pg_restore or pnpm payload run...
    bash scripts/pg-firewall.sh close rg-cbc-website admin
    ```
  - **A workflow run cancelled partway** may leave its rule open until that workflow next runs. To close it now: `bash scripts/pg-firewall.sh close rg-cbc-website runner-deploy` (or `runner-backup`). To see every rule: `az postgres flexible-server firewall-rule list -g rg-cbc-website --server-name pg-heedy36tgrl2q -o table`.
- **Cost, all in.** Today Cosmos DB's free tier covers 25 collections, and the two that need throughput of their own cost about $46 a month (see [Adding a collection](#adding-a-collection)). PostgreSQL adds about $18. About 30 days after the move, a pull request removes Cosmos DB and those $46 with it, so the site's database then costs about $18 a month in all.

On PostgreSQL, Payload keeps each collection in a set of tables, made by the migrations in [`src/migrations`](../src/migrations): see [Changing the database's tables](#changing-the-databases-tables).

## Editors and admins

Every account on `/admin` is an editor or an admin:

- **Editors** manage pages, posts, sermons, media, categories, and the header and footer, and post announcements to GroupMe. They can change their own name and password, and see who changed the site's content in the [activity log](#activity-log).
- **Admins** can also add and remove accounts, change roles, manage forms and redirects, and read form submissions, which hold visitors' personal details. In the activity log they also see account changes and who signed in.

To add someone, an admin opens **Users → Create New**, enters their name, email and a temporary password, and picks a role. Every account needs a name: the activity log shows it, and GroupMe announcements are signed with it. The new person then uses **Forgot password** on the sign-in page to choose their own. To change a role, open the person's account and change **Roles**.

The site always keeps at least one admin: the last admin can't remove their own admin role or delete their account. Give admin only to people who need it.

On an empty database, the first account made on `/admin` becomes an admin. In production the site allows that only while the web app's `ALLOW_FIRST_USER` setting is `true`, which only a brand-new site with nothing to restore needs: set it with `az webapp config appsettings set -g rg-cbc-website -n app-heedy36tgrl2q --settings ALLOW_FIRST_USER=true`, create the account, then remove it with `az webapp config appsettings delete -g rg-cbc-website -n app-heedy36tgrl2q --setting-names ALLOW_FIRST_USER`. (The next deploy removes it too.)

## Activity log

**Activity** in the admin lists who changed what on the website, and when, newest first: who did it and their account, what they did, the item, and which of its fields changed. Use **Filters** to see one person, one kind of item (say, Sermons) or one sort of change. The dashboard shows the latest ten under **Recent activity**, each item's sidebar has a **History of this item** link, and each account a **What this person changed** link.

What it records:

- **Changes** to pages, posts, sermons, speakers, series, sermon audio, media and its folders, categories, the header and footer, forms (a form's **Emails**, which say who receives its submissions, included), redirects, GroupMe posts and accounts: creating, changing and deleting them, replacing an upload's file (listed as `file`), and restoring an earlier version. For pages, posts and sermons it tells **Saved a draft**, **Published** and **Unpublished** apart, whether one item is published or many at once. A publish lists the fields that changed on the website since it was last published; a first publish lists none, since all of it is new. Restoring an earlier draft over a published item, other than with **Restore as draft**, takes the item off the website, and says so.
- **The speaker check:** an editor saying a recording is by its sermon's speaker (**The speaker is right**), or taking that back. The site taking it back by itself, when the sermon's speaker or the recording's file changes, isn't recorded.
- **Who did it**, by their name and email at the time, which stay if the account is later renamed or removed. Anyone can give their account any name, someone else's included, but no two accounts share an email, so the email in **Who** is what tells people apart (the **Account** column links to the account, under its current name). A change nobody signed in made says what made it: "a visitor" (one of the site's forms), "scheduled publishing (set up by …)", a script such as "the sermon import", or "the system".
- **Signing in:** each sign-in; each failed one, and why (a wrong password, no account with that email, or the account is locked), with the email typed: in full when it's an account's, mostly hidden (`j***@gmail.com`) when it isn't, and not at all when it doesn't look like an email address, since it may be a password typed in the wrong box; an account locked after 5 wrong passwords in a row (nobody can sign in to it for 15 minutes, unless an admin unlocks it, which is recorded too); a password reset asked for, when a reset email went to an account; and a password reset with the emailed link. Anyone can ask for a reset by typing an address, but only the account's owner gets the link.
- **Form submissions,** only as "A visitor submitted the form “Contact”".

Who sees what: editors see the changes to the site's content. Only admins see account changes (new accounts, role and password changes, deleted accounts), signing in, and form submissions.

What it never records:

- **What was in a field,** only which fields changed: never the words of a page, a password, or a visitor's answers to a form.
- **Pages' and posts' automatic draft saves,** which come every few seconds while someone types. The publish that follows says what changed.
- **Saves that change nothing.**
- **Sign-in attempts the site turns away before checking them:** more than 10 in 15 minutes from one address are told "Too many attempts" (see [`src/proxy.ts`](../src/proxy.ts)).
- **Changes made around the site's usual saving:** the old-site import's own records, and anything done straight in the database.

Nobody can change or delete an entry, admins included. Entries are kept for good; each is a few hundred bytes. The log starts on the day it was deployed: nothing from before then is in it.

Recording never gets in the way of a change: if an entry can't be written, the change is saved anyway, and the app's logs say "Couldn't add to the activity log". In the database, the log is the `activities` collection, with 400 RU/s of its own (about $23 a month; see [What's where](#whats-where)).

## Deploying and rolling back

- **Deploy:** push to `main`. The "Deploy to Azure" workflow runs checks, applies `main.bicep`, builds and deploys. Pushes that only change Markdown files don't deploy. Pull requests only run the checks.
- **Preflight.** Before the new build replaces the live site, the deploy starts it on GitHub's runner with the web app's own settings, against the live database (which lets the runner in only while the job runs: see [Cosmos DB and PostgreSQL](#cosmos-db-and-postgresql)), and requires `/api/health`, `/admin/login` (followed through its redirects) and `/` to answer 200 ([`scripts/preflight.sh`](../scripts/preflight.sh), [`scripts/check-site.sh`](../scripts/check-site.sh)). A build that can't start is never deployed, and the site keeps the build it has: the run fails at **Preflight** with the build's output, secrets masked.
  - **Time:** a minute or two when the build is good; up to about 5 minutes before it gives up on one that isn't.
  - **In a container.** The build runs in a Docker container (a pinned Node 24 image) that sees only its own folder and the app's settings: not the runner's files, processes or environment. So its code, every npm package in it, can't reach the job's Azure sign-in, its GitHub tokens or the tools later steps run: it gets what it gets on App Service. (A separate Linux user isn't enough, since the runner image leaves the Azure CLI's and Node's folders writable by everyone.) CI tests this on a stand-in release ([`scripts/test-preflight.sh`](../scripts/test-preflight.sh)).
  - **What it does to the database** is what the deploy would have done: Payload creates any missing collections and indexes (on PostgreSQL, it runs any new migrations instead) and runs `onInit`. Jobs and email don't run on the runner. These stay even when the build is blocked, so a blocked build's new collections and indexes may need removing by hand if the fix renames or drops them. As with any deploy, a change must still work with the build before it, which the live site runs until the deploy.
  - **What it can't catch:** `main.bicep` changes, which the infra job applies first, and anything that only fails on App Service itself.
- **Automatic rollback.** Each build that passes the smoke test is kept as `last-good.zip` in the private storage account `strelheedy36tgrl2q`, whose key the website doesn't have (never as an Actions artifact: a build holds the app's keys; the build's artifact is deleted as soon as the deploy job has it). If the zip deploy started but the site then fails the smoke test, the deploy puts that build back and checks the site again; the run still fails, so GitHub emails about it. Cancelling the run during the zip deploy or smoke test tries the same, but GitHub stops a cancelled job after 5 minutes, which may cut it short: after cancelling, check the site, and if it's broken, run the deploy again or roll back by hand. Rolling back restores only the code, not settings `main.bicep` changed.
  - **Smoke test:** [`scripts/check-site.sh`](../scripts/check-site.sh) on the live site: the same three addresses, each request giving up after 20 seconds, retried for up to 6 minutes.
  - **When the old build fails too,** the problem is more likely the database or Azure than the code; the rollback says so, and so does the preflight when the live site's health check fails as well.
  - **Rollback drill:** `gh workflow run "Deploy to Azure" -f rollback_drill=true` deploys as usual and then rolls back to the build it just kept, to show rolling back works.
- **Redeploy without code changes** (for example after changing a GitHub secret or variable): `gh workflow run "Deploy to Azure"`
- **Roll back by hand:** `git revert <bad commit>` and push. This keeps the current infrastructure and restores the old code. The automatic rollback doesn't change `main`, so after it, revert too, or the next deploy brings the bad code back (its preflight stops a build that can't start). If the rollback said the old build failed too, check the database and Azure before reverting anything: the code may be fine.
- **Never** use "Re-run all jobs" on an older workflow run. It re-applies that commit's `main.bicep`, including its app settings.

## Alerts

Alerts are emailed to the address in the `ALERT_EMAIL` GitHub variable (`gh variable set ALERT_EMAIL --body <address>`, then redeploy).

| Alert                      | Meaning and first steps                                                                                       |
| -------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Site down                  | The 5-minute jobs call failed twice in 15 minutes. Open the site, then check the logs.                        |
| Server errors (HTTP 5xx)   | 5 or more errors in 15 minutes. Check the logs for the error.                                                 |
| Database near its limit    | Cosmos DB has been above 90% of its throughput for 30 minutes, so pages will be slow. (Until Cosmos DB is removed.) |
| PostgreSQL CPU credits     | The PostgreSQL server has had almost no CPU credits for an hour, so it runs at a fifth of its speed and pages are slow. Usually a burst of visitors or a heavy import; it recovers once things are quiet. If it keeps happening, the next size up (Standard_B2s, in `main.bicep`) is faster, but costs several times as much: check the price first. |
| PostgreSQL storage         | The server's disk is over 80% full. At 90% Azure doubles it by itself; when that happens, raise `storageSizeGB` in `main.bicep` to match, or every deploy fails (a disk can't shrink). |
| PostgreSQL failed connections | 25 or more connections failed in 15 minutes. If the site is down too, the password it has may be wrong: redeploy (`gh workflow run "Deploy to Azure"`). If the site works, a workflow or script may have the wrong password, or someone is trying passwords from an address the firewall lets in, such as another app sharing the web app's addresses (see [Cosmos DB and PostgreSQL](#cosmos-db-and-postgresql)); the long random password stops them. |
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
| Database, Cosmos backups  | Inside Cosmos DB, every 4 hours                             | 7 days; restore needs a paid support plan |
| Database, PostgreSQL's own backups | Inside the PostgreSQL server, restorable to any moment, in Central US only | 35 days                    |
| Media, deleted or replaced | `stheedy36tgrl2q` soft delete and versions                 | 120 days                                 |
| Media, nightly copy       | `stbakheedy36tgrl2q` → `media`                              | Indefinitely; replaced files' old versions 121 days |
| Recordings, deleted or replaced | `staudheedy36tgrl2q` soft delete and versions         | 120 days                                 |
| Recordings, nightly copy  | `stbakheedy36tgrl2q` → `sermons`                            | Indefinitely; replaced files' old versions 121 days |

The "Back up database" workflow runs nightly at 08:17 UTC. It dumps the database the `DATABASE` variable names: Cosmos DB's dumps end in `.archive.gz` (`mongodump`), PostgreSQL's in `.dump` (`pg_dump`'s own compressed format, which `pg_restore` reads). It proves each dump restores, into a throwaway database of the same kind, and compares a random sample of the media and recording copies with their sources, byte for byte. Run it by hand before risky changes: `gh workflow run "Back up database"`; add `-f database=postgres` or `-f database=cosmos` to dump that one whatever the site uses. GitHub emails whoever last edited the workflow if a scheduled run fails.

PostgreSQL also keeps its own backups, for 35 days, from which Azure can make a new server as the database was at any moment in that time (see [The database](#the-database)). They stay in Central US; the nightly dumps are the copy that outlives the region.

Azure watches too, in case GitHub stops running the workflow: every 6 hours the `logic-backup-check-heedy36tgrl2q` Logic App lists the daily dumps, and the "Backup late" alert emails when the newest is over 2 days old. It lists them with a link that can only list that container and lasts a year from the latest deploy, so if nothing has been deployed for a year, the alert fires until the next deploy renews it.

The dumps contain password hashes and form submissions, so they're kept only in the backup account. Never attach them to workflow runs or commit them: this repository may become public. Don't share download links to the backup account.

Everything in `stbakheedy36tgrl2q` is immutable for 120 days, and the policy is **locked** (since 2026-10-29): deleting or overwriting anything in it fails for its first 120 days, whoever tries, a subscription Owner or someone with the account's key included. So neither a mistake, the website, nor someone who takes over the Azure subscription or GitHub can destroy a recent backup. Files that were there before the lock had their own policies locked the same day. Locking can't be undone: the 120 days can only be lengthened, and Azure won't delete the account while it holds protected files, so retiring it means stopping the backups and waiting 121 days. The delete lock stops the account from being deleted by mistake meanwhile.

The account is geo-redundant: Azure keeps a copy in East US 2, the region paired with Central US, so the backups survive the loss of Central US. If that happens, Microsoft fails the account over, or you can (`az storage account failover`), and the restore steps below then work as written.

## Restoring

### A deleted or replaced media file

1. In the Azure portal, open `stheedy36tgrl2q` → Containers → `media`, and turn on "Show deleted blobs".
2. For a deleted file, choose **Undelete**. For a replaced file, open the file's **Versions** tab and choose **Make current version**.
3. If it's older than 120 days, copy it back from `stbakheedy36tgrl2q` → `media`.

Sermon recordings work the same way, in `staudheedy36tgrl2q` → `sermons`, with the nightly copy in `stbakheedy36tgrl2q` → `sermons`.

### The database

Restore a dump of the kind the site uses (see [Cosmos DB and PostgreSQL](#cosmos-db-and-postgresql)): a `.dump` into PostgreSQL, or an `.archive.gz` into Cosmos DB.

#### PostgreSQL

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
3. Restore into production during a quiet time. Stop the web app (`az webapp stop -g rg-cbc-website -n app-heedy36tgrl2q`) and disable the Logic App, so nobody uses the site while its database is empty. This needs PostgreSQL 17's `psql` and `pg_restore` (on Windows, from the PostgreSQL installer, choosing only its command line tools). From the repository's root:
   ```bash
   bash scripts/pg-firewall.sh open rg-cbc-website admin
   url=$(az webapp config appsettings list -g rg-cbc-website -n app-heedy36tgrl2q --query "[?name=='DATABASE_URL'].value | [0]" -o tsv)
   psql "$url" -v ON_ERROR_STOP=1 -f scripts/empty-postgres.sql
   pg_restore --dbname="$url" --no-owner --no-privileges --exit-on-error ~/cbc-restore/cbc.dump
   bash scripts/pg-firewall.sh close rg-cbc-website admin
   ```
   The first and last lines let your computer reach the server, and then stop it (see [Cosmos DB and PostgreSQL](#cosmos-db-and-postgresql)). `$url` is the site's database, password included: don't paste it anywhere. [`scripts/empty-postgres.sql`](../scripts/empty-postgres.sql) drops every table in it, with its rows, so check `$url` is the database you mean first: this is the step that can't be undone.
4. Start the web app (`az webapp start -g rg-cbc-website -n app-heedy36tgrl2q`). As it starts, it runs any migrations newer than the dump. Then re-enable the Logic App by redeploying: `gh workflow run "Deploy to Azure"`. The accounts come back with the data, so the restore never needs a first account or the `ALLOW_FIRST_USER` setting (see [Editors and admins](#editors-and-admins)).
5. Delete `~/cbc-restore`: the dump holds password hashes and form submissions.

**From PostgreSQL's own backups**, for a moment in the last 35 days that no dump has: `az postgres flexible-server restore -g rg-cbc-website -n pg-restore-<date> --source-server pg-heedy36tgrl2q --restore-time <UTC time, like 2026-12-01T09:00:00Z>` makes a new server, with the database as it was then and the same password. Dump it (`pg_dump --format=custom --file=cbc.dump "<the site's $url, with pg-restore-<date> as the server>"`; if it can't connect, add a firewall rule for your address with `az postgres flexible-server firewall-rule create`), restore that dump as in steps 3 to 5, then delete the new server (`az postgres flexible-server delete -g rg-cbc-website -n pg-restore-<date>`), which costs money while it exists.

#### Cosmos DB

Cosmos DB can only build unique indexes on empty collections, so never drop collections. Empty them and restore the data into them.

1. Download a dump into a folder outside the repository, so it can't be committed by mistake. For example, the last one before the problem started:
   ```bash
   mkdir -p ~/cbc-restore && cd ~/cbc-restore
   az storage blob list --account-name stbakheedy36tgrl2q --auth-mode key -c database --prefix daily/ --query "[].name" -o tsv
   az storage blob download --account-name stbakheedy36tgrl2q --auth-mode key -c database -n daily/<name> -f cbc.archive.gz
   ```
2. Inspect it locally first: `docker run -d -p 27017:27017 mongo:7.0`, then `mongorestore --uri mongodb://localhost:27017 --archive=cbc.archive.gz --gzip --noIndexRestore`.
3. Restore into production during a quiet time. Stop the web app (`az webapp stop -g rg-cbc-website -n app-heedy36tgrl2q`) and disable the Logic App, so nobody uses the site while its collections are empty. Then empty every collection with `mongosh` (`db.getCollectionNames().forEach(c => db[c].deleteMany({}))` against the `cbc` database), then run `mongorestore --uri "<primary connection string>" --nsInclude "cbc.*" --archive=cbc.archive.gz --gzip --noIndexRestore`. Get the connection string with `az cosmosdb keys list -g rg-cbc-website -n db-account-heedy36tgrl2q --type connection-strings`.
4. Start the web app (`az webapp start -g rg-cbc-website -n app-heedy36tgrl2q`), then re-enable the Logic App by redeploying: `gh workflow run "Deploy to Azure"`. The accounts come back with the data, so the restore never needs a first account or the `ALLOW_FIRST_USER` setting (see [Editors and admins](#editors-and-admins)).
5. Delete `~/cbc-restore`: the dump holds password hashes and form submissions.

The restore drill rehearses this every month. Still, practise it yourself against a local database now and then, so it's familiar before it's needed.

## Rebuilding from scratch

For when the resource group or the subscription is lost, or the site moves to another subscription. Everything but the content is rebuilt from the repository; the content comes back from the backup account (`stbakheedy36tgrl2q`, or wherever its copies are).

You need to be an Owner of the Azure subscription and an admin of the GitHub repository, with the Azure CLI, GitHub CLI and Node.js installed and signed in.

1. **Build the site, empty.** From the repository's root:

   ```bash
   scripts/setup-azure.sh --alert-email webmaster@colomabible.org
   ```

   It creates the resource groups and the deploy identity, sets the repository's secrets and variables, runs the "Deploy to Azure" workflow and adds the delete locks. Add `--resource-group <name>` to build into a new resource group (its resources get new names), and `--no-free-tier` if another Cosmos DB account in the subscription already has the free tier.

   If the site was on PostgreSQL, first run `gh variable set DATABASE --body postgres` (a new repository won't have it). The script then generates the `POSTGRES_ADMIN_PASSWORD` secret if it's missing, and the deploy makes the PostgreSQL server.

   The deploy starts the site once, which makes the collections and their indexes (on PostgreSQL, its tables). Then stop it until the database is restored, so nobody uses an empty site: `az webapp stop -g <resource group> -n <web app>`. Don't create an account on `/admin` or set `ALLOW_FIRST_USER`: everyone's accounts come back with the database.

2. **Restore the database** as in [The database](#the-database) above, steps 3 to 5 for its kind. The web app is already stopped.

3. **Restore the media and recordings** from the backup account's copies, with a read SAS on the source container and a write SAS on the destination container (`az storage container generate-sas`, as in [`backup.yml`](../.github/workflows/backup.yml)):

   ```bash
   azcopy copy "https://<backup account>.blob.core.windows.net/media/*?<sas>" "https://<media account>.blob.core.windows.net/media?<sas>" --recursive
   azcopy copy "https://<backup account>.blob.core.windows.net/sermons/*?<sas>" "https://<audio account>.blob.core.windows.net/sermons?<sas>" --recursive
   ```

4. **Email.** The new web app has a new identity, so run `scripts/setup-email.ps1` again (see [Email](#email)).

5. **The domain.** Point DNS at the new web app and set the `SITE_URL` variable, then redeploy. Until then, search engines are kept away: `robots.txt` disallows everything while the site is built for its `azurewebsites.net` address, and that hostname always answers with `X-Robots-Tag: noindex`.

6. **Check** that `/api/health` answers, editors can sign in (everyone's sessions ended with the old `PAYLOAD_SECRET`), a sermon plays and `/podcast.xml` lists episodes. Then run "Back up database" by hand, and update the names in [What's where](#whats-where).

## The restore drill

On the 3rd of every month, the "Restore drill" workflow ([`restore-drill.yml`](../.github/workflows/restore-drill.yml)) proves that the backups bring the site back. It restores the newest nightly dump, so its copy runs on the database that dump came from: Cosmos DB or PostgreSQL. In the empty resource group `rg-cbc-website-drill`, it:

1. Builds a copy of the site from `main.bicep`, with `drill=true`: no alerts, scheduled jobs or backup account. For a Cosmos DB dump it has a paid Cosmos DB account, since the site has the subscription's one free tier; for a PostgreSQL dump, a PostgreSQL server of its own, with a random password, and no Cosmos DB. Only the workflow's own runner can reach the copy's web app. Only the runner and that web app can reach a Cosmos DB copy; a PostgreSQL copy takes connections from the runner and from anywhere in Azure, any customer's address included, since its web app has too many possible addresses to list; its long random password, which the workflow never puts on a command line, is what keeps others out for the hour or so it exists.
2. On Cosmos DB, makes the collections that have throughput of their own, as the deploy does ([`scripts/dedicated-collections.sh`](../scripts/dedicated-collections.sh)), then starts the copy, restores the dump into it and starts it again, as a real restore does, so what the site does to its data as it starts (giving older recordings their public ids, for one) runs on the restored data. On PostgreSQL, restores the dump into the empty database first, then starts the copy, which runs any migrations newer than the dump, as the site would after a restore.
3. Checks that the backup account has every media file and recording the restored database names, then copies the media and the newest recordings into the copy.
4. Checks that pages, sermons, the podcast feed and playback work, and that signing in works, as a temporary admin it adds straight to the copy's database.
5. Deletes everything in the resource group ([`scripts/empty-drill-group.sh`](../scripts/empty-drill-group.sh)), even when an earlier step fails or times out. That script refuses any resource group whose name doesn't end in `-drill`.

It takes about an hour, and the copy's database, billed by the hour, costs about 15 cents for it on Cosmos DB, or a few cents on PostgreSQL. The run's summary says which dump it restored and what it checked, with counts only. GitHub emails whoever last changed the workflow when a scheduled run fails. To run it by hand: `gh workflow run "Restore drill"`.

It signs in to Azure as `id-cbc-website-drill`, which can manage only `rg-cbc-website-drill` and read the backup account's `database`, `media` and `sermons` containers (not its logs). [`scripts/setup-azure.sh`](../scripts/setup-azure.sh) sets it up. Like the deploy identity, it trusts any workflow run on `main`, so the jobs that sign in run no third-party JavaScript: the site is built in a job that can't sign in, as in the deploy. The deploy's preflight runs the built site, but in a container with only the app's settings, which can't reach the job's sign-in.

If the "Delete the copy" step fails, delete what's left by hand (`az resource list -g rg-cbc-website-drill`): a Cosmos DB copy's database, 1800 RU/s (the shared 1000 plus 400 for each of the two collections with their own), costs about $3.50 a day, and a PostgreSQL copy's server about 60 cents a day.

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
# A new PostgreSQL password, once there's a server: the deploy sets it on the server and in the
# site's settings together
openssl rand -base64 32 | tr -d '/+=\n' | gh secret set POSTGRES_ADMIN_PASSWORD
# New database and media storage keys
for k in primary secondary primaryReadonly secondaryReadonly; do
  az cosmosdb keys regenerate -g rg-cbc-website -n db-account-heedy36tgrl2q --key-kind $k
done
az storage account keys renew -g rg-cbc-website -n stheedy36tgrl2q --key primary
az storage account keys renew -g rg-cbc-website -n stheedy36tgrl2q --key secondary
az storage account keys renew -g rg-cbc-website -n staudheedy36tgrl2q --key primary
az storage account keys renew -g rg-cbc-website -n staudheedy36tgrl2q --key secondary
# Rebuild the app settings with the new values
gh workflow run "Deploy to Azure"
```

The GroupMe bot's id can't be renewed this way: replace the bot as in [Changing the bot id](#changing-the-bot-id).

## Sermons

Sermons live under **Sermons** in the admin, with **Speakers**, **Series** and **Sermon audio** beside them.

- **Adding one:** create the sermon, then upload its recording (MP3 or M4A) from the **Audio** field. The file goes straight from the browser to `staudheedy36tgrl2q`, and the site reads its length a few seconds after the upload. Add the Bible passages as book, chapter and verses; they drive the passage search. Publish it, or schedule it to publish later.
- **Two sermons with the same date and title** (a morning and an evening message): the second one's slug clashes. Choose **Unlock** next to the slug in the sidebar and add `-pm` to the end.
- **Deleting a speaker, series or recording** is turned away while any sermon uses it, drafts included, with a message naming the sermons: deleting it would quietly take it off them. The old site lost the preacher of hundreds of sermons that way, when his account was removed. Take it off those sermons, or give them another, first, and publish the change on a published sermon. Restoring an old version of a sermon can bring back a link to something deleted since, so check the sermon after restoring one.
- **Duplicates:** a recording belongs to one sermon, and each morning and evening service has one sermon a day (Sunday School and Other may have several). Giving a sermon a recording another published sermon has, or publishing a second sermon for the same service on the same day, fails with a message naming the other sermon. Only those changes are checked, so duplicates already on the site (the old site had some, and the import keeps them) don't get in the way of other edits. Restoring an old version that would publish a duplicate fails with only a general message: choose **Restore as draft** instead, then publish it to see why. Each publish is checked before it's saved, so two at the same moment (two editors, or a scheduled publish) could both get through; the note below then shows the pair. The **Possible duplicates** note in a sermon's sidebar lists sermons, drafts included, within two weeks that have a similar title, passage or a recording that looks like the same one uploaded twice, and any with the same recording. A recording uploaded within a week of another of about the same length and size shows it as **Possible duplicate of**; different sermons are often about the same length, so if these two are different, tick **Not a duplicate** there. To fix a duplicate, unpublish the extra sermon, take its recording off it, and then delete the recording if no other sermon uses it. If it was imported and the import may be run again, also add its old id (in its sidebar) to `SKIP_LEGACY_IDS` in `importMapping.ts`.
- **Renaming a speaker or series** updates search on all of their sermons. It can take a minute for someone with hundreds of sermons.
- **Unpublishing** a sermon removes it from the site and the podcast. Its recording's `/sermons/audio/…` address stops working, but the file stays in storage, and its direct Azure address still works for anyone who saved it. Taking the recording off the sermon and then deleting it under **Sermon audio** stops that address working too, but copies are kept:
  - **Still public, for up to 120 days.** A deleted or replaced recording becomes a previous version in `staudheedy36tgrl2q`, and anyone with its version id can still download it by adding `?versionid=<id>` to its old address. Azure sends the id with every download, so anyone who downloaded the recording may have it. Visitors can't list versions, so nobody else can find it.
  - **Privately, for longer:** after that, for 120 days in soft delete in `staudheedy36tgrl2q`, and indefinitely in the nightly copy in `stbakheedy36tgrl2q`.
  - **To make it disappear now,** open `staudheedy36tgrl2q` → Containers → `sermons` in the Azure portal, turn on "Show deleted blobs", open the file, and delete its previous versions on its **Versions** tab. They then stay in soft delete, privately, for 120 days; nothing can remove them sooner. To remove the last copy, delete the file in `stbakheedy36tgrl2q` → `sermons` once it's more than 120 days old.
- Lists, the podcast feed and the sitemap update as soon as a sermon is published or changed, and at least hourly otherwise.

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
    - **Result:** every speaker with two or more recordings was recognised, with no wrong suggestion.
- **First time per recording.** A recording is listened to the first time someone asks, which takes some seconds, and its voiceprint is kept. [`scripts/voiceprints.ts`](../scripts/voiceprints.ts) listens to all of them in one go (run it after importing many). New uploads are listened to when a sermon first uses them.
- **Speaker check.** The dashboard lists published sermons whose recording sounds strongly like someone other than their speaker, and not like them: likely a slip when the sermon was entered.
  - **The speaker is right.** An editor who's sure can say so, in the check or in the warning under the sermon's speaker, and the check then leaves that sermon out. The note under the speaker then says who confirmed it and when, with an **Undo** button.
  - **Where it's kept.** It's stored on the recording (shown read-only in its sidebar as **Speaker confirmed**), and only for that speaker. Saving the sermon with a different speaker, or replacing the recording's file, takes it back; saving it with the confirmed speaker doesn't, so it can be said before the sermon is first saved.
- **From a recording to its sermons.** A recording's sidebar links to the sermons list, filtered to that recording. Like the list itself, it goes by each sermon's latest version, drafts included: a published sermon whose newer draft switched recordings shows under the new one. Deleting a recording still checks both.
- **Voiceprints are kept private.** They identify people, so they're kept in a collection nobody can read through the API or see in the admin. They're deleted with their recording, or when its file is replaced, and used only for these suggestions. They're derived data: deleting them all loses nothing, since they're made again from the recordings.
- **A new model or new slicing** gives new voiceprints, kept beside the old ones, which are no longer compared. Run `scripts/voiceprints.ts` after deploying it, then delete the old ones.

### The voice model

The admin suggests who preached a sermon from its recording's voice, with SpeechBrain's ECAPA speaker model ([speechbrain/spkrec-ecapa-voxceleb](https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb), Apache-2.0) exported to ONNX.

- **Building it.** The **Voice model** workflow (run by hand) builds it with [`scripts/voice/export-model.py`](../scripts/voice/export-model.py). It pins everything:
  - the model's Hugging Face commit, and the SHA-256 of each file it loads from there (`UPSTREAM` in `export-model.py`), checked before anything opens them, since loading them runs code;
  - the exact Python packages, by hash, in [`scripts/voice/requirements.txt`](../scripts/voice/requirements.txt);
  - Python 3.11.

  It checks the export against SpeechBrain itself on fixed test signals, refusing to store it if they differ. It builds in a job that can't sign in to Azure; a second job stores the result.
- **Where it's kept.** The `voice-models` container in `staudheedy36tgrl2q` (private) holds `ecapa-<sha256>.onnx`, plus the files it was built from, in case they leave Hugging Face. The nightly backup copies that container like the recordings.
- **Rebuilding.** Building again from the same pins on the same runner gives the same file; the workflow's summary says whether it matched the one the site uses. (A build on Windows differs in its bytes, though not in its results.)
- **Changing the model.** Change the pins (a new commit needs new hashes in `UPSTREAM`: Hugging Face's file listing of the commit gives the large files', and the small ones can be fetched at it and hashed), run the workflow, and point the site at the new file's SHA-256. Voiceprints made by the old model aren't compared with the new model's; see [Speaker suggestions](#speaker-suggestions).

### The podcast

The feed is at `/podcast.xml`, with every published sermon that has a recording, Sunday School included. It's ready to submit to Apple Podcasts (Podcasts Connect) and Spotify (Spotify for Creators), but only after both of these:

1. **The site is on `colomabible.org`.** Directories remember the feed's address, so `feedUrl` in [`src/sermons/podcastConfig.ts`](../src/sermons/podcastConfig.ts) is fixed to `https://colomabible.org/podcast.xml`. Don't submit the `azurewebsites.net` address.
2. **There's artwork:** a square JPEG or PNG between 1400 and 3000 pixels. Put it under `public/` and set `image` in `podcastConfig.ts`. Give each new version a new file name, because podcast apps cache artwork by its address.

Apple and Spotify send ownership codes to the owner address in `podcastConfig.ts` (`webmaster@colomabible.org`), which is public in the feed.

Episode links in the feed, and the download link under each sermon's player, go through `/sermons/audio/<public id>.mp3`, which redirects to Azure, so recordings can move without breaking anyone's subscription. A recording's public id is the site's own, never its id in the database, so moving to another database doesn't change it either. The site gives each new recording a random one, which nobody can change. Recordings uploaded before there were public ids got random ones too, as the first build with public ids started (in its deploy's preflight); their links changed then, before the site was public.

### Importing the old archive

[`scripts/import-sermons.ts`](../scripts/import-sermons.ts) copies the Church Plant Media archive into the site: recordings into `staudheedy36tgrl2q`, then speakers, series and sermons into Payload. Its header lists every option. It's safe to re-run: it matches what it imported before and leaves sermons alone once they exist, unless `--overwrite` is given.

To bring over sermons added to the old site since the last run, take a fresh export (below) and run it with that alone, pointing `DATABASE_URL` and the `AZURE_AUDIO_*` settings at the site, with the database opened to your computer (and closed after) as in [Cosmos DB and PostgreSQL](#cosmos-db-and-postgresql):

```bash
pnpm payload run scripts/import-sermons.ts -- --old-site cms-old-site.json --dry-run
```

Then again without `--dry-run`. Don't pass `--overwrite`: sermons have been corrected on this site since they were imported (speakers, dates, recordings), and it would put the old site's values back.

- Run it with `--dry-run` first and read the warnings. They point out what the old site leaves unclear, such as two sermons sharing a recording. Settle them by editing the lists at the top of [`src/sermons/importMapping.ts`](../src/sermons/importMapping.ts).
- To delete an imported sermon for good, add its old id (shown in the sermon's sidebar) to `SKIP_LEGACY_IDS` in `importMapping.ts` first. Otherwise the next run creates it again.
- Taking a recording off an imported sermon is safe: later runs don't put it back, and don't copy it again if no other sermon uses it. They mention it in a warning, which `AUDIO_OVERRIDES` in `importMapping.ts` can silence.
- If some recordings fail to copy, run it again later. It links them to their sermons and lists which ones it linked.
- It writes slowly (`--delay`, 250 ms by default), so the site stays responsive within Cosmos DB's 1000 RU/s while it runs.

#### Keeping everything the old site knew

[`scripts/export-old-site.js`](../scripts/export-old-site.js) saves every sermon's and file's page in the old admin as `cms-old-site.json`: every field (video, notes, featured and tags included), and what a file's page shows, such as who uploaded it and when. Sign in to the old admin, paste the script into the browser's console, and wait a few minutes for the download. It only reads. The old admin's lists skip some sermons that share a date with another, so the script also opens every id the lists left out.

Passing that file to the import as `--old-site` then:

- Gives it the sermons and recordings to import, in place of the older `cms-export.json` and audio records.

- Keeps each page as an **Old site record** (under Archive, at the bottom of the admin's menu), with the tags inside each recording, e.g. a preacher's name as its artist. They're read-only, and the list's search looks through all of it. A sermon's or recording's sidebar links to its record.
- Gives each recording its old file id.
- Brings over the recordings no sermon on the old site uses, so editors can give them sermons. Church Plant Media's `sample-audio.mp3` is left out. To delete one of these for good, add its file name to `SKIP_RECORDINGS` in `importMapping.ts` first; otherwise the next run copies it again.

## Upgrading Payload

Dependabot opens a grouped pull request for Payload packages each month. CI never connects to Cosmos DB, so a green check isn't enough:

1. Run "Back up database" by hand.
2. Merge during a quiet time and watch the logs during startup for index errors.
3. Adding a **unique** field to a collection that already has documents fails on Cosmos DB (unique indexes need empty collections). Plan those changes ahead. A field can be unique everywhere else with `unique: !isCosmosDb()` ([`src/utilities/isCosmosDb.ts`](../src/utilities/isCosmosDb.ts)), as recordings' `publicId` is.
4. An upgrade that adds collections of its own needs room for them first, as in [Adding a collection](#adding-a-collection).
5. An upgrade that changes Payload's own tables fails the **Tests on PostgreSQL** check until the pull request has a migration for it, as in [Changing the database's tables](#changing-the-databases-tables).

## Adding a collection

For developers. Payload makes a MongoDB collection in the `cbc` database for each of its collections (the plugins' and Payload's own, such as `payload-preferences`, included), one more for each collection or global with versions or drafts (`_<slug>_versions`), and one, `globals`, for the header and footer. That's 27 today. A test (`tests/int/collectionCount.int.spec.ts`) counts them and fails until the two steps below are done.

Cosmos DB lets at most 25 collections share the database's 1000 RU/s. Each one past that needs 400 RU/s of its own, which the free tier doesn't cover: about $23 a month each. The Cosmos DB account's throughput limit allows exactly the shared 1000 RU/s plus 400 for each of those, so nothing can raise the bill by itself.

Payload can't make a collection with its own throughput: once the account has a throughput limit, Cosmos DB makes one only when asked for it explicitly, which Payload, going through the MongoDB driver, can't do. So [`scripts/dedicated-collections.sh`](../scripts/dedicated-collections.sh) makes them, with 400 RU/s each, and Payload finds them there. Its list must name every collection past the 25th. The deploy runs it right after applying `main.bicep`, before the new code starts, and the restore drill runs it before starting its copy. It only makes what's missing.

So when a change adds a MongoDB collection (a new collection, versions or drafts on an existing collection, versions on a global, or a plugin or upgrade that brings its own), in the same pull request:

1. Raise `dedicatedCollections` in [`main.bicep`](../main.bicep) by one for each.
2. Add each to the list in `scripts/dedicated-collections.sh`, by the name Payload gives it in MongoDB. That's the slug as Mongoose makes it plural (one ending in "s" stays as it is, and `event` becomes `events`), or `_<slug>_versions`. Check it in a local MongoDB if unsure.
3. Say in the pull request what it adds to the bill.

Miss step 1, and the deploy stops before the new code goes out, since Cosmos DB won't go over the limit. Miss step 2, and Cosmos DB refuses to create the collection when the new code starts, so the site can't start: that's what took the site down on 2026-10-30, when GroupMe announcements were first added. Never declare such a collection in `main.bicep` instead: each deploy would set it back to what `main.bicep` says, dropping the indexes Payload made.

Removing a collection from the code doesn't remove it from Cosmos DB, nor stop its bill. To stop paying for one with its own throughput, run "Back up database" by hand, drop the collection (`az cosmosdb mongodb collection delete -g rg-cbc-website -a db-account-heedy36tgrl2q -d cbc -n <name>`), and only then take it off the script's list and lower `dedicatedCollections`. Lowering it first makes every deploy fail, since Cosmos DB refuses a throughput limit below what's already provisioned. Freeing a place among the 25 that share (by dropping one of those) doesn't move a collection with its own throughput back into the shared 1000 RU/s, so it doesn't lower the bill either.

## Changing the database's tables

For developers. The site can run on PostgreSQL as well as MongoDB: a `DATABASE_URL` starting `postgres://` picks Payload's PostgreSQL adapter (`src/payload.config.ts`). There, every collection is a set of tables, and the tables of any database not on your own computer come only from the **migrations** in [`src/migrations`](../src/migrations): SQL files that Payload runs in order and records in the `payload_migrations` table.

- **Production runs new migrations as it starts.** The deploy's preflight starts the new build against the live database before the zip deploy (see [Deploying and rolling back](#deploying-and-rolling-back)), so a new migration has already run there while the live site still runs the build before it. A migration stays when the deploy is blocked or rolled back: a rollback restores only the code.
- **A database on your own computer** (`localhost` or `127.0.0.1` in `DATABASE_URL`) is different: Payload changes its tables to match the code as it starts, without migrations. The tests do the same on theirs. Payload never does that to any other database, and nobody should: never run `pnpm payload migrate:fresh`, `migrate:reset`, `migrate:down` or `migrate:refresh` against the site's database.

When a change adds, removes or changes a field or a collection (a plugin's or an upgrade's included), in the same pull request:

1. Make the change, then write its migration: `pnpm payload migrate:create <short-name>` with a `postgres://` `DATABASE_URL` set (any will do: it compares the code with the latest snapshot, `src/migrations/*.json`, and doesn't connect), then `pnpm exec prettier --write src/migrations`. It writes the migration, its snapshot and a new `src/migrations/index.ts`, which `src/payload.config.ts` hands to Payload.
2. Read the SQL in the new file's `up`. It's what will run against the live database.
3. **Add before you remove.** Since the build before is still live when the migration runs, a migration may only add: tables, columns, indexes. To rename or remove a field, first deploy code that no longer uses it, and drop the column in a later pull request. Changing a field's type is a removal too. A new field that's required needs a `defaultValue`, or the migration fails on a table that has rows; so does a new unique field when existing rows share a value.
4. Commit all of it. The **Tests on PostgreSQL** check fails while the code and `src/migrations` disagree, runs every migration on an empty database, and runs the tests on PostgreSQL, the copy from MongoDB that [Moving to PostgreSQL](#moving-to-postgresql) uses among them. Never edit a migration that has been deployed; write a new one.

The code must have the same fields wherever it runs, or a migration made on your computer lacks columns that production writes. The Azure storage plugins add fields only when they're switched on, which is only in production, so `keepStorageFields` in [`src/plugins/index.ts`](../src/plugins/index.ts) adds the same ones when they're off: `prefix` and `_objectKey`, the folder a recording uploaded from the browser is kept in. The check compares the code with `src/migrations` both ways, with the storage plugins off and on.

While the site can still run on Cosmos DB, the rules in [Adding a collection](#adding-a-collection) and [Upgrading Payload](#upgrading-payload) apply as well. MongoDB and SQLite don't use the migrations.

To run the tests on PostgreSQL locally, set `TEST_DATABASE_URL` to a PostgreSQL server on your computer, e.g. `postgres://postgres:dev@127.0.0.1:5432/postgres`: each test file makes a database of its own there and drops it afterwards. Without it, they run on SQLite.

## Moving to PostgreSQL

The site stays on Cosmos DB until someone moves it, with the steps below. Merging the change that added PostgreSQL changed nothing for visitors, and the first steps don't either: the site keeps running on Cosmos DB, untouched, until step 6. Allow an afternoon for the first three steps, mostly waiting, and a quiet hour or two for the rest. You need to be an admin of the GitHub repository; step 2 also needs an Azure subscription Owner.

1. **Set the server's password.** First, an Owner of the Azure subscription makes sure Azure will make the server here (the deploy can't: it may only change the site's own resource group). `az provider register -n Microsoft.DBforPostgreSQL --wait` turns PostgreSQL on for the subscription, and `az postgres flexible-server list-skus -l centralus -o table` should then list `Standard_B1ms`; if it fails or doesn't, stop here and ask Azure support. Then this makes a long random password and saves it as the `POSTGRES_ADMIN_PASSWORD` secret, without showing it to anyone:
   ```bash
   openssl rand -base64 32 | tr -d '/+=\n' | gh secret set POSTGRES_ADMIN_PASSWORD
   ```
2. **Make the server:** `gh workflow run "Deploy to Azure"`, and wait for it to pass. The first time, making the server adds about 10 minutes. It's empty, and the site doesn't use it yet. Then an Owner adds its delete lock: `az deployment group create -g rg-cbc-website -n cbc-website-protect -f infra/protect.bicep -p postgres=true`. If Azure can't make the server, every deploy fails at the infra job until the secret goes: `gh secret delete POSTGRES_ADMIN_PASSWORD`, then `gh workflow run "Deploy to Azure"`. Anything half-made stays in the resource group until deleted by hand.
3. **Rehearse the move.** Nothing here touches the live site.
   1. Run the **Move database** workflow: in GitHub, **Actions → Move database → Run workflow**, type `copy to postgres` in the box, and run it. Or `gh workflow run "Move database" -f confirm="copy to postgres"`. It copies everything from Cosmos DB into PostgreSQL (with [`scripts/copy-mongo-to-postgres.ts`](../scripts/copy-mongo-to-postgres.ts)), checks the copy, and lists what it copied in the run's summary: each collection's count in Cosmos DB and in the copy, and anything left out on purpose (such as references to documents deleted long ago). It reads Cosmos DB with a read-only key, so it can't change anything there. Expect it to take tens of minutes; note how long, for step 4.
   2. Back up that copy: `gh workflow run "Back up database" -f database=postgres`.
   3. Then run the restore drill on it: `gh workflow run "Restore drill"`, before the next nightly backup (08:17 UTC), which would make a Cosmos DB dump the newest again. It builds a copy of the site on the newest dump and checks that pages, sermons, recordings, the podcast and signing in all work: the site on PostgreSQL, with the real content, before any visitor sees it. If anything fails, stop here: the live site is still on Cosmos DB, and nothing needs undoing.
4. **Announce a pause in editing** at a quiet time, lasting as long as the rehearsal's copy took plus about half an hour. From the start of step 5 until step 6's deploy, the site refuses every change by itself ([`src/proxy.ts`](../src/proxy.ts)): visitors can read it, but nobody can sign in, save, upload, post to GroupMe or send a form, and scheduled publishing waits until after the switch. Anything changed in Cosmos DB after the copy would be lost, which the pause prevents. Save the podcast feed to compare later: `curl -s https://app-heedy36tgrl2q.azurewebsites.net/podcast.xml > podcast-before.xml`.
5. **Copy for real:** run **Move database** again, with **Start over** and **For real** ticked (`-f start_over=true -f final=true`), so it pauses changes on the site, empties the rehearsal's copy and copies the latest content. Wait until it has passed: its summary starts "Everything is copied". If it fails, it ends the pause itself, and the site carries on on Cosmos DB, unchanged.
6. **Switch:** `gh variable set DATABASE --body postgres`, then `gh workflow run "Deploy to Azure"`. Start it only after step 5 has passed, never queued behind it: the deploy refuses to switch unless the copy for real has passed, with changes paused since. The site switches when the deploy's infra job gives the web app its new database address, which also ends the pause: it restarts on PostgreSQL then, a few minutes into the run. Then the preflight starts the new build against PostgreSQL, and the smoke test checks the live site. If the deploy fails after its infra job, the site is on PostgreSQL already: check it, and if it's broken, take the way back below.
7. **Check:** sign in to the admin, open a few pages and sermons, play a recording, and look at **Activity**. Check every podcast episode kept its `<guid>`, or podcast apps would list it again as new, and its recording's link (the `<enclosure>`), which they download it from. Every item gets a new id in the move, but neither is made from it. This prints nothing when they all did:
   ```bash
   episodes() { grep -oE '<guid[^<]*</guid>|<enclosure url="[^"]*"' | sort; }
   diff <(episodes < podcast-before.xml) <(curl -s https://app-heedy36tgrl2q.azurewebsites.net/podcast.xml | episodes)
   ```
   If the move's run warned that the search results weren't made again, make them now: in the admin, **Search**, then **Reindex**. Make one small edit and publish it. Then run `gh workflow run "Back up database"`, which now dumps PostgreSQL, and when it's done, `gh workflow run "Restore drill"`.
8. **Tell editors they can edit again.**
9. **Keep Cosmos DB for 30 days**, unchanged and unused, as the way back. Its last nightly dumps stay in the backup account too (daily ones 121 days, monthly ones 3 years). After that, a pull request removes Cosmos DB, with its delete lock, its alert and the workflows' Cosmos DB parts, which stops its $46 a month. Delete the Cosmos DB account's lock just before merging it.

**The way back**, while Cosmos DB is still there: `gh variable set DATABASE --body cosmos`, then `gh workflow run "Deploy to Azure"`. The site goes back to Cosmos DB as it was at the copy in step 5: everything changed since the switch (edits, new sermons and uploads' records, accounts, form submissions, the activity log) is no longer on the site. It's still in PostgreSQL, and in its nightly dumps, so it can be looked up there and entered again by hand; do that before any new move, since **Start over** erases it from PostgreSQL. So decide early, ideally before editing resumes. Uploaded files themselves stay in storage either way. After Cosmos DB is removed, the only way back is restoring a dump, as in [Restoring](#restoring).

If a move stops partway (the run fails), the site is still on Cosmos DB and unchanged: read the run's log, fix the cause, and run it again with **Start over** ticked. A copy for real that fails ends its pause on changes; if the run couldn't (say, it was cancelled), any deploy ends it. To call off the switch after a copy for real has passed, deploy without changing `DATABASE`: that ends the pause too. The workflow refuses to run once `DATABASE` is `postgres`, or once the site uses PostgreSQL, so it can never copy over the live database, and refuses a rehearsal while changes are paused for a copy for real. It waits for any deploy that's running, and a deploy waits for it, so neither changes the site under the other; don't start a deploy while it's waiting.

## Email

The site sends password-reset and form emails as the Microsoft 365 shared mailbox `no-reply@colomabible.org`, through Microsoft Graph:

- The web app signs in with its managed identity, so there's no password, secret or API key to store, rotate or leak.
- Exchange Online's "RBAC for Applications" lets that identity send only as `no-reply@colomabible.org`. It can't read mail or send as anyone else.
- Nobody reads the mailbox. An inbox rule on it deletes everything that arrives, including bounces, without telling the sender.
- Replies go to `webmaster@colomabible.org` (`EMAIL_REPLY_TO` in [`src/utilities/email.ts`](../src/utilities/email.ts)), except form notifications, whose reply-to is the visitor who filled in the form.
- Emails aren't kept in Sent Items. To check whether one was delivered or bounced, use **Exchange admin center → Mail flow → Message trace** (last 90 days).

[`scripts/setup-email.ps1`](../scripts/setup-email.ps1) sets all of this up. Re-run it if the web app is ever recreated (that gives it a new identity), or to finish DKIM:

```powershell
pwsh -File scripts/setup-email.ps1 -Admin <your Microsoft 365 admin address>
```

If sending fails, the error is in the app's logs ("Error sending email"). `ErrorAccessDenied` means the identity isn't authorized for the mailbox yet: re-run the script, and allow up to two hours for Exchange to pick up new permissions.

## GroupMe announcements

Editors and admins post announcements to the church's GroupMe group from **GroupMe posts** in the admin. They write the announcement, check the preview, choose **Post to GroupMe…**, and confirm. Every message comes from the same bot, so the website ends each one with a line naming who posted it: a dash and the name on their account (for example "—Ann Smith"). Below the form, a list records every post: the text as written, who posted it, when, and whether GroupMe took it. Nobody can change or delete those records, admins included.

- **How it posts.** The website posts as a GroupMe bot, through GroupMe's Bots API (`POST https://api.groupme.com/v3/bots/post`), from the server: the browser never sees the bot's id.
- **One message, up to 1,000 characters.** Each announcement goes out as one GroupMe message. GroupMe's [API documentation](https://dev.groupme.com/docs/v3) limits a message to 1,000 characters (it gives no separate limit for bots, so the website assumes the same). The form counts the characters as you type, the line with your name included: most emoji count as two, and some (flags, skin tones, families) as more. It won't post more than 1,000, and neither will the website: shorten a longer announcement, or post it in two parts. Members read every message in the GroupMe app or on groupme.com, since GroupMe [stopped sending group messages by text](https://groupme.com/blog/goodbye-sms-mode) from August 2026.
- **Double posts.** The same text can't be posted again until 10 minutes after the first time, so a double click or a second editor doesn't send it twice. That goes for a post GroupMe gave no clear answer to as well (it didn't answer within 10 seconds, the connection broke, or GroupMe had a problem of its own, a 5xx): the message may have reached the group anyway. The editor is told to check the group, and the list shows the post as **Maybe posted: check the group**. If it isn't there, post it again once the 10 minutes are up. A post GroupMe clearly turned away (with a 4xx), or that never left because the website couldn't reach GroupMe at all, can be tried again straight away.
- **When GroupMe doesn't take it,** the editor sees why, and the record keeps GroupMe's HTTP status. A 400 means GroupMe didn't accept the message's text: try shortening it, and if a short test message fails too, an admin can check the bot (see [Changing the bot id](#changing-the-bot-id)). A 429 means wait a few minutes. A 5xx is GroupMe's own problem, and the message may have arrived anyway (see **Double posts**). Any other 4xx, such as 401, 403 or 404, usually means the bot was deleted or `GROUPME_BOT_ID` is wrong (see [Changing the bot id](#changing-the-bot-id)). The app's logs say "GroupMe didn't take an announcement", or "GroupMe didn't say whether it took an announcement", with the status.
- **Until it's set up,** or when `GROUPME_BOT_ID` is empty, the form says GroupMe isn't set up and won't post. That's normal for local development. Don't put the real bot id in a local `.env`: anything posted goes to the whole group. Copies made by [the restore drill](#the-restore-drill) never get it either, so they can't post.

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

1. Make a new bot, as in [Setting it up](#setting-it-up), steps 1 and 2.
2. Run `gh secret set GROUPME_BOT_ID` with the new bot's id, then `gh workflow run "Deploy to Azure"`.
3. Once the deploy has finished, the old bot's owner deletes it at [dev.groupme.com/bots](https://dev.groupme.com/bots). Its id stops working, so whoever has it can't post.
4. Post a test announcement.

To switch posting off, delete the secret (`gh secret delete GROUPME_BOT_ID`) and redeploy.

### Why there's no callback

A GroupMe bot can have a callback URL, to which GroupMe sends every message anyone posts in the group. The church's group carries prayer requests and other personal news meant only for its members. With no callback, GroupMe never sends any of it to the website, so none of it can end up in the site's database, logs or backups, or leak from them. The website only posts: it has no address for GroupMe to call, and of GroupMe's answer to each post it reads only the status code. All the website keeps is what editors post from the admin.

So keep the callback empty. If anyone ever sets one, GroupMe starts sending every message in the group to that address, whoever it belongs to.

## Yearly checklist

- Check the sponsorship's remaining balance and end date in the Azure portal.
- Node.js 24 reaches end of life in April 2028. Update `linuxFxVersion` in `main.bicep` and `node-version` in the workflows before then.
- PostgreSQL 17 reaches end of life in November 2029. Before then, upgrade the server (Azure upgrades a flexible server's major version in place) and change `version` in `main.bicep` and the `postgres:17` images in the workflows and [`scripts/pg.sh`](../scripts/pg.sh) to match. Run "Back up database" first.
- Remove admin accounts for people who no longer help with the site.
- Confirm the nightly backups are still succeeding in the Actions tab.
