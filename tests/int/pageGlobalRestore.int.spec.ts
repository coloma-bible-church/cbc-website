// @vitest-environment node
import { handleEndpoints, type Field, type GlobalConfig, type Payload, type Tab } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type { User } from '@/payload-types'
import { startTestPayload } from '../helpers/testPayload'

// Outside Next.js there's no data cache: cached functions just run. Saving asks Next.js to refresh
// pages, which the tests watch.
const nextCache = vi.hoisted(() => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn() }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: nextCache.revalidatePath,
  revalidateTag: nextCache.revalidateTag,
}))

import { AboutPage } from '@/AboutPage/config'
import { ABOUT_DESCRIPTION } from '@/AboutPage/defaults'
import { ContactPage } from '@/ContactPage/config'
import { CONTACT_DESCRIPTION } from '@/ContactPage/defaults'
import { PHOTO_ALT_NOTE } from '@/fields/photo'
import { HomePage } from '@/HomePage/config'
import { ResourcesPage } from '@/ResourcesPage/config'
import { RESOURCES_DESCRIPTION } from '@/ResourcesPage/defaults'
import { SermonsPage } from '@/SermonsPage/config'
import { SERMONS_DESCRIPTION } from '@/SermonsPage/defaults'
import {
  DRAFT_RESTORE_REFUSED,
  noteDraftSave,
  PAGE_VERSIONS,
  refuseDraftRestore,
  RESTORE_HINT,
  type PageSlug,
} from '@/utilities/pageGlobal'

/** Each fixed page's global, its address, how the help names it, and its standard description */
const PAGES: [GlobalConfig, `/${string}`, string, string | null][] = [
  [HomePage, '/', 'home page', null],
  [AboutPage, '/about', 'About page', ABOUT_DESCRIPTION],
  [SermonsPage, '/sermons', 'Sermons page', SERMONS_DESCRIPTION],
  [ResourcesPage, '/resources', 'Resources page', RESOURCES_DESCRIPTION],
  [ContactPage, '/contact', 'Contact page', CONTACT_DESCRIPTION],
]

const tabsOf = (global: GlobalConfig): Tab[] => {
  const [tabs] = global.fields
  if (tabs.type !== 'tabs') throw new Error(`${global.slug} has no tabs`)
  return tabs.tabs
}
const tabNamed = (global: GlobalConfig, name: string) =>
  tabsOf(global).find((tab) => 'name' in tab && tab.name === name)!
const fieldNamed = (fields: Field[], name: string) =>
  fields.find((field) => 'name' in field && field.name === name)!

describe('the five fixed pages in the admin', () => {
  it('share their access, drafts, versions and hooks', () => {
    for (const [global] of PAGES) {
      expect(global.versions, global.slug).toBe(PAGE_VERSIONS)
      expect(global.hooks?.beforeOperation, global.slug).toEqual([
        noteDraftSave,
        refuseDraftRestore,
      ])
      expect(global.hooks?.afterChange, global.slug).toHaveLength(1)
      const access = global.access!
      const editor = { req: { user: { id: 1, roles: ['pages'] } } }
      const reviewer = { req: { user: { id: 2, roles: ['reviewer'] } } }
      const visitor = { req: { user: null } }
      const run = (rule: unknown, args: unknown) => (rule as (args: unknown) => unknown)(args)
      expect(run(access.read, visitor)).toEqual({ _status: { equals: 'published' } })
      expect(run(access.read, reviewer)).toBe(true)
      expect(run(access.readVersions, reviewer)).toBe(true)
      expect(run(access.readVersions, visitor)).toBe(false)
      expect(run(access.update, editor)).toBe(true)
      expect(run(access.update, reviewer)).toBe(false)
    }
  })

  it('end their descriptions saying how to go back to an older version', () => {
    expect(RESTORE_HINT).toBe(
      'To go back to an older version, restore one marked Previously Published.',
    )
    for (const [global] of PAGES) {
      const description = global.admin?.description
      expect(typeof description, global.slug).toBe('string')
      expect((description as string).endsWith(` ${RESTORE_HINT}`), global.slug).toBe(true)
      // The restore of a draft is refused now, not a way off the site
      expect(description, global.slug).not.toMatch(/Restoring a Draft/)
    }
  })

  it('have no Unpublish in their menu, which says why instead', () => {
    for (const [global] of PAGES) {
      expect(global.admin?.components?.elements?.UnpublishButton, global.slug).toBe(
        '@/components/FixedPageNote#FixedPageNote',
      )
    }
  })

  it('preview the page they make, as people signed in see its draft', () => {
    for (const [global, path] of PAGES) {
      const preview = global.admin!.preview as () => string
      expect(new URL(preview(), 'http://localhost').searchParams.get('path'), global.slug).toBe(
        path,
      )
      expect(global.admin!.livePreview!.url).toBe(preview)
    }
  })

  it('word their top photo, and their “Search engines and sharing” tab, the same way', () => {
    const heroPhotos = PAGES.map(([global]) => fieldNamed(tabNamed(global, 'hero').fields, 'photo'))
    // Alike but for the band the preview draws: the Sermons, Resources and Contact pages' is short
    const withoutPreview = (photo: unknown) => {
      const { admin, ...rest } = photo as { admin: { components?: unknown } }
      const { components: _components, ...shown } = admin
      return { ...rest, admin: shown }
    }
    for (const photo of heroPhotos) {
      expect(withoutPreview(photo)).toEqual(withoutPreview(heroPhotos[0]))
    }
    expect(heroPhotos[0]).toMatchObject({ type: 'upload', relationTo: 'media' })

    for (const [global, , pageName, standard] of PAGES) {
      const meta = tabNamed(global, 'meta')
      expect(meta.label).toBe('Search engines and sharing')
      expect(meta.description).toBe(
        `What search results and shared links show for the ${pageName}.`,
      )
      const description = fieldNamed(meta.fields, 'description')
      expect(description).toMatchObject({ type: 'textarea', maxLength: 160 })
      expect((description as { admin: { description: string } }).admin.description).toBe(
        'Optional. What search results and shared links show under the page’s title. Leave ' +
          'empty to use ' +
          (standard
            ? `“${standard}”`
            : 'one made from the address in Site settings and the service times from the ' +
              'church’s calendar.'),
      )
      expect(fieldNamed(meta.fields, 'image')).toMatchObject({
        type: 'upload',
        relationTo: 'media',
        admin: {
          description:
            `Optional. Shown when someone shares the ${pageName}. Leave empty to use the ` +
            `site’s usual picture. ${PHOTO_ALT_NOTE}`,
        },
      })
    }
    // Each standard description is a sentence, so the help ends with its own period
    for (const [, , , standard] of PAGES) if (standard) expect(standard).toMatch(/\.$/)
  })
})

describe('restoring a version of a fixed page', () => {
  let payload: Payload
  let stop: () => Promise<void>
  let editor: User
  let token = ''
  let reviewerToken = ''
  const password = 'page-restore-test-password'

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('page-restore'))
    // The first account is an admin; then an editor with the Pages role, and a reviewer
    await payload.create({
      collection: 'users',
      data: { email: 'admin@example.test', password, name: 'Ada Admin' },
    })
    editor = await payload.create({
      collection: 'users',
      data: { email: 'editor@example.test', password, name: 'Ed Editor', roles: ['pages'] },
    })
    await payload.create({
      collection: 'users',
      data: { email: 'reviewer@example.test', password, name: 'Rae Reviewer', roles: ['reviewer'] },
    })
    const signIn = async (email: string) =>
      (await payload.login({ collection: 'users', data: { email, password } })).token!
    token = await signIn('editor@example.test')
    reviewerToken = await signIn('reviewer@example.test')
  })

  afterAll(async () => {
    await stop?.()
  })

  beforeEach(() => {
    nextCache.revalidatePath.mockClear()
  })

  // The admin's Restore button posts here
  const restoreThrough = (slug: PageSlug, id: number | string, query = '', as = token) =>
    handleEndpoints({
      config: payload.config,
      request: new Request(`http://localhost/api/globals/${slug}/versions/${id}${query}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `JWT ${as}` },
      }),
    })
  const asEditor = () => ({ user: editor, overrideAccess: false }) as const
  const save = (slug: PageSlug, heading: string, status: 'draft' | 'published') =>
    payload.updateGlobal({
      slug,
      data: { hero: { heading }, _status: status },
      draft: status === 'draft',
      ...asEditor(),
    })
  // What visitors see: only what's published, or nothing
  const live = async (slug: PageSlug) => {
    const doc = (await payload.findGlobal({ slug, overrideAccess: false })) as {
      hero?: { heading?: string }
      _status?: string
    }
    return doc.hero?.heading ?? null
  }
  const versionOf = async (slug: PageSlug, heading: string, status: 'draft' | 'published') =>
    (
      await payload.findGlobalVersions({
        slug,
        where: {
          'version.hero.heading': { equals: heading },
          'version._status': { equals: status },
        },
        sort: '-updatedAt',
        limit: 1,
      })
    ).docs[0].id

  for (const [global, path] of PAGES) {
    const slug = global.slug as PageSlug

    it(`won’t restore a draft over the published ${slug}, and still restores a published version`, async () => {
      // Not yet published: any version may be restored, a draft too, as the site shows nothing
      await save(slug, 'First draft', 'draft')
      await payload.restoreGlobalVersion({
        slug,
        id: await versionOf(slug, 'First draft', 'draft'),
        ...asEditor(),
      })
      expect(await live(slug)).toBeNull()

      await save(slug, 'Version A', 'published')
      await save(slug, 'Version B', 'draft')
      expect(await live(slug)).toBe('Version A')
      const draft = await versionOf(slug, 'Version B', 'draft')
      nextCache.revalidatePath.mockClear()

      // Through the Local API and through the admin's Restore button, the draft is turned down
      await expect(
        payload.restoreGlobalVersion({ slug, id: draft, ...asEditor() }),
      ).rejects.toThrow(DRAFT_RESTORE_REFUSED)
      const refused = await restoreThrough(slug, draft)
      expect(refused.status).toBe(400)
      expect(((await refused.json()) as { errors: { message: string }[] }).errors[0].message).toBe(
        DRAFT_RESTORE_REFUSED,
      )
      // The page stays on the site as it was, and the site isn't refreshed
      expect(await live(slug)).toBe('Version A')
      expect(nextCache.revalidatePath).not.toHaveBeenCalled()

      // A published version restored as a draft would take the page off the site too
      const versionA = await versionOf(slug, 'Version A', 'published')
      expect((await restoreThrough(slug, versionA, '?draft=true')).status).toBe(400)
      expect(await live(slug)).toBe('Version A')

      // Someone who can't change the page is turned away as before, whatever the version
      expect((await restoreThrough(slug, draft, '', reviewerToken)).status).toBe(403)

      // A Previously Published version is restored, and shows at once
      await save(slug, 'Version C', 'published')
      nextCache.revalidatePath.mockClear()
      const restored = await restoreThrough(slug, versionA)
      expect(restored.status).toBe(200)
      expect(await live(slug)).toBe('Version A')
      expect(nextCache.revalidatePath).toHaveBeenCalledWith(path)

      // Unpublished, the page is off the site already: a draft may be restored again
      await payload.updateGlobal({ slug, data: { _status: 'draft' }, ...asEditor() })
      expect(await live(slug)).toBeNull()
      await payload.restoreGlobalVersion({ slug, id: draft, ...asEditor() })
      expect(
        (
          (await payload.findGlobal({ slug, draft: true, ...asEditor() })) as {
            hero?: { heading?: string }
          }
        ).hero?.heading,
      ).toBe('Version B')
      // A dozen saves and restores: well over the default 5 seconds while the whole suite runs
    }, 60_000)
  }

  it('confirms a restore, and says what to do when one fails, in words that cover pages', async () => {
    const { en } = (payload.config.i18n.translations ?? {}) as {
      en?: { version?: Record<string, string> }
    }
    expect(en?.version?.aboutToRestoreGlobal).toBe(
      'You’re about to put the {{label}} back as it was on {{versionDate}}.',
    )
    expect(en?.version?.problemRestoringVersion).toMatch(
      /A draft of a page can’t be restored over the published page: restore one marked Previously Published\./,
    )
    // The sermons' advice stays
    expect(en?.version?.problemRestoringVersion).toMatch(/If it’s a sermon, it may be a duplicate/)
  })
})
