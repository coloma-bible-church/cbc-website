// What the Contact page shows, as its sections take it. getContactContent (./data) makes it from
// the Contact page global and Site settings; the sections in ./components only ever see this,
// never Payload.
import type { HomePhoto } from '@/HomePage/types'

export type { HomePhoto }

export type ContactContent = {
  hero: { heading: string; photo: HomePhoto }
  /** Short paragraphs, from blank lines in the intro; none when it was left empty */
  intro: string[]
  /** An optional extra remark, set apart from the intro; empty when there is none */
  note: string[]
  /** Site settings' facts, ready to show. Each part is left out when it isn't filled in. */
  facts: {
    addressLines: string[]
    directionsUrl: string | null
    phone: string
    telHref: string | null
    email: string
    services: { name: string; day: string; time: string }[]
  }
}
