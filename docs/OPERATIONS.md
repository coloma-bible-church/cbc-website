# Operating the website

How to deploy, roll back, watch, back up, restore and recover the Coloma Bible Church website. Commands assume the [Azure CLI](https://learn.microsoft.com/cli/azure/) and [GitHub CLI](https://cli.github.com/) are installed and signed in. In Git Bash, run `export MSYS_NO_PATHCONV=1` first.

## What's where

Everything runs in the `rg-cbc-website` resource group (Central US) of the "Microsoft Azure Sponsorship" subscription.

| Resource                                         | What it is                                                                                                                       |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `app-heedy36tgrl2q`                              | App Service web app running the site and the Payload admin                                                                       |
| `db-account-heedy36tgrl2q`                       | Cosmos DB for MongoDB (free tier): all pages, posts, users and form submissions, in the `cbc` database                           |
| `stheedy36tgrl2q`                                | Storage account for media uploads. The website holds its key.                                                                    |
| `stbakheedy36tgrl2q`                             | Backup storage account: database dumps, a copy of the media, and logs. The website has no key to it, and nothing in it can be deleted or overwritten for 120 days. |
| `logic-jobs-heedy36tgrl2q`                       | Calls `/api/payload-jobs/run` every 5 minutes, which runs scheduled publishing                                                   |
| `no-reply@colomabible.org` (Microsoft 365)        | Shared mailbox the site sends password-reset and form emails from, through the web app's managed identity                        |
| `ag-cbc-website` and the `alert-*` rules         | Alert emails to the `ALERT_EMAIL` GitHub variable                                                                                |

The deploy identity `id-cbc-website-github` (resource group `rg-cbc-website-identity`) lets GitHub Actions sign in to Azure. It's a Contributor on `rg-cbc-website` only.

Cosmos DB, both storage accounts are protected by delete locks (`az lock list -g rg-cbc-website`). Remove a lock only to delete that resource on purpose.

## Editors and admins

Every account on `/admin` is an editor or an admin:

- **Editors** manage pages, posts, media, categories, and the header and footer. They can change their own name and password.
- **Admins** can also add and remove accounts, change roles, manage forms and redirects, and read form submissions, which hold visitors' personal details.

To add someone, an admin opens **Users → Create New**, enters their email and a temporary password, and picks a role. The new person then uses **Forgot password** on the sign-in page to choose their own. To change a role, open the person's account and change **Roles**.

The site always keeps at least one admin: the last admin can't remove their own admin role or delete their account. Give admin only to people who need it.

## Deploying and rolling back

- **Deploy:** push to `main`. The "Deploy to Azure" workflow runs checks, applies `main.bicep`, builds and deploys. Pushes that only change Markdown files don't deploy. Pull requests only run the checks.
- **Redeploy without code changes** (for example after changing a GitHub secret or variable): `gh workflow run "Deploy to Azure"`
- **Roll back:** `git revert <bad commit>` and push. This keeps the current infrastructure and restores the old code.
- **Never** use "Re-run all jobs" on an older workflow run. It re-applies that commit's `main.bicep`, including its app settings.

## Alerts

Alerts are emailed to the address in the `ALERT_EMAIL` GitHub variable (`gh variable set ALERT_EMAIL --body <address>`, then redeploy).

| Alert                      | Meaning and first steps                                                                                       |
| -------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Site down                  | The 5-minute jobs call failed twice in 15 minutes. Open the site, then check the logs.                        |
| Server errors (HTTP 5xx)   | 5 or more errors in 15 minutes. Check the logs for the error.                                                 |
| Database near its limit    | Cosmos DB has been above 90% of its free 1000 RU/s for 30 minutes, so pages will be slow.                     |
| Resource health            | Azure reports a resource in this group as unavailable or degraded. Usually an Azure-side problem.            |
| Service health             | Azure outages, planned maintenance and retirements affecting this subscription's services in Central US.     |

## Logs

- **Live:** `az webapp log tail -g rg-cbc-website -n app-heedy36tgrl2q`
- **Recent, as a zip:** `az webapp log download -g rg-cbc-website -n app-heedy36tgrl2q --log-file logs.zip`
- **Archive (121 days):** in `stbakheedy36tgrl2q`, containers starting with `insights-logs-`. `insights-logs-appservicehttplogs` has every request, `insights-logs-appserviceconsolelogs` has the app's own output.

## Backups

| What                      | Where                                                       | Kept                                     |
| ------------------------- | ----------------------------------------------------------- | ---------------------------------------- |
| Database, daily dump      | `stbakheedy36tgrl2q` → `database/daily/`                    | 121 days (locked for the first 120)      |
| Database, monthly dump    | `stbakheedy36tgrl2q` → `database/monthly/` (1st of month)   | 3 years                                  |
| Database, Cosmos backups  | Inside Cosmos DB, every 4 hours                             | 7 days; restore needs a paid support plan |
| Media, deleted or replaced | `stheedy36tgrl2q` soft delete and versions                 | 120 days                                 |
| Media, nightly copy       | `stbakheedy36tgrl2q` → `media`                              | Indefinitely; replaced files' old versions 121 days |

The "Back up database" workflow runs nightly at 08:17 UTC and proves each dump restores. Run it by hand before risky changes: `gh workflow run "Back up database"`. GitHub emails whoever last edited the workflow if a scheduled run fails.

The dumps contain password hashes and form submissions, so they're kept only in the backup account. Never attach them to workflow runs or commit them: this repository may become public. Don't share download links to the backup account.

## Restoring

### A deleted or replaced media file

1. In the Azure portal, open `stheedy36tgrl2q` → Containers → `media`, and turn on "Show deleted blobs".
2. For a deleted file, choose **Undelete**. For a replaced file, open the file's **Versions** tab and choose **Make current version**.
3. If it's older than 120 days, copy it back from `stbakheedy36tgrl2q` → `media`.

### The database

Cosmos DB can only build unique indexes on empty collections, so never drop collections. Empty them and restore the data into them.

1. Download a dump, for example the last one before the problem started:
   ```bash
   az storage blob list --account-name stbakheedy36tgrl2q --auth-mode key -c database --prefix daily/ --query "[].name" -o tsv
   az storage blob download --account-name stbakheedy36tgrl2q --auth-mode key -c database -n daily/<name> -f cbc.archive.gz
   ```
2. Inspect it locally first: `docker run -d -p 27017:27017 mongo:7.0`, then `mongorestore --uri mongodb://localhost:27017 --archive=cbc.archive.gz --gzip --noIndexRestore`.
3. Restore into production during a quiet time. Disable the Logic App, then empty every collection with `mongosh` (`db.getCollectionNames().forEach(c => db[c].deleteMany({}))` against the `cbc` database), then run `mongorestore --uri "<primary connection string>" --nsInclude "cbc.*" --archive=cbc.archive.gz --gzip --noIndexRestore`. Get the connection string with `az cosmosdb keys list -g rg-cbc-website -n db-account-heedy36tgrl2q --type connection-strings`.
4. Re-enable the Logic App by redeploying: `gh workflow run "Deploy to Azure"`.

Practice this every quarter against a local MongoDB so it's familiar before it's needed.

## If the site is hacked

1. **Don't delete anything.** Request logs are already archived in the locked backup account.
2. **Rotate every key and secret** (below). This signs everyone out and cuts off anything the attacker took.
3. **Fix the cause**, usually a dependency update (see Dependabot alerts in the repository's Security tab), and deploy.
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
# New database and media storage keys
for k in primary secondary primaryReadonly secondaryReadonly; do
  az cosmosdb keys regenerate -g rg-cbc-website -n db-account-heedy36tgrl2q --key-kind $k
done
az storage account keys renew -g rg-cbc-website -n stheedy36tgrl2q --key primary
az storage account keys renew -g rg-cbc-website -n stheedy36tgrl2q --key secondary
# Rebuild the app settings with the new values
gh workflow run "Deploy to Azure"
```

## Upgrading Payload

Dependabot opens a grouped pull request for Payload packages each month. CI never connects to Cosmos DB, so a green check isn't enough:

1. Run "Back up database" by hand.
2. Merge during a quiet time and watch the logs during startup for index errors.
3. Adding a **unique** field to a collection that already has documents fails on Cosmos DB (unique indexes need empty collections). Plan those changes ahead.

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

## Yearly checklist

- Check the sponsorship's remaining balance and end date in the Azure portal.
- Node.js 24 reaches end of life in April 2028. Update `linuxFxVersion` in `main.bicep` and `node-version` in the workflows before then.
- Remove admin accounts for people who no longer help with the site.
- Confirm the nightly backups are still succeeding in the Actions tab.
