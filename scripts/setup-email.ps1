# Lets the website send email as no-reply@colomabible.org through Microsoft Graph, and as nothing else.
# Re-run it whenever the web app is recreated (that gives it a new managed identity), or to finish DKIM
# once its two CNAMEs are in Cloudflare. Safe to re-run.
#
# With -Staging, lets the staging site's web app send as the same mailbox, and as nothing else, for its
# password-reset emails, the only email its code sends (docs/OPERATIONS.md, "Staging"). That changes only
# what the staging site's identity may do: run it without -Staging first, which makes the mailbox and the
# scope that limits both identities to it. Re-run it if the staging site is ever taken down and set up again.
#
# Needs PowerShell 7.6+, the ExchangeOnlineManagement module, the Azure CLI signed in to the church's
# tenant, and an Exchange or Global Administrator:
#
#   Install-Module ExchangeOnlineManagement -Scope CurrentUser
#   pwsh -File scripts/setup-email.ps1 -Admin you@colomabible.org
#   pwsh -File scripts/setup-email.ps1 -Admin you@colomabible.org -Staging

param(
  [Parameter(Mandatory)] [string] $Admin,
  [string] $Mailbox = 'no-reply@colomabible.org',
  [string] $ResourceGroup = 'rg-cbc-website',
  # The staging site's web app, in rg-cbc-website-staging unless -ResourceGroup says otherwise
  [switch] $Staging,
  # Sign in through the web browser instead of the Windows sign-in window
  [switch] $DisableWAM
)
$ErrorActionPreference = 'Stop'
if ($Staging -and -not $PSBoundParameters.ContainsKey('ResourceGroup')) { $ResourceGroup = 'rg-cbc-website-staging' }
$Domain = $Mailbox.Split('@')[1]
$Role = 'Application Mail.Send'
$Scope = 'Website mailbox'
$filter = "EmailAddresses -eq '$Mailbox'"

function Step([string] $Text) { Write-Host "`n== $Text" -ForegroundColor Cyan }
function Invoke-Az { $out = az @args; if ($LASTEXITCODE) { throw "az $args failed" }; $out }

Step 'Web app managed identity'
$webApp = Invoke-Az webapp list -g $ResourceGroup --query '[0].name' -o tsv
if (-not $webApp) { throw "$ResourceGroup has no web app." }
# Each site's web app is named for it (main.bicep), so neither can be given the other's permission by mistake
if ($Staging.IsPresent -ne $webApp.StartsWith('app-staging-')) {
  throw "$webApp in $ResourceGroup isn't the $(if ($Staging) { 'staging' } else { 'live' }) site's web app."
}
$objectId = Invoke-Az webapp identity show -g $ResourceGroup -n $webApp --query principalId -o tsv
if (-not $objectId) {
  throw "$webApp has no managed identity. Deploy main.bicep first$(if ($Staging) { ' (a deploy to staging from main)' })."
}
$appId = Invoke-Az ad sp show --id $objectId --query appId -o tsv
Write-Host "$webApp : app ID $appId, object ID $objectId"
# Exchange and Entra permissions add up, so a tenant-wide Graph Mail.Send grant would defeat the scope below
$appRoles = @(Invoke-Az rest --method GET --url "https://graph.microsoft.com/v1.0/servicePrincipals/$objectId/appRoleAssignments" --query 'value[].appRoleId' -o tsv)
if ($appRoles.Count) { throw "The identity holds $($appRoles.Count) Entra app role(s). Remove them; permissions come from Exchange only." }

Connect-ExchangeOnline -UserPrincipalName $Admin -ShowBanner:$false -DisableWAM:$DisableWAM

if ($Staging) {
  # The live site's setup made the mailbox, its rules and DKIM; the staging site only sends as it
  Step "Shared mailbox $Mailbox"
  $mbx = Get-Mailbox -Identity $Mailbox -ErrorAction SilentlyContinue
  if (-not $mbx) { throw "$Mailbox doesn't exist yet. Run this script without -Staging first." }
  Write-Host 'Exists'
} else {
  Step "Shared mailbox $Mailbox"
  # A shared mailbox needs no license. Hidden from the address book so staff don't pick it by mistake.
  $existing = @(Get-Recipient -Filter $filter -IncludeSoftDeletedRecipients)
  if ($existing.Count -eq 0) {
    New-Mailbox -Shared -Name 'No Reply' -DisplayName 'Coloma Bible Church' -Alias $Mailbox.Split('@')[0] `
      -PrimarySmtpAddress $Mailbox | Out-Null
    Write-Host 'Created'
  } elseif ($existing.Count -gt 1 -or $existing[0].RecipientTypeDetails -ne 'SharedMailbox') {
    throw "$Mailbox is already used by: $($existing | ForEach-Object { "$($_.Identity) ($($_.RecipientTypeDetails))" })"
  }
  $mbx = $null
  for ($i = 0; -not $mbx; $i++) {
    if ($i -eq 24) { throw "$Mailbox isn't visible yet. Re-run in a few minutes." }
    $mbx = Get-Mailbox -Identity $Mailbox -ErrorAction SilentlyContinue
    if (-not $mbx) { Start-Sleep -Seconds 5 }
  }
  if (-not $mbx.HiddenFromAddressListsEnabled) { Set-Mailbox -Identity $Mailbox -HiddenFromAddressListsEnabled $true }
  # Nobody signs in to a shared mailbox; Microsoft recommends blocking its account
  Invoke-Az ad user update --id $mbx.ExternalDirectoryObjectId --account-enabled false | Out-Null
  Write-Host 'Hidden from address lists, sign-in blocked'
  # Nobody reads this mailbox, so delete whatever arrives; the site's emails send replies elsewhere.
  # An inbox rule rather than a mail flow rule, which would delete the message for every recipient.
  $rule = 'Discard incoming mail'
  if (-not (Get-InboxRule -Mailbox $Mailbox | Where-Object Name -eq $rule)) {
    New-InboxRule -Mailbox $Mailbox -Name $rule -PermanentDelete $true -StopProcessingRules $true -Confirm:$false | Out-Null
  }
  Write-Host 'Incoming mail is deleted on arrival'

  Step "DKIM for $Domain"
  $dkim = Get-DkimSigningConfig | Where-Object Domain -eq $Domain
  if (-not $dkim) {
    New-DkimSigningConfig -DomainName $Domain -Enabled $false -KeySize 2048 | Out-Null
    $dkim = Get-DkimSigningConfig | Where-Object Domain -eq $Domain
  }
  if (-not $dkim.Enabled) {
    # Only switch on once both CNAMEs resolve, or Exchange refuses
    $published = foreach ($n in 1, 2) {
      $answer = Resolve-DnsName "selector$n._domainkey.$Domain" -Type CNAME -Server 1.1.1.1 -DnsOnly -ErrorAction SilentlyContinue
      "$(($answer | Where-Object Type -eq 'CNAME').NameHost)".TrimEnd('.') -eq "$($dkim."Selector${n}CNAME")".TrimEnd('.')
    }
    if ($published -notcontains $false) {
      try {
        Set-DkimSigningConfig -Identity $Domain -Enabled $true
        $dkim = Get-DkimSigningConfig | Where-Object Domain -eq $Domain
      } catch {
        # Microsoft's own DNS check can lag behind public DNS by minutes to days
        Write-Warning "Microsoft doesn't see the DKIM CNAMEs yet. Re-run this script later to turn DKIM on."
      }
    } else {
      Write-Host 'Add these CNAMEs in Cloudflare (DNS only, TTL 1 hour), then re-run this script:'
    }
  }
  $dkim | Format-List Domain, Enabled, Status, Selector1CNAME, Selector2CNAME, Selector1KeySize | Out-Host
}

Step "Management scope '$Scope'"
if ($Staging -and -not (Get-ManagementScope | Where-Object Name -eq $Scope)) {
  throw "There's no management scope '$Scope' yet. Run this script without -Staging first."
}
if ((Get-OrganizationConfig).IsDehydrated) {
  # Small tenants start "dehydrated" and can't have custom scopes until this one-time step
  Enable-OrganizationCustomization
  Write-Host 'Enabled organization customization'
}
for ($i = 1; -not (Get-ManagementScope | Where-Object Name -eq $Scope); $i++) {
  try {
    New-ManagementScope -Name $Scope -RecipientRestrictionFilter $filter | Out-Null
    Write-Host 'Created'
  } catch {
    # After Enable-OrganizationCustomization, Exchange can keep refusing for anywhere from
    # 20 minutes to a day while it replicates. Microsoft support can help if it's longer.
    if ($i -eq 144) { throw }
    Write-Host "$(Get-Date -Format t) Exchange doesn't allow custom scopes yet; retrying in 10 minutes"
    Start-Sleep -Seconds 600
  }
}
if ((Get-ManagementScope -Identity $Scope).RecipientFilter -notmatch [regex]::Escape($Mailbox)) {
  Set-ManagementScope -Identity $Scope -RecipientRestrictionFilter $filter
  Write-Host "Now limited to $Mailbox"
}
$inScope = @(Get-Recipient -RecipientPreviewFilter $filter)
if ($inScope.Count -ne 1) { throw "The scope matches $($inScope.Count) recipients; expected only $Mailbox." }

Step 'Exchange service principal'
# Exchange's pointer to the Entra service principal (enterprise application IDs, not app registration IDs)
if (-not (Get-ServicePrincipal | Where-Object AppId -eq $appId)) {
  New-ServicePrincipal -AppId $appId -ObjectId $objectId -DisplayName "Website ($webApp)" | Out-Null
  Write-Host 'Created'
}

Step "'$Role' limited to '$Scope'"
$assignmentName = "Website Mail.Send ($webApp)"
$assignments = @(Get-ManagementRoleAssignment -Role $Role |
    Where-Object { $_.RoleAssigneeName -eq $objectId -or $_.Name -eq $assignmentName })
if (-not $assignments) {
  # Without -CustomResourceScope the identity could send as every mailbox
  New-ManagementRoleAssignment -Name $assignmentName -Role $Role -App $objectId `
    -CustomResourceScope $Scope | Out-Null
  Write-Host 'Created'
} elseif ($assignments | Where-Object CustomResourceScope -ne $Scope) {
  throw "The identity has a '$Role' assignment with another scope. Remove it with Remove-ManagementRoleAssignment."
}

Step 'Checking what the identity may send as'
# Bypasses Exchange's permission cache. Real sends can fail with 403 for 30 minutes to 2 hours.
$other = Get-Mailbox -Identity $Admin
for ($i = 1; ; $i++) {
  $results = @(Test-ServicePrincipalAuthorization -Identity $appId -Resource $mbx.DistinguishedName |
      Where-Object GrantedPermissions -match 'Mail\.Send')
  if ($results | Where-Object { "$($_.InScope)" -eq 'True' }) { break }
  if ($i -eq 12) { throw "Exchange doesn't show the identity in scope for $Mailbox yet. Re-run in a few minutes." }
  Start-Sleep -Seconds 10
}
$results | Format-Table RoleName, GrantedPermissions, AllowedResourceScope, ScopeType, InScope -AutoSize | Out-Host
$tooBroad = @(Test-ServicePrincipalAuthorization -Identity $appId -Resource $other.DistinguishedName |
    Where-Object { $_.GrantedPermissions -match 'Mail\.Send' -and "$($_.InScope)" -ne 'False' })
if ($tooBroad) { throw "The identity may also send as $Admin. Its roles are too broad: $($tooBroad.RoleName)" }
Write-Host "OK: it may send as $Mailbox and not as $Admin"

Disconnect-ExchangeOnline -Confirm:$false
