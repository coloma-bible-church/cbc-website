# Something is wrong with the website

Find what's wrong in this list, and do the steps. You don't need to know the project.

- [The site is down, or shows errors](#the-site-is-down)
- [A new version broke something](#a-new-version-broke-something)
- [The site keeps doing something wrong by itself](#stop-the-scheduled-jobs)
- [A page, photo or recording was changed or deleted by mistake](#something-was-changed-or-deleted-by-mistake)
- [Something private is on the site, and must go now](#something-private-must-go-now)
- [The database needs restoring](#restore-the-database)
- [This Sunday's bulletin is missing](#the-bulletin-is-missing)
- [Someone can't sign in, or emails don't arrive](#someone-cant-sign-in-or-emails-dont-arrive)
- [The site is hacked](#the-site-is-hacked)
- [An alert email came](#what-an-alert-email-means)
- Everything is gone: [Rebuilding the site from nothing](REBUILD.md)

## Before you start

You need a GitHub account that can change this repository, and an Azure account with access to the `rg-cbc-website` resource group. No access? Write to webmaster@colomabible.org.

Much of this works in a web browser. Wherever a step says

```bash
gh workflow run "Some name" -f some_field=something
```

you can instead open the repository on GitHub, choose **Actions**, then **Some name** on the left, then **Run workflow**, and fill in the field. Either way, open the run there to see how it goes: its page ends with a summary.

To type commands, install [Git](https://git-scm.com/downloads), the [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli) and the [GitHub CLI](https://cli.github.com/). On Windows, type them in **Git Bash**, which comes with Git. Once:

```bash
az login
gh auth login
gh repo clone coloma-bible-church/cbc-website && cd cbc-website
```

## The site is down

1. Open <https://preview.colomabible.org/api/health> (after launch, <https://www.colomabible.org/api/health>). `{"status":"ok"}` means the site and its database work: try the page again, on your phone too.
2. Look at the newest "Deploy to Azure" and "Restore the database" runs in GitHub's **Actions** tab. If one is running, wait for it. If a restore failed, [run it again](#restore-the-database). If the trouble began with a deploy, [undo it](#a-new-version-broke-something).
3. Look at <https://azure.status.microsoft>. If Azure has a problem in Central US, wait.
4. Start the site, in case it was stopped, and restart it. It should answer within a few minutes.
   ```bash
   az webapp start -g rg-cbc-website -n app-heedy36tgrl2q
   az webapp restart -g rg-cbc-website -n app-heedy36tgrl2q
   ```
5. Check the database server. The first command should say `Ready`. If it says `Stopped`, start it with the second.
   ```bash
   az postgres flexible-server show -g rg-cbc-website -n pg-heedy36tgrl2q --query state -o tsv
   az postgres flexible-server start -g rg-cbc-website -n pg-heedy36tgrl2q
   ```
6. Read the site's log while you open a page. Errors appear as they happen; **Ctrl+C** stops it.
   ```bash
   az webapp log tail -g rg-cbc-website -n app-heedy36tgrl2q
   ```
7. If the log says the database refuses the password or the connection, deploy again: it gives the server and the site the same password. It takes about 25 minutes.
   ```bash
   gh workflow run "Deploy to Azure"
   ```
8. If every command says the subscription is disabled, its credit has run out: an owner must fix that in the Azure portal, under **Subscriptions**.

## A new version broke something

A new version that doesn't start is never put on the site, and one that fails its check afterward is taken off again by itself. This is for one that runs, but does something wrong.

1. On GitHub, open the pull request that brought it (**Pull requests → Closed**), and choose **Revert**. That makes a new pull request that undoes it.
2. Merge that one. The site deploys by itself, in about 25 minutes: watch it under **Actions**.

- Do this also after a deploy that failed, or the next deploy brings the bad version back.
- If the run says the last good build fails too, the new version isn't the cause: see [The site is down](#the-site-is-down).
- **Never** choose **Re-run all jobs** on an old run: it puts back that day's Azure settings too.

## Stop the scheduled jobs

One timer runs everything the site does by itself: scheduled publishing, saving the Sunday bulletin, reading the calendar and tidying up. To switch it off:

```bash
az resource update -g rg-cbc-website -n logic-jobs-heedy36tgrl2q --resource-type Microsoft.Logic/workflows --set properties.state=Disabled --query properties.state -o tsv
```

It answers `Disabled`, and stays off, also after a deploy. Or, in the Azure portal, open `logic-jobs-heedy36tgrl2q` and choose **Disable**.

**Switch it back on** once the cause is fixed: the same command with `Enabled`. Nothing reminds you. Do it before Sunday 10:30 AM, when it saves the bulletin; a Sunday it misses, [you add by hand](#the-bulletin-is-missing). Only cleaning up a recording someone has just uploaded goes on without it.

## Something was changed or deleted by mistake

**The words on a page, or a sermon.** Open it in the admin and choose **Versions**, then one marked **Previously Published**, then **Restore this version**. It's on the site at once.

**A photo, PDF or recording whose file was replaced or deleted.**

1. In the Azure portal, open the storage account: `stheedy36tgrl2q` → **Containers** → `media`, or for a recording `staudheedy36tgrl2q` → `sermons`. Turn on **Show deleted blobs**.
2. Deleted: choose **Undelete** (or open its **Versions**, and choose **Make current version** on the newest), download it, and upload it again in the admin. Replaced: open its **Versions** and choose **Make current version** on the right one.
3. Older than 120 days: copy it back from the same container in `stbakheedy36tgrl2q`.
4. A replaced photo: open it in **Media**, change its **Alt text** and **Save**, or people who saw the wrong one keep seeing it.

**A page, sermon or anything else that was deleted from the admin.** It's only in the backups. Put one from before the deletion on the [staging site](OPERATIONS.md#staging), and copy the item back by hand:

1. List the backups. With nothing filled in, this changes nothing: the run's page shows their names.
   ```bash
   gh workflow run "Restore the database"
   ```
2. Put the right one on staging, by its name. It takes about 15 minutes.
   ```bash
   gh workflow run "Deploy to staging" -f ref=main -f refresh_data=true -f backup=daily/2026-12-20T0817Z.dump
   ```
3. Sign in at <https://staging.colomabible.org/admin> (choose **Forgot password?** first), open the item, and type it in again on the live site.

If step 2 fails saying it doesn't know some tables, that backup is older than a change to the database. Ask a developer to open it in PostgreSQL 17 on their own computer, and to delete it afterward.

## Something private must go now

Deleting a photo, PDF or recording in the admin isn't enough: someone who downloaded it can still fetch the old file, for 120 days. Nor does trimming a recording hide anything: the original stays at its address.

1. For a recording, first note its cleaned-up copy: signed in to the admin, open `/api/sermon-audio/<number>?depth=0`, with the number from the recording's address in the admin, and write down the `file` under `cleaned`.
2. Take it off the page or sermon, publish that, and delete it under **Media** or **Sermon audio**.
3. In the Azure portal, open its container (step 1 [above](#something-was-changed-or-deleted-by-mistake)) and turn on **Show deleted blobs**. Open the file, and on **Versions** delete every version. Do the same for a recording's copy, in the folder `cleaned`, and for a photo's smaller sizes (the same name with a size added) and a bulletin's preview picture, which are files of their own.
4. If [staging](OPERATIONS.md#staging) was refreshed while the file was on the site, do step 3 in its storage accounts too (`rg-cbc-website-staging`).

Nobody outside can get it now. Private copies stay for a while: in the same container for 120 days, and in `stbakheedy36tgrl2q`, where nothing can be deleted until it's 120 days old. Delete it there then.

For words on a page, publish the page without them. Old versions are only for people signed in.

## Restore the database

This puts back a nightly backup. **Everything anyone changed since then is lost**, and the site is down for up to 10 minutes. For one lost page or sermon, use the steps [above](#something-was-changed-or-deleted-by-mistake) instead.

1. Keep what's there now, if the database still works. Wait until the run succeeds.
   ```bash
   gh workflow run "Back up database"
   ```
2. List the backups. With nothing filled in, this changes nothing: the run's page shows their names, which say when they were made (UTC).
   ```bash
   gh workflow run "Restore the database"
   ```
3. Restore the last one from before the trouble, by its name. The run stops the site and the jobs timer, replaces the database, and starts them again.
   ```bash
   gh workflow run "Restore the database" -f backup=daily/2026-12-20T0817Z.dump
   ```
4. The run's page should say that the website is running and its jobs timer is on. If it says the timer is off, as it will after a try that stopped partway, [switch it on](#stop-the-scheduled-jobs). Open the site and sign in: accounts and passwords are those of that day.
5. [Clean up the recordings](OPERATIONS.md#cleaning-up-recordings) again: the restored database may name cleaned-up copies that have since been replaced.

If the run fails, its page says whether anything was changed. If the site is still stopped, run step 3 again, with the same backup or another.

If a day's work would be lost, Azure can also go back to any minute of the last 35 days: [`scripts/restore-database.sh`](../scripts/restore-database.sh) says how at the top.

## The bulletin is missing

1. In Google Docs, open the bulletin and choose **File → Download → PDF Document**. For an older week, pick that Sunday under **File → Version history** first.
2. In the admin, open **Bulletins → Create New**, pick the Sunday, choose the PDF and **Save**. For a wrong one, open that Sunday and choose the new file.
3. Above the list of bulletins, the admin says whether the site can reach Google, and what to do if it can't.

## Someone can't sign in, or emails don't arrive

- They forgot their password: **Forgot password?** on the sign-in page. It sends at most one email every 15 minutes.
- Five wrong passwords lock an account for 15 minutes. Wait, or an admin opens it under **Users** and unlocks it.
- "Your account has no access yet": an admin gives it a role under **Users**.
- **No email comes.** Look for "Error sending email" in [the log](#the-site-is-down). `ErrorAccessDenied` means the site lost its permission to send: the church's Microsoft 365 admin runs `pwsh -File scripts/setup-email.ps1 -Admin <their address>` ([what it needs](../scripts/setup-email.ps1) is at the top), and it can take two hours to work. To follow one email, use **Mail flow → Message trace** in the Exchange admin center.
- Messages from the Contact page are never lost: they're under **Messages** in the admin. Answer those whose **Emailed to the church** isn't ticked.

## The site is hacked

1. **Delete nothing.** The logs show what happened, and they're kept in `stbakheedy36tgrl2q`.
2. If they may have got into Azure, first delete the version a failed deploy would go back to, which could be theirs. The next good deploy keeps a new one.
   ```bash
   az storage blob delete --account-name strelheedy36tgrl2q --auth-mode key -c releases -n last-good.zip
   ```
3. Change every password and key. This also needs [Node.js](https://nodejs.org). Everyone is signed out, and the site shows errors for up to 25 minutes, until it has deployed again.
   ```bash
   scripts/rotate-secrets.sh
   ```
   It leaves out the GroupMe bot: [replace that too](OPERATIONS.md#groupme-announcements).
4. Remove anyone unexpected under **Users** in the admin, from the repository on GitHub, and from the subscription in Azure (**Access control**).
5. Fix the way in: often an update waiting under **Security → Dependabot alerts** on GitHub.
6. If content was changed, [restore the database](#restore-the-database) from before it began, and the [files](#something-was-changed-or-deleted-by-mistake).

## What an alert email means

They go to the address in the `ALERT_EMAIL` variable on GitHub.

| Alert | What to do |
| --- | --- |
| Site down | See [The site is down](#the-site-is-down). |
| Server errors (5xx) | Read the log, as in step 6 there. |
| PostgreSQL CPU credits | The database is slow after a busy hour. It passes. If it keeps coming, choose a bigger server in `main.bicep`; it costs several times as much. |
| PostgreSQL storage | The disk is over 80% full. At 90% Azure doubles it by itself. Then raise `storageSizeGB` in `main.bicep` to the same size, or every deploy fails. |
| PostgreSQL failed connections | If the site is down, deploy again (step 7 there). If it works, someone may be guessing the password, which is long and random. |
| Resource or service health | Azure has a problem, or plans maintenance. Usually you wait. |
| Backup late | No backup for two days. Look at "Back up database" under **Actions**, and run it. If it does run, deploy: the check's own access lasts a year from the last deploy. GitHub switches it off after 60 days without a change to the repository: choose **Enable workflow** there. |

**Older logs** are kept for 121 days in `stbakheedy36tgrl2q`, in the containers that start with `insights-logs-`: `appservicehttplogs` has every request, `appserviceconsolelogs` what the site itself wrote.
