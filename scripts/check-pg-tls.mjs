// Checks, the way the site's PostgreSQL driver (node-postgres) does, that Node trusts the server's
// certificate and name: sends PostgreSQL's SSL request, then a TLS handshake with Node's default
// settings (its bundled CA list, hostname checked). That's what sslmode=verify-full makes the site do.
// No password or login is needed: the handshake comes before them, so the server's firewall doesn't
// get in the way (the server answers the SSL request, and only then looks at who's asking).
//
//   node scripts/check-pg-tls.mjs <server host name> [port]
//
// Exit 0: the certificate is trusted. Exit 1: it isn't (the reason is printed): a site set to
// verify it would fail to connect. Exit 2: couldn't get as far as the certificate (network, or the server
// is down), which says nothing about the certificate. Prints only what a certificate publishes anyway.
import net from 'node:net'
import tls from 'node:tls'

const host = process.argv[2]
const port = Number(process.argv[3] ?? 5432)
if (!host) {
  console.error('usage: node scripts/check-pg-tls.mjs <server host name> [port]')
  process.exit(64)
}

const NETWORK = 2
const UNTRUSTED = 1

function name(cert) {
  const subject = cert.subject?.CN ?? cert.subject?.O ?? 'unknown'
  const issuer = cert.issuer?.CN ?? cert.issuer?.O ?? 'unknown'
  return `${subject} (issued by ${issuer}; valid to ${cert.valid_to})`
}

function check() {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port })
    let done = false
    const finish = (code, message) => {
      if (done) return
      done = true
      socket.destroy()
      resolve({ code, message })
    }
    socket.setTimeout(20_000, () => finish(NETWORK, 'Timed out connecting'))
    socket.on('error', (error) =>
      finish(NETWORK, `Couldn't connect: ${error.code ?? error.message}`),
    )
    socket.once('connect', () => {
      // The length (8) and request code (80877103) of PostgreSQL's SSLRequest message
      socket.write(Buffer.from([0, 0, 0, 8, 4, 210, 22, 47]))
    })
    socket.once('data', (answer) => {
      if (answer.toString('utf8') !== 'S') {
        finish(
          NETWORK,
          `The server answered the SSL request with "${answer.toString('utf8', 0, 1)}", not "S"`,
        )
        return
      }
      socket.setTimeout(0)
      // As node-postgres: the host name as the server name, and every default
      const secure = tls.connect({ socket, servername: net.isIP(host) === 0 ? host : undefined })
      // Node's TLS client has no handshake timeout of its own
      secure.setTimeout(20_000, () => finish(NETWORK, 'TLS handshake timed out'))
      secure.once('secureConnect', () => {
        const chain = []
        for (let cert = secure.getPeerCertificate(true); cert;) {
          chain.push(name(cert))
          const next = cert.issuerCertificate
          if (!next || next === cert) break
          cert = next
        }
        finish(
          0,
          `Trusted (${secure.getProtocol()}). Chain the server sent:\n  ${chain.join('\n  ')}`,
        )
      })
      secure.once('error', (error) => {
        const certificate =
          /CERT|SIGNATURE|ISSUER|SELF_SIGNED|ALTNAME|UNTRUSTED/i.test(error.code ?? '') ||
          /certificate|self.signed/i.test(error.message)
        finish(
          certificate ? UNTRUSTED : NETWORK,
          `${certificate ? 'Not trusted' : 'TLS failed'}: ${error.code ?? ''} ${error.message}`.trim(),
        )
      })
    })
  })
}

let result
for (let attempt = 1; attempt <= 3; attempt++) {
  result = await check()
  if (result.code !== NETWORK) break
  if (attempt < 3) {
    console.log(`${result.message}; trying again in 10 seconds.`)
    await new Promise((resolve) => setTimeout(resolve, 10_000))
  }
}
console.log(`${host}:${port}: ${result.message}`)
console.log(`Node ${process.version}`)
process.exit(result.code)
