// Lets the web app reach its PostgreSQL server: a firewall rule for each address it may connect from. A
// module of its own because main.bicep learns the addresses only once the web app exists, too late for a
// loop there. main.bicep applies it.
//
// The rules can't be deleted (the server's delete lock in protect.bicep covers them), so if the web app
// ever has fewer addresses, the rules past the last stay as they were. That's harmless: they let in only
// addresses that were the web app's, and the password still guards the server.
param serverName string
@description('The web app\'s possible outbound IPv4 addresses')
param addresses array

resource server 'Microsoft.DBforPostgreSQL/flexibleServers@2025-08-01' existing = {
  name: serverName
}

// The server takes one change at a time and turns away a second, so these go one after another
@batchSize(1)
resource webAppRules 'Microsoft.DBforPostgreSQL/flexibleServers/firewallRules@2025-08-01' = [
  for (ip, i) in addresses: {
    parent: server
    name: 'webapp-${i}'
    properties: {
      startIpAddress: ip
      endIpAddress: ip
    }
  }
]
