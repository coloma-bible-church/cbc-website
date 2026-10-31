param location string = resourceGroup().location
@minLength(5)
@maxLength(13)
param unique string = uniqueString(resourceGroup().id)
param linuxFxVersion string = 'NODE|24-lts'
param sku string = 'B1'
param alwaysOn bool = true

@secure()
param payloadSecret string
@secure()
param previewSecret string
@secure()
param cronSecret string
@secure()
@description('The church\'s GroupMe bot id, for posting announcements from the admin (see GroupMe announcements in docs/OPERATIONS.md). Anyone who has it can post as the bot. Empty until the bot is made, which leaves posting switched off; a drill copy never gets it.')
param groupmeBotId string = ''
@description('Public site URL without a trailing slash. Leave empty to use the azurewebsites.net hostname.')
param siteUrl string = ''
@description('Where alert emails go')
param alertEmail string
@description('Cosmos DB free tier. A subscription gets one free-tier account, so turn this off for a second copy of the site.')
param cosmosFreeTier bool = true
@description('A disposable copy for the monthly restore drill (.github/workflows/restore-drill.yml): no alerts, scheduled jobs, backup account or log archive, and reachable only from allowedIpAddresses')
param drill bool = false
@description('For a drill copy: the IPv4 addresses that may reach its web app and database')
param allowedIpAddresses array = []
@description('When this deploy runs; each deploy renews the backup check\'s link for a year from then')
param now string = utcNow('u')

var dbName = 'cbc'

// The cbc database shares its 1000 RU/s among its collections, but Cosmos DB lets a database share with at most
// 25. Each collection past those needs 400 RU/s of its own, the least Cosmos DB gives one, which the free tier
// doesn't cover: about $23 a month each. Payload makes a MongoDB collection for each of its collections, one more
// for each collection or global with versions (_<slug>_versions), and one for the globals: 29 in all, so four have
// their own (groupme-posts, activities for the activity log, and bulletins with its _bulletins_versions). This makes room for those in the account's
// throughput limit; scripts/dedicated-collections.sh makes the collections themselves, which must not be declared
// here: each deploy would set them back to what this file says, dropping the indexes Payload made. When a change
// adds collections, raise this by as many, on purpose, and list them in that script, or Cosmos DB refuses to
// create them and the site can't start (docs/OPERATIONS.md, "Adding a collection").
var dedicatedCollections = 4
var sharedThroughput = 1000
var dedicatedThroughput = 400

resource dbAccount 'Microsoft.DocumentDB/databaseAccounts@2026-03-15' = {
  name: 'db-account-${unique}'
  location: location
  kind: 'MongoDB'
  properties: union(
    {
      databaseAccountOfferType: 'Standard'
      // Free tier: 1000 RU/s + 25 GB free. Can only be set when the account is created; one per subscription.
      enableFreeTier: cosmosFreeTier
      // The shared 1000 RU/s plus room for the collections that have their own, and no more, so nothing can
      // raise the bill by itself
      capacity: {
        totalThroughputLimit: sharedThroughput + dedicatedCollections * dedicatedThroughput
      }
      locations: [
        {
          failoverPriority: 0
          locationName: location
        }
      ]
      // Restoring these needs a paid Azure support ticket; the nightly dump (.github/workflows/backup.yml) is the
      // self-service restore path. Don't switch to continuous backup: it can't add unique indexes to existing collections.
      backupPolicy: {
        type: 'Periodic'
        periodicModeProperties: {
          backupIntervalInMinutes: 240
          backupRetentionIntervalInHours: 168
          backupStorageRedundancy: 'Geo'
        }
      }
      capabilities: [
        {
          name: 'EnableMongo'
        }
        {
          name: 'DisableRateLimitingResponses'
        }
      ]
      apiProperties: {
        // Payload's MongoDB driver requires at least 4.2
        serverVersion: '7.0'
      }
      minimalTlsVersion: 'Tls12'
      publicNetworkAccess: 'Enabled'
    },
    drill
      ? {
          // A drill copy takes connections only from its own web app and the drill's runner
          ipRules: map(
            union(split(appService.properties.possibleOutboundIpAddresses, ','), allowedIpAddresses),
            ip => { ipAddressOrRange: ip }
          )
        }
      : {}
  )
  resource db 'mongodbDatabases' = {
    name: dbName
    properties: {
      resource: {
        id: dbName
      }
      // Shared by the 25 collections Payload makes itself; without it each collection would need its own 400 RU/s
      options: {
        throughput: sharedThroughput
      }
    }
  }
}

// Media uploads. The website holds this account's key.
resource storage 'Microsoft.Storage/storageAccounts@2025-06-01' = {
  name: 'st${unique}'
  location: location
  kind: 'StorageV2'
  sku: {
    name: 'Standard_LRS'
  }
  properties: {
    minimumTlsVersion: 'TLS1_2'
    allowBlobPublicAccess: false
    supportsHttpsTrafficOnly: true
  }
  resource blobService 'blobServices' = {
    name: 'default'
    properties: {
      // Payload deletes a media item's files when it's deleted or replaced; keep them recoverable for 120 days
      deleteRetentionPolicy: {
        enabled: true
        days: 120
      }
      containerDeleteRetentionPolicy: {
        enabled: true
        days: 120
      }
      isVersioningEnabled: true
    }
    resource media 'containers' = {
      name: 'media'
      properties: {
        publicAccess: 'None'
      }
    }
  }
  resource lifecycle 'managementPolicies' = {
    name: 'default'
    properties: {
      policy: {
        rules: [
          {
            name: 'expire-old-versions'
            enabled: true
            type: 'Lifecycle'
            definition: {
              filters: {
                blobTypes: ['blockBlob']
              }
              actions: {
                version: {
                  delete: {
                    daysAfterCreationGreaterThan: 120
                  }
                }
              }
            }
          }
        ]
      }
    }
    dependsOn: [
      blobService // versioning must be on before the version rule is accepted
    ]
  }
}

// The last build that passed the deploy's smoke test, which a failed deploy goes back to
// (deploy.yml). An account of its own, whose key the website never gets, so nothing that reaches
// the site can replace the build a rollback deploys; private, since a build holds the app's
// draft-mode and Server Actions keys. No versioning or soft delete: only the latest is needed.
resource releaseStorage 'Microsoft.Storage/storageAccounts@2025-06-01' = {
  name: 'strel${unique}'
  location: location
  kind: 'StorageV2'
  sku: {
    name: 'Standard_LRS'
  }
  properties: {
    minimumTlsVersion: 'TLS1_2'
    allowBlobPublicAccess: false
    supportsHttpsTrafficOnly: true
  }
  resource blobService 'blobServices' = {
    name: 'default'
    resource releases 'containers' = {
      name: 'releases'
      properties: {
        publicAccess: 'None'
      }
    }
  }
}

// Sermon recordings. Public, so browsers and podcast apps download them straight from Azure
// rather than through the website. Anyone can read a file whose address they know; nobody can list them.
resource audioStorage 'Microsoft.Storage/storageAccounts@2025-06-01' = {
  name: 'staud${unique}'
  location: location
  kind: 'StorageV2'
  sku: {
    name: 'Standard_LRS'
  }
  properties: {
    accessTier: 'Hot' // cheaper than Cool once recordings are downloaded more than about 26 GB a month
    minimumTlsVersion: 'TLS1_2'
    allowBlobPublicAccess: true
    supportsHttpsTrafficOnly: true
  }
  resource blobService 'blobServices' = {
    name: 'default'
    properties: {
      // Anonymous requests otherwise get the 2009 API, which doesn't advertise byte ranges.
      // Players need them to seek, and Apple Podcasts rejects feeds whose audio lacks them.
      defaultServiceVersion: '2025-01-05'
      deleteRetentionPolicy: {
        enabled: true
        days: 120
      }
      containerDeleteRetentionPolicy: {
        enabled: true
        days: 120
      }
      isVersioningEnabled: true
      // The admin uploads recordings straight from the browser
      cors: {
        corsRules: [
          {
            allowedOrigins: union(['https://${appService.properties.defaultHostName}'], empty(siteUrl) ? [] : [siteUrl])
            allowedMethods: ['PUT', 'OPTIONS']
            allowedHeaders: ['content-type', 'x-ms-blob-type']
            exposedHeaders: ['etag']
            maxAgeInSeconds: 86400
          }
        ]
      }
    }
    resource sermons 'containers' = {
      name: 'sermons'
      properties: {
        publicAccess: 'Blob'
      }
    }
    // Staging for imports from the old site
    resource import 'containers' = {
      name: 'import'
      properties: {
        publicAccess: 'None'
      }
    }
    // The speaker-recognition model, named by its SHA-256, and the files it was built from
    // (.github/workflows/voice-model.yml). The site reads it with the account's connection string.
    resource voiceModels 'containers' = {
      name: 'voice-models'
      properties: {
        publicAccess: 'None'
      }
    }
  }
  resource lifecycle 'managementPolicies' = {
    name: 'default'
    properties: {
      policy: {
        rules: [
          {
            name: 'expire-old-versions'
            enabled: true
            type: 'Lifecycle'
            definition: {
              filters: {
                blobTypes: ['blockBlob']
              }
              actions: {
                version: {
                  delete: {
                    daysAfterCreationGreaterThan: 120
                  }
                }
              }
            }
          }
        ]
      }
    }
    dependsOn: [
      blobService
    ]
  }
}

// Database dumps, nightly copies of the media and recordings, and the app's logs. The website never gets this
// account's key. Version-level immutability, locked, stops anyone, an Owner or someone with the key included, from
// deleting or overwriting anything in it for 120 days. Geo-redundant, so the backups outlive the loss of the region.
resource backupStorage 'Microsoft.Storage/storageAccounts@2025-06-01' = if (!drill) {
  name: 'stbak${unique}'
  location: location
  kind: 'StorageV2'
  sku: {
    name: 'Standard_GRS'
  }
  properties: {
    minimumTlsVersion: 'TLS1_2'
    allowBlobPublicAccess: false
    supportsHttpsTrafficOnly: true
    immutableStorageWithVersioning: {
      enabled: true
      immutabilityPolicy: {
        immutabilityPeriodSinceCreationInDays: 120
        // Locked on 2026-10-29, at the Owner's request. It can't be undone: the period can only grow, and Azure
        // won't delete the account while it holds protected blobs (docs/OPERATIONS.md, "Backups").
        state: 'Locked'
        allowProtectedAppendWrites: true // Azure Monitor appends to its log blobs
      }
    }
  }
  resource blobService 'blobServices' = {
    name: 'default'
    properties: {
      isVersioningEnabled: true // required by version-level immutability
    }
    resource database 'containers' = {
      name: 'database'
      properties: {
        publicAccess: 'None'
      }
    }
    resource mediaCopy 'containers' = {
      name: 'media'
      properties: {
        publicAccess: 'None'
      }
    }
    resource sermonsCopy 'containers' = {
      name: 'sermons'
      properties: {
        publicAccess: 'None'
      }
    }
    resource voiceModelsCopy 'containers' = {
      name: 'voice-models'
      properties: {
        publicAccess: 'None'
      }
    }
  }
  resource lifecycle 'managementPolicies' = {
    name: 'default'
    properties: {
      policy: {
        rules: [
          {
            name: 'expire-daily-db-backups'
            enabled: true
            type: 'Lifecycle'
            definition: {
              filters: {
                blobTypes: ['blockBlob']
                prefixMatch: ['database/daily/']
              }
              actions: {
                baseBlob: {
                  delete: {
                    daysAfterModificationGreaterThan: 121
                  }
                }
              }
            }
          }
          {
            name: 'expire-monthly-db-backups'
            enabled: true
            type: 'Lifecycle'
            definition: {
              filters: {
                blobTypes: ['blockBlob']
                prefixMatch: ['database/monthly/']
              }
              actions: {
                baseBlob: {
                  delete: {
                    daysAfterModificationGreaterThan: 1095
                  }
                }
              }
            }
          }
          {
            // Replaced media and expired dumps become previous versions; drop them once they're past the lock
            name: 'expire-old-versions'
            enabled: true
            type: 'Lifecycle'
            definition: {
              filters: {
                blobTypes: ['blockBlob']
              }
              actions: {
                version: {
                  delete: {
                    daysAfterCreationGreaterThan: 121
                  }
                }
              }
            }
          }
          {
            name: 'expire-logs'
            enabled: true
            type: 'Lifecycle'
            definition: {
              filters: {
                blobTypes: ['appendBlob']
                prefixMatch: ['insights-logs-']
              }
              actions: {
                baseBlob: {
                  delete: {
                    daysAfterModificationGreaterThan: 121
                  }
                }
              }
            }
          }
        ]
      }
    }
    dependsOn: [
      blobService
    ]
  }
}

resource appServicePlan 'Microsoft.Web/serverfarms@2025-03-01' = {
  name: 'service-plan-${unique}'
  location: location
  properties: {
    reserved: true
  }
  sku: {
    name: sku
  }
  kind: 'linux'
}

resource appService 'Microsoft.Web/sites@2025-03-01' = {
  name: 'app-${unique}'
  location: location
  kind: 'app,linux'
  // Sends email through Microsoft Graph. Exchange Online limits it to one mailbox (docs/OPERATIONS.md).
  identity: {
    type: 'SystemAssigned'
  }
  properties: {
    serverFarmId: appServicePlan.id
    reserved: true
    httpsOnly: true
    clientAffinityEnabled: false
    siteConfig: union(
      {
        linuxFxVersion: linuxFxVersion
        alwaysOn: alwaysOn
        // Next.js standalone output. App Service sets HOSTNAME to the container name, so override it.
        appCommandLine: 'HOSTNAME=0.0.0.0 node server.js'
        ftpsState: 'Disabled'
        minTlsVersion: '1.2'
        http20Enabled: true
        // Pinged every minute on the azurewebsites.net hostname; it must return 200 without redirecting
        healthCheckPath: '/api/health'
      },
      drill
        ? {
            // A drill copy answers only the drill's runner, on the site and its deployment endpoint alike
            ipSecurityRestrictionsDefaultAction: 'Deny'
            ipSecurityRestrictions: map(allowedIpAddresses, ip => {
              name: 'drill-runner'
              ipAddress: '${ip}/32'
              action: 'Allow'
              priority: 100
            })
            scmIpSecurityRestrictionsUseMain: true
          }
        : {}
    )
  }
  // Deploys sign in with Entra ID, so turn off the publish profile's static FTP and Kudu (SCM) passwords
  resource ftpBasicAuth 'basicPublishingCredentialsPolicies' = {
    name: 'ftp'
    properties: {
      allow: false
    }
  }
  resource scmBasicAuth 'basicPublishingCredentialsPolicies' = {
    name: 'scm'
    properties: {
      allow: false
    }
  }
}

var publicUrl = empty(siteUrl) ? 'https://${appService.properties.defaultHostName}' : siteUrl

resource appSettings 'Microsoft.Web/sites/config@2025-03-01' = {
  parent: appService
  name: 'appsettings'
  properties: {
    // Cosmos connection strings have no database in the path, so insert it
    DATABASE_URL: replace(dbAccount.listConnectionStrings().connectionStrings[0].connectionString, '/?', '/${dbName}?')
    PAYLOAD_SECRET: payloadSecret
    PREVIEW_SECRET: previewSecret
    CRON_SECRET: cronSecret
    GROUPME_BOT_ID: groupmeBotId
    NEXT_PUBLIC_SERVER_URL: publicUrl
    AZURE_STORAGE_CONNECTION_STRING: 'DefaultEndpointsProtocol=https;AccountName=${storage.name};AccountKey=${storage.listKeys().keys[0].value};EndpointSuffix=${environment().suffixes.storage}'
    AZURE_STORAGE_CONTAINER_NAME: storage::blobService::media.name
    AZURE_STORAGE_ACCOUNT_BASEURL: storage.properties.primaryEndpoints.blob
    AZURE_AUDIO_CONNECTION_STRING: 'DefaultEndpointsProtocol=https;AccountName=${audioStorage.name};AccountKey=${audioStorage.listKeys().keys[0].value};EndpointSuffix=${environment().suffixes.storage}'
    AZURE_AUDIO_CONTAINER_NAME: audioStorage::blobService::sermons.name
    // File URLs are built as <base>/<container>/<file>, so no trailing slash
    AZURE_AUDIO_ACCOUNT_BASEURL: take(
      audioStorage.properties.primaryEndpoints.blob,
      length(audioStorage.properties.primaryEndpoints.blob) - 1
    )
    SCM_DO_BUILD_DURING_DEPLOYMENT: 'false'
    // Start Payload (and connect to the database) while warming up, not on the first visitor's request
    WEBSITE_WARMUP_PATH: '/api/health'
    NEXT_TELEMETRY_DISABLED: '1'
  }
}

resource appLogs 'Microsoft.Web/sites/config@2025-03-01' = {
  parent: appService
  name: 'logs'
  properties: {
    applicationLogs: {
      fileSystem: {
        level: 'Information'
      }
    }
    httpLogs: {
      fileSystem: {
        enabled: true
        retentionInDays: 7
        retentionInMb: 35
      }
    }
  }
}

// Keeps request, console and platform logs for 121 days in the backup account, for investigating incidents
resource appLogArchive 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = if (!drill) {
  name: 'archive-logs'
  scope: appService
  properties: {
    storageAccountId: backupStorage.id
    logs: [
      for category in [
        'AppServiceHTTPLogs'
        'AppServiceConsoleLogs'
        'AppServiceAppLogs'
        'AppServiceAuditLogs'
        'AppServicePlatformLogs'
      ]: {
        category: category
        enabled: true
      }
    ]
  }
}

// Runs Payload's job queue (scheduled publishing) every 5 minutes
resource jobsTimer 'Microsoft.Logic/workflows@2019-05-01' = if (!drill) {
  name: 'logic-jobs-${unique}'
  location: location
  properties: {
    state: 'Enabled'
    parameters: {
      cronSecret: {
        value: cronSecret
      }
    }
    definition: {
      '$schema': 'https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#'
      contentVersion: '1.0.0.0'
      parameters: {
        cronSecret: {
          type: 'SecureString'
        }
      }
      triggers: {
        every5Minutes: {
          type: 'Recurrence'
          recurrence: {
            frequency: 'Minute'
            interval: 5
          }
        }
      }
      actions: {
        runPayloadJobs: {
          type: 'Http'
          inputs: {
            method: 'GET'
            uri: '${publicUrl}/api/payload-jobs/run'
            headers: {
              Authorization: '@{concat(\'Bearer \', parameters(\'cronSecret\'))}'
            }
          }
        }
      }
    }
  }
}

resource alertEmails 'Microsoft.Insights/actionGroups@2023-01-01' = if (!drill) {
  name: 'ag-cbc-website'
  location: 'global'
  properties: {
    groupShortName: 'cbc-web'
    enabled: true
    emailReceivers: [
      {
        name: 'webmaster'
        emailAddress: alertEmail
        useCommonAlertSchema: true
      }
    ]
  }
}

// The jobs timer calls the site every 5 minutes, so failed runs mean the site or its database is down.
// Two failures in 15 minutes avoids paging for a single restart.
resource siteDownAlert 'Microsoft.Insights/metricAlerts@2018-03-01' = if (!drill) {
  name: 'alert-site-down-${unique}'
  location: 'global'
  properties: {
    description: 'The scheduled-jobs call to the website is failing: the site or its database is probably down.'
    severity: 1
    enabled: true
    scopes: [
      jobsTimer.id
    ]
    evaluationFrequency: 'PT5M'
    windowSize: 'PT15M'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
      allOf: [
        {
          name: 'RunsFailed'
          criterionType: 'StaticThresholdCriterion'
          metricName: 'RunsFailed'
          timeAggregation: 'Total'
          operator: 'GreaterThanOrEqual'
          threshold: 2
        }
      ]
    }
    actions: [
      {
        actionGroupId: alertEmails.id
      }
    ]
  }
}

resource serverErrorsAlert 'Microsoft.Insights/metricAlerts@2018-03-01' = if (!drill) {
  name: 'alert-http5xx-${unique}'
  location: 'global'
  properties: {
    description: 'The website returned 5 or more server errors (HTTP 5xx) in 15 minutes.'
    severity: 2
    enabled: true
    scopes: [
      appService.id
    ]
    evaluationFrequency: 'PT5M'
    windowSize: 'PT15M'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
      allOf: [
        {
          name: 'Http5xx'
          criterionType: 'StaticThresholdCriterion'
          metricName: 'Http5xx'
          timeAggregation: 'Total'
          operator: 'GreaterThanOrEqual'
          threshold: 5
        }
      ]
    }
    actions: [
      {
        actionGroupId: alertEmails.id
      }
    ]
  }
}

resource dbSaturatedAlert 'Microsoft.Insights/metricAlerts@2018-03-01' = if (!drill) {
  name: 'alert-db-saturated-${unique}'
  location: 'global'
  properties: {
    description: 'Cosmos DB has been above 90% of its throughput for 30 minutes, so pages will be slow.'
    severity: 2
    enabled: true
    scopes: [
      dbAccount.id
    ]
    evaluationFrequency: 'PT15M'
    windowSize: 'PT30M'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
      allOf: [
        {
          name: 'NormalizedRUConsumption'
          criterionType: 'StaticThresholdCriterion'
          metricName: 'NormalizedRUConsumption'
          timeAggregation: 'Average'
          operator: 'GreaterThan'
          threshold: 90
        }
      ]
    }
    actions: [
      {
        actionGroupId: alertEmails.id
      }
    ]
  }
}

// Azure reports one of this resource group's resources as unavailable or degraded
resource resourceHealthAlert 'Microsoft.Insights/activityLogAlerts@2020-10-01' = if (!drill) {
  name: 'alert-resource-health-${unique}'
  location: 'global'
  properties: {
    enabled: true
    scopes: [
      resourceGroup().id
    ]
    condition: {
      allOf: [
        {
          field: 'category'
          equals: 'ResourceHealth'
        }
        {
          anyOf: [
            {
              field: 'properties.currentHealthStatus'
              equals: 'Unavailable'
            }
            {
              field: 'properties.currentHealthStatus'
              equals: 'Degraded'
            }
          ]
        }
      ]
    }
    actions: {
      actionGroups: [
        {
          actionGroupId: alertEmails.id
        }
      ]
    }
  }
}

// Checks from inside Azure that the nightly database backup keeps arriving, so a late backup is noticed even if
// GitHub stops running the workflow (it can turn scheduled workflows off without telling anyone). Every 6 hours it
// lists the daily dumps and fails, which the alert below watches, when the newest is over 2 days old or it can't
// list them at all. It lists with a link that can do nothing else and lasts a year from the latest deploy.
var dumpListSas = backupStorage!.listServiceSas('2025-06-01', {
  canonicalizedResource: '/blob/${backupStorage!.name}/database'
  signedResource: 'c'
  signedPermission: 'l'
  signedProtocol: 'https'
  signedExpiry: dateTimeAdd(now, 'P1Y', 'yyyy-MM-ddTHH:mm:ssZ')
}).serviceSasToken

resource backupCheck 'Microsoft.Logic/workflows@2019-05-01' = if (!drill) {
  name: 'logic-backup-check-${unique}'
  location: location
  properties: {
    state: 'Enabled'
    parameters: {
      listDumpsUrl: {
        value: '${backupStorage!.properties.primaryEndpoints.blob}database?restype=container&comp=list&prefix=daily/&${dumpListSas}'
      }
    }
    definition: {
      '$schema': 'https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#'
      contentVersion: '1.0.0.0'
      parameters: {
        listDumpsUrl: {
          type: 'SecureString'
        }
      }
      triggers: {
        every6Hours: {
          type: 'Recurrence'
          recurrence: {
            frequency: 'Hour'
            interval: 6
          }
        }
      }
      actions: {
        listDumps: {
          type: 'Http'
          inputs: {
            method: 'GET'
            uri: '@parameters(\'listDumpsUrl\')'
          }
        }
        // Dumps are named daily/<yyyy-mm-dd>T<hhmm>Z.archive.gz and listed in name order, so the last is the newest
        newest: {
          type: 'Compose'
          runAfter: {
            listDumps: ['Succeeded']
          }
          inputs: '@last(xpath(xml(body(\'listDumps\')), \'/EnumerationResults/Blobs/Blob/Name/text()\'))'
        }
        takenAt: {
          type: 'Compose'
          runAfter: {
            newest: ['Succeeded']
          }
          inputs: '@concat(substring(outputs(\'newest\'), 6, 13), \':\', substring(outputs(\'newest\'), 19, 2), \':00Z\')'
        }
        isLate: {
          type: 'If'
          runAfter: {
            takenAt: ['Succeeded']
          }
          expression: '@less(ticks(outputs(\'takenAt\')), ticks(addHours(utcNow(), -48)))'
          actions: {
            late: {
              type: 'Terminate'
              inputs: {
                runStatus: 'Failed'
                runError: {
                  code: 'BackupLate'
                  message: 'The newest database backup is more than 2 days old'
                }
              }
            }
          }
          else: {
            actions: {}
          }
        }
      }
    }
  }
}

resource backupLateAlert 'Microsoft.Insights/metricAlerts@2018-03-01' = if (!drill) {
  name: 'alert-backup-late-${unique}'
  location: 'global'
  properties: {
    description: 'The newest database backup is more than 2 days old, or the backup check can\'t list the backups. Check the "Back up database" workflow in GitHub Actions (docs/OPERATIONS.md, "Backups").'
    severity: 1
    enabled: true
    scopes: [
      backupCheck.id
    ]
    evaluationFrequency: 'PT1H'
    windowSize: 'PT6H'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
      allOf: [
        {
          name: 'RunsFailed'
          criterionType: 'StaticThresholdCriterion'
          metricName: 'RunsFailed'
          timeAggregation: 'Total'
          operator: 'GreaterThanOrEqual'
          threshold: 1
        }
      ]
    }
    actions: [
      {
        actionGroupId: alertEmails.id
      }
    ]
  }
}

output webAppName string = appService.name
output siteUrl string = publicUrl
// For scripts/dedicated-collections.sh
output databaseAccountName string = dbAccount.name
output customDomainVerificationId string = appService.properties.customDomainVerificationId
output webAppPrincipalId string = appService.identity.principalId
output releasesAccount string = releaseStorage.name
