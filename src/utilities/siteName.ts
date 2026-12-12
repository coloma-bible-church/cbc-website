/** The name browser tabs, search results and shared links give the site */
export const SITE_NAME = 'Coloma Bible Church'

/** "Sermons | Coloma Bible Church"; the site's name alone for a page without a title */
export const pageTitle = (title?: string | null) => (title ? `${title} | ${SITE_NAME}` : SITE_NAME)
