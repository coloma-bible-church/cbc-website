// What the Sermons page says, as its sections take it. getSermonsContent (./data) makes it from the
// Sermons page global; the sections only ever see this, never Payload. The sermons themselves come
// from src/sermons/queries.ts.
import type { Photo } from '@/utilities/mediaPhoto'

export type SermonsContent = {
  hero: { heading: string; photo: Photo }
  /** The navy band with the newest sermon; no paragraphs when the intro is empty */
  latest: { heading: string; intro: string[] }
  /** The list of all sermons; no paragraphs when the intro is empty, as designed */
  archive: { heading: string; intro: string[] }
}
