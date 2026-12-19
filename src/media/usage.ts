// Where a Media item is used: the photo and PDF fields that have it chosen, in every collection's
// documents and every global, as published and as drafted. Deleting an item that's used is turned
// away (keepWhatIsUsed), and an item's sidebar lists where it's used (./UsedIn).
import {
  APIError,
  type Block,
  type CollectionBeforeDeleteHook,
  type Field,
  type PayloadRequest,
  type SanitizedConfig,
  type Where,
} from 'payload'
import { formatAdminURL, toWords } from 'payload/shared'

import { parseServiceKey } from '@/events/weekly'

const MEDIA = 'media'

/**
 * Fields the website fills in itself, and fills in again when their item is deleted: a bulletin's
 * preview, which the previews job makes again (src/bulletins/preview/backfill.ts). They're listed
 * where an item is used, but never stop it being deleted.
 */
const REMADE = new Set(['bulletins.preview'])

/** The most places a refused delete names */
const SHOWN = 4

/** A collection or global with at least one field that holds a Media item */
type Owner = {
  type: 'collection' | 'global'
  slug: string
  /** Its name in the admin's menu */
  label: string
  fields: Field[]
  drafts: boolean
  /** A collection's document's name */
  useAsTitle?: string
  /** Where its Media fields are, as a query names them; none if one is inside blocks */
  paths?: string[]
}

/** One field, in one document or global, that has the item chosen */
export type MediaPlace = {
  /** As the admin's menu, tabs and rows lead to it: "About page > Services > Sunday School > Photo" */
  where: string
  /** The admin's address of the document or global */
  href: string
  /** Chosen in what the site shows */
  published: boolean
  /** Chosen in the latest draft, which may not be published yet */
  draft: boolean
  /** The website fills the field in again if the item is deleted, so it doesn't stop a delete */
  remade: boolean
  /** On a collection or global that has drafts */
  hasDrafts: boolean
}

type Data = Record<string, unknown>

const asData = (value: unknown): Data | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Data) : undefined

/** A label as the admin shows it in English; `fallback` for one Payload makes from a function */
function labelOf(label: unknown, fallback: string): string {
  if (typeof label === 'string' && label.trim()) return label
  const english = asData(label)?.en
  return typeof english === 'string' && english.trim() ? english : fallback
}

const nameOf = (field: { name?: string }) => (field.name ? toWords(field.name) : '')

const join = (...parts: (string | undefined)[]) => parts.filter(Boolean).join('.')

const holdsMedia = (field: Field) =>
  field.type === 'upload' &&
  (field.relationTo === MEDIA ||
    (Array.isArray(field.relationTo) && field.relationTo.includes(MEDIA)))

function blocksOf(field: Extract<Field, { type: 'blocks' }>, config: SanitizedConfig): Block[] {
  return (field.blockReferences ?? field.blocks).flatMap((block) => {
    if (typeof block !== 'string') return [block]
    const found = config.blocks?.find(({ slug }) => slug === block)
    return found ? [found] : []
  })
}

type MediaField = {
  /**
   * Its names from the top, as a query names it, except that a block's slug stands in its blocks
   * field's path ("layout.photoRows.rows.photo"), so each block's fields can be told apart
   */
  path: string
  /** Under a blocks field, where a query can't single it out */
  inBlocks: boolean
}

/** Every field under `fields` that holds a Media item */
function mediaFieldsIn(
  fields: Field[],
  config: SanitizedConfig,
  path = '',
  inBlocks = false,
): MediaField[] {
  return fields.flatMap((field): MediaField[] => {
    switch (field.type) {
      case 'tabs':
        return field.tabs.flatMap((tab) =>
          mediaFieldsIn(tab.fields, config, 'name' in tab ? join(path, tab.name) : path, inBlocks),
        )
      case 'row':
      case 'collapsible':
        return mediaFieldsIn(field.fields, config, path, inBlocks)
      case 'group': {
        const named = 'name' in field ? join(path, field.name) : path
        return mediaFieldsIn(field.fields, config, named, inBlocks)
      }
      case 'array':
        return mediaFieldsIn(field.fields, config, join(path, field.name), inBlocks)
      case 'blocks':
        return blocksOf(field, config).flatMap((block) =>
          mediaFieldsIn(block.fields, config, join(path, field.name, block.slug), true),
        )
      default:
        return holdsMedia(field) && 'name' in field
          ? [{ path: join(path, field.name), inBlocks }]
          : []
    }
  })
}

const owners = new WeakMap<SanitizedConfig, Owner[]>()

/**
 * The globals and collections that can hold a Media item, found once from the whole config: the
 * fixed pages first, as the admin's menu has them
 */
function ownersOf(config: SanitizedConfig): Owner[] {
  const known = owners.get(config)
  if (known) return known
  const found: Owner[] = []
  for (const global of config.globals) {
    if (!mediaFieldsIn(global.fields, config).length) continue
    found.push({
      type: 'global',
      slug: global.slug,
      label: labelOf(global.label, toWords(global.slug)),
      fields: global.fields,
      drafts: Boolean(global.versions?.drafts),
    })
  }
  for (const collection of config.collections) {
    const fields = mediaFieldsIn(collection.fields, config)
    if (!fields.length) continue
    found.push({
      type: 'collection',
      slug: collection.slug,
      label: labelOf(collection.labels?.plural, toWords(collection.slug)),
      fields: collection.fields,
      drafts: Boolean(collection.versions?.drafts),
      useAsTitle: collection.admin?.useAsTitle,
      paths: fields.some(({ inBlocks }) => inBlocks) ? undefined : fields.map(({ path }) => path),
    })
  }
  owners.set(config, found)
  return found
}

/**
 * Every field in the config that can hold a Media item, as `<collection or global>.<path>`, for
 * checking that none is missed
 */
export const mediaFields = (config: SanitizedConfig): string[] =>
  [...config.collections, ...config.globals].flatMap(({ slug, fields }) =>
    mediaFieldsIn(fields, config).map(({ path }) => `${slug}.${path}`),
  )

/** Whether an upload field's value, one item or several, is the item `id` */
function isChosen(value: unknown, id: string): boolean {
  if (Array.isArray(value)) return value.some((one) => isChosen(one, id))
  const object = asData(value)
  if (!object) return value != null && String(value) === id
  // An upload field that can hold items of several collections: { relationTo, value }
  if ('relationTo' in object) return object.relationTo === MEDIA && isChosen(object.value, id)
  return object.id != null && String(object.id) === id
}

/** A row's own name, as its bar in the admin shows it, else its kind and number */
function rowName(row: Data | undefined, number: number, singular: string): string {
  // An About page service goes by the title of the service it picked on the church's calendar, as
  // the row stored it (src/AboutPage/servicePicker.ts): "About page > Services > Morning Worship"
  const service = parseServiceKey(
    typeof row?.calendarService === 'string' ? row.calendarService : null,
  )
  if (service) return service.title.trim()
  for (const key of ['heading', 'name', 'title', 'label']) {
    const value = row?.[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return `${singular} ${number}`
}

type Found = { trail: string[]; path: string }

/**
 * The fields under `fields` that have item `id` chosen in `data`, each with the labels that lead to
 * it in the admin (`trail`) and its path of names
 */
function findIn(
  fields: Field[],
  data: Data | undefined,
  id: string,
  config: SanitizedConfig,
  trail: string[] = [],
  path = '',
): Found[] {
  if (!data) return []
  return fields.flatMap((field): Found[] => {
    switch (field.type) {
      case 'tabs':
        return field.tabs.flatMap((tab) => {
          const named = 'name' in tab && tab.name ? tab.name : undefined
          const label = labelOf(tab.label, named ? toWords(named) : '')
          return findIn(
            tab.fields,
            named ? asData(data[named]) : data,
            id,
            config,
            label ? [...trail, label] : trail,
            join(path, named),
          )
        })
      case 'row':
        return findIn(field.fields, data, id, config, trail, path)
      case 'collapsible': {
        const label = labelOf(field.label, '')
        return findIn(field.fields, data, id, config, label ? [...trail, label] : trail, path)
      }
      case 'group': {
        const named = 'name' in field && field.name ? field.name : undefined
        const label = labelOf(field.label, named ? toWords(named) : '')
        return findIn(
          field.fields,
          named ? asData(data[named]) : data,
          id,
          config,
          label ? [...trail, label] : trail,
          join(path, named),
        )
      }
      case 'array': {
        const rows = Array.isArray(data[field.name]) ? (data[field.name] as unknown[]) : []
        const singular = labelOf(field.labels?.singular, 'Row')
        return rows.flatMap((row, i) =>
          findIn(
            field.fields,
            asData(row),
            id,
            config,
            [...trail, rowName(asData(row), i + 1, singular)],
            join(path, field.name),
          ),
        )
      }
      case 'blocks': {
        const rows = Array.isArray(data[field.name]) ? (data[field.name] as unknown[]) : []
        const blocks = blocksOf(field, config)
        const singular = labelOf(field.labels?.singular, 'Block')
        return rows.flatMap((row, i) => {
          const block = blocks.find(({ slug }) => slug === asData(row)?.blockType)
          if (!block) return []
          const kind = labelOf(block.labels?.singular, toWords(block.slug))
          return findIn(
            block.fields,
            asData(row),
            id,
            config,
            [...trail, `${singular} ${i + 1}: ${kind}`],
            join(path, field.name, block.slug),
          )
        })
      }
      default:
        if (!holdsMedia(field) || !('name' in field) || !isChosen(data[field.name], id)) return []
        return [
          {
            trail: [...trail, labelOf(field.label, nameOf(field))],
            path: join(path, field.name),
          },
        ]
    }
  })
}

type Version = { doc: Data; published: boolean }

/**
 * A global as the site shows it (unless it isn't published) and as last drafted. A draft is saved
 * only as a version, so the global's own record is what's published.
 */
async function globalVersions(req: PayloadRequest, owner: Owner): Promise<Version[]> {
  const read = (draft: boolean) =>
    req.payload.findGlobal({
      slug: owner.slug as never,
      depth: 0,
      draft,
      overrideAccess: true,
      req,
    }) as Promise<Data>
  // One after the other: queries in parallel on one request's transaction can trip SQLite
  const shown = await read(false)
  const versions: Version[] = []
  if (!owner.drafts || shown._status === 'published') versions.push({ doc: shown, published: true })
  if (owner.drafts) versions.push({ doc: await read(true), published: false })
  return versions
}

/**
 * A collection's documents that may have item `id` chosen, as the site shows them and as last
 * drafted. Those whose Media fields are all outside blocks are found by a query; blocks can't be
 * queried field by field, so a collection with one in a block is read whole.
 */
async function collectionVersions(
  req: PayloadRequest,
  owner: Owner,
  id: string,
): Promise<Version[]> {
  const chosen: Where | undefined = owner.paths && {
    or: owner.paths.map((path) => ({ [path]: { equals: id } })),
  }
  const read = async (draft: boolean) => {
    const where: Where[] = chosen ? [chosen] : []
    if (owner.drafts && !draft) where.push({ _status: { equals: 'published' } })
    const { docs } = await req.payload.find({
      collection: owner.slug as never,
      where: where.length ? { and: where } : undefined,
      depth: 0,
      draft,
      pagination: false,
      overrideAccess: true,
      req,
    })
    return docs.map((doc) => ({ doc: doc as Data, published: !draft }))
  }
  // A document's own record counts only while it's published. Saving a draft writes only a
  // version, so an unpublished document's record can be behind it; its latest version decides.
  const shown = await read(false)
  return owner.drafts ? [...shown, ...(await read(true))] : shown
}

/**
 * Every field, in every collection's documents and every global, that has the Media item `id`
 * chosen, as published or in the latest draft. Older versions don't count: deleting the item
 * empties their field (the database sets its link to Media to null).
 */
export async function mediaUsage(req: PayloadRequest, id: number | string): Promise<MediaPlace[]> {
  const { config } = req.payload
  const want = String(id)
  const places = new Map<string, MediaPlace>()
  for (const owner of ownersOf(config)) {
    const versions =
      owner.type === 'global'
        ? await globalVersions(req, owner)
        : await collectionVersions(req, owner, want)
    for (const { doc, published } of versions) {
      const docId = doc.id == null ? undefined : String(doc.id)
      const title = owner.useAsTitle ? doc[owner.useAsTitle] : undefined
      const docName =
        owner.type === 'collection'
          ? typeof title === 'string' && title.trim()
            ? title.trim()
            : `#${docId}`
          : undefined
      for (const { trail, path } of findIn(owner.fields, doc, want, config)) {
        const where = [owner.label, docName, ...trail].filter(Boolean).join(' > ')
        const key = `${owner.slug}:${docId ?? ''}:${where}`
        const place = places.get(key) ?? {
          where,
          href: formatAdminURL({
            adminRoute: config.routes.admin,
            path:
              owner.type === 'global'
                ? `/globals/${owner.slug}`
                : `/collections/${owner.slug}/${docId}`,
          }),
          published: false,
          draft: false,
          remade: REMADE.has(`${owner.slug}.${path}`),
          hasDrafts: owner.drafts,
        }
        if (published) place.published = true
        else place.draft = true
        places.set(key, place)
      }
    }
  }
  return [...places.values()]
}

/**
 * A place as a refused delete and the item's sidebar name it, saying when only the published
 * version still has the item (its draft has another, or none), or only a draft does
 */
export function placeText(place: MediaPlace): string {
  if (!place.hasDrafts || place.published === place.draft) return place.where
  return `${place.where} (${place.published ? 'still published' : 'draft'})`
}

/** What an item is called, by its kind of file */
export const kindOf = (mimeType: unknown) =>
  typeof mimeType === 'string' && mimeType.startsWith('image/')
    ? 'photo'
    : mimeType === 'application/pdf'
      ? 'PDF'
      : 'file'

/** What to do before an item used in `places` can be deleted */
export function howToFree(places: MediaPlace[], kind: string): string {
  const publish = places.some((place) => place.hasDrafts && place.published)
    ? ' On a published page, publish the change.'
    : ''
  return `Choose another ${kind} there, or remove it, before deleting this one.${publish}`
}

/**
 * Why a used item can't be deleted, naming up to SHOWN of the places it's used in, apart by
 * semicolons, since each has its own ">"s
 */
export function stillUsedMessage(places: MediaPlace[], kind: string): string {
  const named = places.slice(0, SHOWN).map(placeText)
  const others = places.length - named.length
  if (others) named.push(`and ${others} other place${others === 1 ? '' : 's'}`)
  return `This ${kind} is used in ${named.join('; ')}. ${howToFree(places, kind)}`
}

/**
 * Turns away deleting a Media item while a page, speaker, series or anything else still has it
 * chosen, drafts included: deleting it would quietly leave a gap, or the built-in photo, where it
 * was. Fields the website fills in again by itself (REMADE) don't count.
 */
export const keepWhatIsUsed: CollectionBeforeDeleteHook = async ({ id, req }) => {
  const places = (await mediaUsage(req, id)).filter((place) => !place.remade)
  if (!places.length) return
  const item = await req.payload.findByID({
    collection: MEDIA,
    id,
    depth: 0,
    overrideAccess: true,
    req,
    select: { mimeType: true },
    disableErrors: true,
  })
  throw new APIError(stillUsedMessage(places, kindOf(item?.mimeType)), 409, undefined, true)
}
