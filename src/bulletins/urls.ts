/** The latest published bulletin */
export const BULLETIN_PATH = '/bulletin'

/** Every published bulletin, by date */
export const BULLETINS_PATH = '/bulletins'

/** "/bulletins/2026-11-01" */
export const bulletinPath = (bulletin: { slug?: string | null }) =>
  `${BULLETINS_PATH}/${bulletin.slug}`
