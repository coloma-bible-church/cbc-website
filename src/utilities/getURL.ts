import canUseDOM from './canUseDOM'

/**
 * The site's own address: NEXT_PUBLIC_SERVER_URL, which each deploy sets (.env.example for local
 * development), or http://localhost:3000 without it. Everything on the server that needs the
 * address asks here. next-sitemap.config.cjs repeats the rule, because the sitemap command loads it
 * on its own, outside the site's code.
 */
export const getServerSideURL = () => process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000'

/** The address the page was loaded from, in a browser; on the server, the site's own */
export const getClientSideURL = () => (canUseDOM ? window.location.origin : getServerSideURL())
