# Rebuilding the site from nothing

For when the Azure resource group or subscription is lost, or the site moves to another one. The repository rebuilds everything but the content, which comes back from the backups. Allow most of a day. If the site is only down or broken, see [EMERGENCY.md](EMERGENCY.md) instead. If all of Azure's Central US region is lost, the backups have a copy in another: `az storage account failover --name stbakheedy36tgrl2q` switches to it.

You need to be an Owner of the Azure subscription and an admin of this repository on GitHub, with Node.js, and the tools and the clone from [Before you start](EMERGENCY.md#before-you-start).

1. **Build the site, empty.** This makes everything in Azure, sets GitHub's secrets, and deploys. It's safe to run again if it stops. First make GitHub forget the old address, or the new site is checked there and the deploy fails (step 5 sets it again):
   ```bash
   gh variable delete SITE_URL
   scripts/setup-azure.sh --alert-email webmaster@colomabible.org
   ```
   If the deploy stops with `PublicAccessNotPermitted`, Azure needed a few minutes: wait, and run the script again. (It must finish, since its last steps add the delete locks.) In another resource group (`--resource-group <name>`) or subscription, everything has a new name. List them:
   ```bash
   az resource list -g rg-cbc-website --query "[].name" -o tsv
   ```
   Don't make an account on the new site: everyone's come back with the database.

2. **Restore the database.** Copy the newest backup from the old backup account (`stbakheedy36tgrl2q`) to the new one, if it isn't the same, then restore it.
   ```bash
   az storage blob list --account-name <old backup account> --auth-mode key -c database --prefix daily/ --num-results "*" --query "[].name" -o tsv
   az storage blob download --account-name <old backup account> --auth-mode key -c database -n daily/<name>.dump -f cbc.dump
   az storage blob upload --account-name <new backup account> --auth-mode key -c database -n daily/<name>.dump -f cbc.dump
   rm cbc.dump   # it holds people's messages and password hashes
   gh workflow run "Restore the database" -f backup=daily/<name>.dump
   ```

3. **Restore the files.** With [AzCopy](https://learn.microsoft.com/azure/storage/common/storage-use-azcopy-v10), copy three containers from the old backup account: `media` to the new `st…` account, and `sermons` and `voice-models` to the new `staud…` account. `<old sas>` and `<new sas>` are keys made in the Azure portal, on that container under **Shared access tokens**: Read and List on the old one; Read, Add, Create, Write and List on the new.
   ```bash
   azcopy copy "https://<old backup account>.blob.core.windows.net/media/*?<old sas>" "https://<new account>.blob.core.windows.net/media?<new sas>" --recursive
   ```

4. **Let it send email and read Google.** The new site has a new identity, so run both again. Each says at the top who must be signed in.
   ```bash
   pwsh -File scripts/setup-email.ps1 -Admin <a Microsoft 365 admin's address>
   scripts/setup-google.sh
   ```

5. **Give it its address,** as [`scripts/add-domain.sh`](../scripts/add-domain.sh) says at the top. Then set `SITE_URL` and deploy, as in step 5 of [Launch day](OPERATIONS.md#launch-day).

6. **Check it.** Sign in, look at some pages and photos, and play a sermon. Run "Back up database", then "Restore drill". Put the new names in [OPERATIONS.md](OPERATIONS.md#whats-where), [EMERGENCY.md](EMERGENCY.md) and here.

7. **Set up staging again,** if it's gone too: [`scripts/setup-staging.sh`](../scripts/setup-staging.sh).

If there's no backup to restore, the first account needs a switch: `az webapp config appsettings set -g rg-cbc-website -n <web app> --settings ALLOW_FIRST_USER=true`, then make it on `/admin`. The next deploy switches that off again.
