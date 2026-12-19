// @vitest-environment node
import { groupNavItems, EntityType } from '@payloadcms/ui/shared'
import { getLocalI18n, type Field, type SanitizedConfig } from 'payload'
import { beforeAll, describe, expect, it, vi } from 'vitest'

import { ROLES, type RoleName } from '@/access/roles'
import { SHORTCUTS } from '@/components/DashboardShortcuts'
import configPromise, { editTabShown } from '@/payload.config'
import { MENU_GROUPS } from '@/utilities/adminMenu'

// Saving asks Next.js to refresh pages, and Next.js isn't running here
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

// Building the whole config can take a while when other test files run beside this one
vi.setConfig({ testTimeout: 60_000 })

let config: SanitizedConfig

beforeAll(async () => {
  config = await configPromise
})

type Shown = { admin: { hidden?: unknown; group?: unknown }; slug: string }

/** Whether the admin shows the collection or global to an account with `roles` */
const shownTo = (roles: RoleName[]) => (entity: Shown) => {
  const { hidden } = entity.admin
  return typeof hidden === 'function' ? !hidden({ user: { roles } }) : !hidden
}

/** The admin's menu for an account with `roles`, as Payload's own menu groups it */
async function menuItemsFor(roles: RoleName[]) {
  const i18n = await getLocalI18n({ config, language: 'en' })
  const shown = shownTo(roles)
  const entities = [
    ...config.collections
      .filter(shown)
      .map((entity) => ({ type: EntityType.collection, entity }) as const),
    ...config.globals.filter(shown).map((entity) => ({ type: EntityType.global, entity }) as const),
  ]
  // Only those it reads are in the menu at all (`hidden` above), so here it reads them all
  const read = (list: Shown[]) =>
    Object.fromEntries(list.filter(shown).map(({ slug }) => [slug, { read: true }]))
  const permissions = { collections: read(config.collections), globals: read(config.globals) }
  return groupNavItems(entities, permissions as never, i18n)
}

/** Each of the menu's groups, with the names of its items */
async function menuFor(roles: RoleName[]) {
  return (await menuItemsFor(roles)).map(({ label, entities }) => [
    label,
    entities.map((entity) => entity.label),
  ])
}

describe('the admin menu', () => {
  it('groups everything an admin sees by task, with none of Payload’s Collections or Globals', async () => {
    expect(await menuFor(['admin'])).toEqual([
      [
        'Website',
        [
          // Payload lists a group's collections before its globals
          'Pages',
          'Media',
          'Home page',
          'About page',
          'Sermons page',
          'Resources page',
          'Contact page',
          'Menu links',
          'Site settings',
        ],
      ],
      ['Sermons', ['Sermons', 'Speakers', 'Series', 'Sermon audio']],
      ['Office', ['Bulletins', 'Hymns', 'Messages', 'GroupMe posts']],
      ['Admin', ['Users', 'Activity', 'Old site records']],
    ])
  })

  it('shows each role only the groups of what it works on, in the same order', async () => {
    const website = (await menuFor(['admin']))[0]
    expect(await menuFor(['pages'])).toEqual([website, ['Admin', ['Activity']]])
    expect(await menuFor(['sermons'])).toEqual([
      ['Sermons', ['Sermons', 'Speakers', 'Series', 'Sermon audio']],
      ['Admin', ['Activity', 'Old site records']],
    ])
    expect(await menuFor(['office'])).toEqual([
      ['Office', ['Bulletins', 'Hymns', 'Messages', 'GroupMe posts']],
      ['Admin', ['Activity']],
    ])
    expect((await menuFor(['reviewer'])).map(([group]) => group)).toEqual([
      'Website',
      'Sermons',
      'Office',
      'Admin',
    ])
    expect((await menuFor(['pages', 'office'])).map(([group]) => group)).toEqual([
      'Website',
      'Office',
      'Admin',
    ])
  })

  it('puts every collection and global anyone sees in one of its groups', () => {
    const groups: unknown[] = Object.values(MENU_GROUPS)
    const roles = Object.keys(ROLES) as RoleName[]
    const shownToSomeone = (entity: Shown) => roles.some((role) => shownTo([role])(entity))
    for (const entity of [...config.collections, ...config.globals].filter(shownToSomeone)) {
      expect(groups, entity.slug).toContain(entity.admin.group)
    }
  })

  it('leaves the activity log’s kinds in the database’s order, whatever the menu’s', () => {
    const activity = config.collections.find(({ slug }) => slug === 'activity')
    const kind = activity?.fields.find((field) => 'name' in field && field.name === 'itemType')
    const values =
      kind?.type === 'select'
        ? kind.options.map((option) => (typeof option === 'string' ? option : option.value))
        : []
    // As the enum was made; another order would need a migration that remakes it
    expect(values.slice(0, 12)).toEqual([
      'pages',
      'media',
      'users',
      'sermons',
      'speakers',
      'series',
      'sermon-audio',
      'groupme-posts',
      'bulletins',
      'hymns',
      'messages',
      'payload-folders',
    ])
  })

  it('names each item the same in the dashboard’s shortcuts, capitals and all', async () => {
    const names = new Map(
      (await menuItemsFor(['admin']))
        .flatMap(({ entities }) => entities)
        .map(({ slug, label }) => [slug, label]),
    )
    // Their words name the kind of item they open, as a common noun
    const namedByTheirWords = [
      'Add a sermon',
      'Check or fix a bulletin',
      'Read the messages sent from the Contact page',
      'Add a hymn',
      'Post an announcement to GroupMe',
    ]
    for (const [label, , opens] of SHORTCUTS) {
      const name = names.get(opens)
      expect(name, label).toBeTypeOf('string')
      if (!namedByTheirWords.includes(label)) expect(label).toContain(name)
    }
    expect(SHORTCUTS.map(([label]) => label)).toEqual(expect.arrayContaining(namedByTheirWords))
  })

  it('calls the Header global Menu links, keeping its slug', () => {
    const header = config.globals.find(({ slug }) => slug === 'header')
    expect(header?.label).toBe('Menu links')
    // Not "Menu links > Menu links"
    const links = header?.fields.find((field) => 'name' in field && field.name === 'navItems')
    expect(links && 'label' in links && links.label).toBe('Links')
  })

  it('names the menu’s items as the menu does in the admin’s help, never as the Header', () => {
    const texts: string[] = []
    const add = (text: unknown) => {
      if (typeof text === 'string') texts.push(text)
    }
    const walk = (fields: Field[]) => {
      for (const field of fields) {
        if ('label' in field) add(field.label)
        if (field.admin && 'description' in field.admin) add(field.admin.description)
        if ('fields' in field) walk(field.fields)
        if (field.type === 'tabs') {
          for (const tab of field.tabs) {
            add(tab.label)
            add(tab.description)
            walk(tab.fields)
          }
        }
        if (field.type === 'blocks') {
          for (const block of field.blocks) if (typeof block === 'object') walk(block.fields)
        }
      }
    }
    const shown = (entity: Shown) => entity.admin.hidden !== true
    for (const entity of [...config.collections, ...config.globals].filter(shown)) {
      add(entity.admin.description)
      walk(entity.fields)
    }
    for (const role of Object.values(ROLES)) add(role.description)

    expect(texts.length).toBeGreaterThan(100)
    expect(texts.filter((text) => /\bHeader\b|\bCollections\b|\bGlobals\b/.test(text))).toEqual([])
  })
})

describe('the admin’s forms', () => {
  it('have no API tab, on any collection or global, Payload’s own included', () => {
    for (const entity of [...config.collections, ...config.globals]) {
      expect(entity.admin.hideAPIURL, entity.slug).toBe(true)
      expect(entity.admin.components?.views?.edit?.default?.tab?.condition, entity.slug).toBe(
        editTabShown,
      )
    }
  })

  it('show the Edit tab only beside Versions, never alone', () => {
    const global = (slug: string) => config.globals.find((each) => each.slug === slug)!
    const shown = (slug: string, readVersions: boolean) =>
      editTabShown({
        globalConfig: global(slug),
        permissions: { globals: { [slug]: { readVersions } } },
      } as unknown as Parameters<typeof editTabShown>[0])
    // A fixed page has versions, for whoever may read them
    expect(shown('home-page', true)).toBe(true)
    expect(shown('home-page', false)).toBe(false)
    // Menu links has none
    expect(shown('header', true)).toBe(false)
    const sermons = config.collections.find(({ slug }) => slug === 'sermons')!
    expect(
      editTabShown({
        collectionConfig: sermons,
        permissions: { collections: { sermons: { readVersions: true } } },
      } as unknown as Parameters<typeof editTabShown>[0]),
    ).toBe(true)
  })

  it('say “section”, not “block”, over the list of sections to add to a page', async () => {
    const i18n = await getLocalI18n({ config, language: 'en' })
    expect(i18n.t('fields:searchForBlock')).toBe('Search for a section')
  })
})
