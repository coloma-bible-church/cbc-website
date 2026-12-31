# Running the website

The routine jobs. **If something is wrong, see [EMERGENCY.md](EMERGENCY.md)**, which also says how to get access and set up your computer. How the site works is in comments beside the code; help for editors is in the admin itself.

- [Deploying](#deploying), and [trying a change on staging](#staging)
- [Accounts](#accounts)
- [Monthly updates](#monthly-updates) and the [yearly checklist](#yearly-checklist)
- [Launch day](#launch-day)
- [Cleaning up recordings](#cleaning-up-recordings) and [bringing sermons from the old site](#bringing-sermons-from-the-old-site)
- [Google](#google), [GroupMe announcements](#groupme-announcements) and [email](#email)
- [Backups](#backups)
- [What's where](#whats-where)

Developers changing a collection or a field: see [Changing the database's tables](../src/migrations/README.md).

## Deploying

Merging a pull request into `main` deploys it. It takes about 25 minutes, and the site keeps running meanwhile. The "Deploy to Azure" workflow tests the change, starts the new version against the real database before visitors get it, and puts the old one back if the new one doesn't answer. GitHub emails whoever merged it if it fails. A change to nothing but Markdown files, like this one, isn't deployed.

- After changing a secret or variable on GitHub, deploy by hand: `gh workflow run "Deploy to Azure"`.
- If you cancel a run, look at the site afterward. If it's broken, deploy again.
- Never choose **Re-run all jobs** on an old run: it puts back that day's Azure settings too.

## Staging

<https://staging.colomabible.org> is a test copy of the site, with its own database and files. Nothing done there reaches the real site. Try any change to the database's tables there first.

```bash
gh workflow run "Deploy to staging" -f ref=<branch>
gh workflow run "Deploy to staging" -f ref=<branch> -f refresh_data=true   # with last night's real content first
```

It takes about 15 minutes. If a run fails, start a new one the same way, not with **Re-run failed jobs**.

- **Deploy only code you've read.** It runs with staging's database, which has everyone's name, email address and roles, and it can send email as `no-reply@colomabible.org`.
- **To sign in,** use your own email address and choose **Forgot password?**, after each refresh. A refresh copies no passwords, messages or activity. There are also two test accounts, whose passwords are in `~/.cbc-website/staging-accounts.txt` on the computer that set staging up. For new ones: `scripts/setup-staging.sh --new-passwords`, then deploy to staging.
- **Switched off there:** GroupMe, the bulletin Doc, search engines, and all email but password resets.
- After merging a change that removes tables, run "Back up database" before the next refresh.
- **A change to `main.bicep` reaches staging only once it's in `main`.** The rest of a branch can be tried first.

It costs about $30 a month, running or stopped. [`scripts/setup-staging.sh`](../scripts/setup-staging.sh) sets it up, and says at the top how to take it down.

## Accounts

An admin opens **Users → Create New** in the admin, enters the person's name, email and any password, and ticks their roles; the form says what each allows. The person then chooses **Forgot password?** on the sign-in page to set their own.

When someone leaves, delete their account, and take away their access to GitHub, Azure and the Google and Microsoft accounts, if they had any. The site always keeps one admin. Give that role to few people, but to two at least.

## Monthly updates

Dependabot opens pull requests with updates each month, and with security fixes at once. Merge those whose checks pass, one at a time.

For Payload's, the checks aren't enough, since they never see the real database:

1. Try it on staging, with `-f refresh_data=true`.
2. Run `gh workflow run "Back up database"`.
3. Merge it at a quiet time, and look at the site once it's deployed.

If **Tests on PostgreSQL** fails, it needs [a migration](../src/migrations/README.md).

## Launch day

The site moves from `preview.colomabible.org` to `www.colomabible.org`, and `colomabible.org` redirects there. (Not the other way around: today's site sends the root to `www`, and browsers remember that.) DNS is in Cloudflare. **Don't touch the `MX` and other `TXT` records:** email needs them. If anyone still uses `ftp.colomabible.org`, first give it an `A` record with the root's present address.

1. **The day before,** [bring over the old site's newest sermons](#bringing-sermons-from-the-old-site). Then add a `TXT` record `asuid.www`, with what the first command prints, and run the second. Visitors notice nothing.
   ```bash
   az webapp show -g rg-cbc-website -n app-heedy36tgrl2q --query customDomainVerificationId -o tsv
   az webapp config hostname add -g rg-cbc-website --webapp-name app-heedy36tgrl2q --hostname www.colomabible.org
   ```
2. **Switch.** Change the `www` record to a `CNAME` to `app-heedy36tgrl2q.azurewebsites.net`, **DNS only** (gray cloud), and leave it so for good, or Azure can't renew the certificate. The old site is now gone from `www`.
3. **At once,** get its certificate. Browsers show a warning until this says the address works, within about 10 minutes.
   ```bash
   scripts/add-domain.sh rg-cbc-website app-heedy36tgrl2q www.colomabible.org
   ```
4. **Redirect the root.** Change the `A` record of `colomabible.org` to `192.0.2.1`, **Proxied** (orange cloud). Under **Rules**, add a Redirect Rule from `colomabible.org` to `https://www.colomabible.org`: 301, keeping the path and query.
5. **Tell the site,** which also lets search engines in:
   ```bash
   gh variable set SITE_URL --body https://www.colomabible.org
   gh workflow run "Deploy to Azure"
   ```
6. **Check,** once it's deployed: `curl -sI https://www.colomabible.org` shows no `X-Robots-Tag`, and `https://www.colomabible.org/robots.txt` lists the sitemaps. Sign in, play a sermon, and send a message from the Contact page.
7. **Remove `preview`:** its two DNS records, and `az webapp config hostname delete -g rg-cbc-website --webapp-name app-heedy36tgrl2q --hostname preview.colomabible.org`.

**Later, the podcast.** Submit `https://colomabible.org/podcast.xml` to Apple Podcasts and Spotify, never another address. First it needs square artwork, 1400 to 3000 pixels wide, set in [`src/sermons/podcastConfig.ts`](../src/sermons/podcastConfig.ts).

## Cleaning up recordings

The site makes a clearer, louder copy of each new recording by itself, in the editor's own browser when it can and on the server otherwise. If some kind of device proves a problem, leave it to the server: have `isAble` in [`src/sermons/sound/browser/work.ts`](../src/sermons/sound/browser/work.ts) return false for it.

For the recordings from before it did this, after restoring an old backup, or after a change to how it's done, run this on a computer with FFmpeg, Node.js and pnpm, from the repository's root, after `git pull` and `pnpm install`:

```bash
scripts/run-on-site.sh staging scripts/clean-up-recordings.ts --limit 40
scripts/run-on-site.sh live scripts/clean-up-recordings.ts --limit 1   # listen to it on the site, then
scripts/run-on-site.sh live scripts/clean-up-recordings.ts
```

All of them take 3 to 5 hours. It's safe to stop with **Ctrl+C** and run again: it does only what's left. Originals are always kept.

## Bringing sermons from the old site

1. Sign in to the old site's admin, open the browser's console (**F12**), paste in all of [`scripts/export-old-site.js`](../scripts/export-old-site.js), and press **Enter**. After a few minutes it downloads `cms-old-site.json`: move that into the repository's folder.
2. See what it would add, and read the warnings. Then run it again without `--dry-run`.
   ```bash
   scripts/run-on-site.sh live scripts/import-sermons.ts --old-site cms-old-site.json --dry-run
   ```

It only adds what's missing. The script says at the top how to settle a warning, or keep out a sermon you deleted.

## Google

The site reads two things from the account `webmaster@colomabible.org`: the bulletin Doc, which it saves as a PDF each Sunday at 10:30 AM, and the events calendar, which also gives every page its service times. It signs in as `site-reader@coloma-bible-church-website.iam.gserviceaccount.com`, without a password. Above the list of **Bulletins** in the admin, it says whether this works, and what to do if not. [`scripts/setup-google.sh`](../scripts/setup-google.sh) set it up.

**To use another Doc or calendar:**

1. Share the Doc with that address as a **Viewer**, **Notify people** unticked. Never share its folder, which has private papers in it. Share a calendar with **See all event details**.
2. Set its id, and deploy. The Doc's id is the part of its address between `/d/` and `/edit`, and must stay a secret; a calendar's is under **Settings and sharing → Integrate calendar**.
   ```bash
   gh secret set GOOGLE_BULLETIN_DOC          # paste the Doc's id when asked
   gh variable set GOOGLE_CALENDAR_ID --body "<id>"
   gh workflow run "Deploy to Azure"
   ```
3. Remove that address from the old one's sharing.

The site hides events marked **Private** in the calendar, and shows all others.

## GroupMe announcements

Announcements in the admin go to the church's GroupMe group through a bot. **Its id is a secret:** anyone who has it can post to the group. To set the bot up, or replace it because the id leaked or its owner is leaving:

1. Someone in the group signs in at [dev.groupme.com/bots](https://dev.groupme.com/bots) and chooses **Create Bot**. Pick the church's group, and a name such as "Coloma Bible Church". **Leave Callback URL empty, always:** with one, GroupMe sends out every message in the group, prayer requests included.
2. Copy its **Bot ID**, save it, and deploy:
   ```bash
   gh secret set GROUPME_BOT_ID               # paste the id when asked
   gh workflow run "Deploy to Azure"
   ```
3. Delete the old bot, on the same page. Only the account that made it can.
4. Post a short test from **GroupMe posts** in the admin.

To stop posting, run `gh secret delete GROUPME_BOT_ID` and deploy.

## Email

The site sends password resets and the Contact page's messages from `no-reply@colomabible.org`, a Microsoft 365 mailbox that nobody reads. There's no password: the site's own identity may send from that mailbox and do nothing else. [`scripts/setup-email.ps1`](../scripts/setup-email.ps1) sets that up. Contact page messages go to the address in **Site settings**. If emails stop, see [EMERGENCY.md](EMERGENCY.md#someone-cant-sign-in-or-emails-dont-arrive).

## Backups

Every night, "Back up database" copies the database, photos, PDFs and recordings to a separate account, `stbakheedy36tgrl2q`. On the 3rd of each month, "Restore drill" builds a copy of the site from them, checks it, and deletes it. GitHub emails whoever last changed a workflow if it fails, so after someone leaves, change something in both.

- **Kept:** nightly database copies for 121 days, the 1st of each month's for 3 years, and files for good. Those ending in `.archive.gz` are from an earlier database (MongoDB), and "Restore the database" can't use them.
- **Nobody can delete or change a backup for 120 days,** owners included. This is locked, and can't be undone.
- **Never copy one into the repository, a workflow run or an email:** they hold people's messages and password hashes, and the repository is public.
- If the drill's "Delete the copy" step fails, delete what's left in `rg-cbc-website-drill`, which costs money.

## Yearly checklist

- Look at the balance and end date of the Azure sponsorship, in the Azure portal. When it runs out, the site stops.
- Remove accounts of people who no longer help, everywhere.
- See under **Actions** that "Back up database" and "Restore drill" still run. GitHub switches them off after 60 days without a change to the repository.
- Read this guide against what's real, and fix it.
- FFmpeg: move to the newest, as [`scripts/copy-ffmpeg.sh`](../scripts/copy-ffmpeg.sh) says for the server's, and [`src/sermons/sound/browser/core.ts`](../src/sermons/sound/browser/core.ts) for the browser's.
- Node.js 24 ends in April 2028: change `linuxFxVersion` in `main.bicep` and `node-version` in the workflows before then.
- PostgreSQL 17 ends in November 2029: before then, back up, upgrade the server in Azure, and change `version` in `main.bicep` and the `postgres:17` images in the workflows and `scripts/pg.sh`.

## What's where

Everything is in the Azure subscription "Microsoft Azure Sponsorship", in the resource group `rg-cbc-website` (Central US). [`main.bicep`](../main.bicep) describes all of it.

| Name | What it is |
| --- | --- |
| `app-heedy36tgrl2q` | The website and its admin |
| `pg-heedy36tgrl2q` | The database (PostgreSQL): all words, accounts and messages. About $18 a month |
| `stheedy36tgrl2q` | Photos and PDFs. **Public:** anyone can find and open them, so nothing private goes in |
| `staudheedy36tgrl2q` | Sermon recordings, public to anyone who has the address |
| `stbakheedy36tgrl2q` | The [backups](#backups), and 121 days of logs. The website can't reach it |
| `strelheedy36tgrl2q` | The last version that worked, for a failed deploy to go back to |
| `logic-jobs-heedy36tgrl2q` | The timer that runs the [scheduled jobs](EMERGENCY.md#stop-the-scheduled-jobs) |
| `rg-cbc-website-staging` | The [staging](#staging) site's own resource group |
| `rg-cbc-website-identity`, `rg-cbc-website-drill` | What GitHub signs in to Azure as; the restore drill's, empty between drills |

The database server and the storage accounts of files, recordings and backups have delete locks. Remove a lock only to delete that thing on purpose.

**To look in the database** from your computer, open it first and close it after. [`scripts/pg-firewall.sh`](../scripts/pg-firewall.sh) explains.

```bash
scripts/pg-firewall.sh open rg-cbc-website admin
scripts/pg-firewall.sh close rg-cbc-website admin
```

Outside Azure: DNS in Cloudflare, `no-reply@colomabible.org` in Microsoft 365, the Google Cloud project `coloma-bible-church-website` (owned by `webmaster@colomabible.org`, free), and the GroupMe bot.
