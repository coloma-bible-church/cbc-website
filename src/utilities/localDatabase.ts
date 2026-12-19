/** The names of this computer in a postgres:// URL, as the URL parser gives them */
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]', '::1']

/**
 * Whether a DATABASE_URL names a database on this computer: a SQLite file (file:), or PostgreSQL
 * at localhost, 127.0.0.1 or [::1]. Anything else may be the site's own database, which nothing
 * that makes, empties or drops test data may touch. An unreadable URL, or a postgres:// URL with
 * no host (the pg driver then connects wherever PGHOST says), doesn't count.
 *
 * The pg driver connects to a `host` in the URL's query string rather than the one before the
 * path, so any such host must be on this computer too.
 */
export function isLocalDatabase(url: string | undefined): boolean {
  if (!url) return false
  if (url.startsWith('file:')) return true
  if (!/^postgres(ql)?:\/\//.test(url)) return false
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  const queryHosts = parsed.searchParams.getAll('host')
  const hosts = queryHosts.length > 0 ? queryHosts : [parsed.hostname]
  return hosts.every((host) => LOCAL_HOSTS.includes(host.toLowerCase()))
}
