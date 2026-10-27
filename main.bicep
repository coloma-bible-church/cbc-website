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

var dbName = 'cbc'

resource dbAccount 'Microsoft.DocumentDB/databaseAccounts@2026-03-15' = {
  name: 'db-account-${unique}'
  location: location
  kind: 'MongoDB'
  properties: {
    databaseAccountOfferType: 'Standard'
    // Free tier: 1000 RU/s + 25 GB free. Can only be set when the account is created; one per subscription.
    enableFreeTier: true
    capacity: {
      totalThroughputLimit: 1000
    }
    locations: [
      {
        failoverPriority: 0
        locationName: location
      }
    ]
    backupPolicy: {
      type: 'Periodic'
      periodicModeProperties: {
        backupIntervalInMinutes: 1440
        backupRetentionIntervalInHours: 48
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
  }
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
    resource media 'containers' = {
      name: 'media'
      properties: {
        publicAccess: 'None'
      }
    }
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
  properties: {
    serverFarmId: appServicePlan.id
    reserved: true
    httpsOnly: true
    clientAffinityEnabled: false
    siteConfig: {
      linuxFxVersion: linuxFxVersion
      alwaysOn: alwaysOn
      // Next.js standalone output. App Service sets HOSTNAME to the container name, so override it.
      appCommandLine: 'HOSTNAME=0.0.0.0 node server.js'
      ftpsState: 'Disabled'
      minTlsVersion: '1.2'
      http20Enabled: true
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
    SCM_DO_BUILD_DURING_DEPLOYMENT: 'false'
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

// Runs Payload's job queue (scheduled publishing) every 5 minutes
resource jobsTimer 'Microsoft.Logic/workflows@2019-05-01' = {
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

output webAppName string = appService.name
output siteUrl string = publicUrl
output customDomainVerificationId string = appService.properties.customDomainVerificationId
