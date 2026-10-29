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

var dbName = 'cbc'

resource dbAccount 'Microsoft.DocumentDB/databaseAccounts@2026-03-15' = {
  name: 'db-account-${unique}'
  location: location
  kind: 'MongoDB'
  properties: union(
    {
      databaseAccountOfferType: 'Standard'
      // Free tier: 1000 RU/s + 25 GB free. Can only be set when the account is created; one per subscription.
      // The throughput limit keeps a paid account to the same 1000 RU/s.
      enableFreeTier: cosmosFreeTier
      capacity: {
        totalThroughputLimit: 1000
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
      // Shared by every collection Payload creates; without it each collection gets its own 400 RU/s
      options: {
        throughput: 1000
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

// Database dumps, a nightly copy of the media, and the app's logs. The website never gets this account's key.
// Version-level immutability blocks deleting or overwriting anything for 120 days, but while it's Unlocked anyone
// holding the account's key can lift it from a blob and then delete the blob, and a Contributor on this resource
// group (the deploy identity included) can fetch that key or shorten the policy.
resource backupStorage 'Microsoft.Storage/storageAccounts@2025-06-01' = if (!drill) {
  name: 'stbak${unique}'
  location: location
  kind: 'StorageV2'
  sku: {
    name: 'Standard_LRS'
  }
  properties: {
    minimumTlsVersion: 'TLS1_2'
    allowBlobPublicAccess: false
    supportsHttpsTrafficOnly: true
    immutableStorageWithVersioning: {
      enabled: true
      immutabilityPolicy: {
        immutabilityPeriodSinceCreationInDays: 120
        // 'Locked' would close that gap for blobs written from then on, but irreversibly: the period could then
        // only grow, and nobody, not even an Owner, could delete one early. Blobs written before keep their unlocked
        // policies until they expire. So it's the subscription Owner's call (docs/OPERATIONS.md).
        state: 'Unlocked'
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
    description: 'Cosmos DB has been near its 1000 RU/s free-tier ceiling for 30 minutes, so pages will be slow.'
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

output webAppName string = appService.name
output siteUrl string = publicUrl
output customDomainVerificationId string = appService.properties.customDomainVerificationId
output webAppPrincipalId string = appService.identity.principalId
