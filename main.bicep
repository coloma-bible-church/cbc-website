param unique string = uniqueString(resourceGroup().id)
param linuxFxVersion string = 'NODE|24-lts'
param sku string = 'B1'
param alwaysOn bool = false

resource vnet 'Microsoft.Network/virtualNetworks@2026-01-01' = {
  name: 'vnet-${unique}'
  location: resourceGroup().location
  properties: {
    addressSpace: {
      addressPrefixes: [
        '10.0.0.0/16'
      ]
    }
    subnets: []
  }
  resource subnet 'subnets' = {
    name: 'subnet-${unique}'
    properties: {
      addressPrefix: '10.0.2.0/24'
    }
  }
}

resource dnsZone 'Microsoft.Network/privateDnsZones@2024-06-01' = {
  name: 'dns-zone-${unique}'
  location: 'global'
  resource vnetLink 'virtualNetworkLinks' = {
    name: 'vnet-link-${unique}'
    location: 'global'
    properties: {
      virtualNetwork: {
        id: vnet.id
      }
      registrationEnabled: false
    }
  }
}

resource privateEndpoint 'Microsoft.Network/privateEndpoints@2026-01-01' = {
  name: 'private-endpoint-${unique}'
  location: resourceGroup().location
  properties: {
    subnet: {
      id: vnet::subnet.id
    }
    privateLinkServiceConnections: [
      {
        name: 'private-endpoint-${unique}'
        properties: {
          privateLinkServiceId: dbAccount::db.id
          groupIds: [
            'MongoDB'
          ]
        }
      }
    ]
  }
  resource dnsZoneGroup 'privateDnsZoneGroups' = {
    name: 'dns-zone-group-${unique}'
    properties: {
      privateDnsZoneConfigs: [
        {
          name: 'dns-zone-${unique}'
          properties: {
            privateDnsZoneId: dnsZone.id
          }
        }
      ]
    }
  }
}

resource dbAccount 'Microsoft.DocumentDB/databaseAccounts@2026-03-15' = {
  name: 'db-account-${unique}'
  location: resourceGroup().location
  kind: 'MongoDB'
  properties: {
    databaseAccountOfferType: 'Standard'
    locations: [
      {
        failoverPriority: 0
        locationName: resourceGroup().location
      }
    ]
    backupPolicy: {
      type: 'Periodic'
      periodicModeProperties: {
        backupIntervalInMinutes: 240
        backupRetentionIntervalInHours: 720
        backupStorageRedundancy: 'Geo'
      }
    }
    isVirtualNetworkFilterEnabled: false
    capabilities: [
      {
        name: 'EnableMongo'
      }
      {
        name: 'DisableRateLimitingResponses'
      }
    ]
    apiProperties: {
      serverVersion: '4.0'
    }
    enableFreeTier: false
  }
  resource db 'mongodbDatabases' = {
    name: 'db-${unique}'
    properties: {
      resource: {
        id: 'db-${unique}'
      }
    }
  }
}

resource appServicePlan 'Microsoft.Web/serverfarms@2025-03-01' = {
  name: 'service-plan-${unique}'
  location: resourceGroup().location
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
  location: resourceGroup().location
  properties:{
    serverFarmId: appServicePlan.id
    siteConfig: {
      linuxFxVersion: linuxFxVersion
      alwaysOn: alwaysOn
    }
    reserved: true
    httpsOnly: true
    publicNetworkAccess: 'Enabled'
    outboundVnetRouting: {
      applicationTraffic: true
    }
    virtualNetworkSubnetId: vnet::subnet.id
  }
}

resource serviceLinker 'Microsoft.ServiceLinker/linkers@2024-04-01' = {
  name: 'service-linker-${unique}'
  scope: appService
  properties: {
    targetService: {
      type: 'AzureResource'
      id: dbAccount::db.id
    }
    authInfo: {
      authType: 'secret'
    }
    clientType: 'none'
    vNetSolution: {
      type: 'privateLink'
    }
  }
}
