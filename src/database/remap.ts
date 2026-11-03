/**
 * Turns the site's MongoDB documents into what Payload writes to PostgreSQL, for the move from
 * Cosmos DB (scripts/copy-mongo-to-postgres.ts). Only data in, data out: nothing here touches a
 * database, so the tests can check every kind of reference on documents made up for them.
 *
 * MongoDB gives each document an ObjectId; PostgreSQL numbers them. Every document gets a new
 * number, and every reference to it changes with it. Payload's field config says where references
 * are: relationship and upload fields (one id, several, or {relationTo, value} pairs when a field
 * can point at more than one collection), at any depth in arrays, blocks, groups and tabs, and
 * inside rich text, whose relationship, upload and internal-link nodes hold ids of their own.
 */
import { randomBytes } from 'crypto'
import {
  flattenAllFields,
  type Field,
  type FlattenedBlock,
  type FlattenedBlocksField,
  type FlattenedField,
  type RelationshipField,
  type RichTextField,
  type SanitizedConfig,
  type UploadField,
} from 'payload'

import { episodeGuid } from '../sermons/podcast'

/** Each collection's new ids, by the old id as text (an ObjectId's 24 hex digits) */
export type IdMaps = Map<string, Map<string, number>>

type Doc = Record<string, unknown>

const isObject = (value: unknown): value is Doc =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * An id as text: an ObjectId's hex digits, or a string or number as it is. A document Payload
 * populated counts as its id. Anything else isn't an id.
 */
export function idKey(value: unknown): string | undefined {
  if (typeof value === 'string') return value || undefined
  if (typeof value === 'number' || typeof value === 'bigint') return String(value)
  if (isObject(value)) {
    if (value._bsontype === 'ObjectId' && typeof value.toHexString === 'function') {
      return (value.toHexString as () => string)()
    }
    if ('id' in value) return idKey(value.id)
    if ('_id' in value) return idKey(value._id)
  }
  return undefined
}

/**
 * A value as plain JSON: dates as ISO strings, ObjectIds as their hex digits, MongoDB's other
 * number types as numbers. For everything that isn't a reference, such as a JSON field.
 */
export function toPlain(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value
  if (value instanceof Date) return value.toISOString()
  if (Array.isArray(value)) return value.map(toPlain)
  if (value instanceof Uint8Array) return Buffer.from(value).toString('base64')
  const bson = (value as { _bsontype?: unknown })._bsontype
  if (typeof bson === 'string') {
    if (bson === 'ObjectId') return idKey(value)
    if (bson === 'Binary') {
      return Buffer.from((value as unknown as { buffer: Uint8Array }).buffer).toString('base64')
    }
    // Long, Double, Int32 and Decimal128 all print as their number
    const number = Number(String(value))
    return Number.isNaN(number) ? String(value) : number
  }
  return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, toPlain(v)]))
}

/** What remapping one document found, besides its data */
export type RemapNotes = {
  /** Where a reference pointed at a document that no longer exists, and was taken out */
  dangling: string[]
  /** References left out because their document isn't written yet (see `written`) */
  deferred: number
  /** Rich-text links, relationships and uploads taken out because what they showed is gone */
  richTextRemoved: number
  /** Blocks whose type the config no longer has, which were left out */
  unknownBlocks: string[]
  /** NUL characters taken out of text, which PostgreSQL can't store */
  nulsRemoved: number
}

export type RemapOptions = {
  config: SanitizedConfig
  maps: IdMaps
  /**
   * Whether a document's row is in PostgreSQL yet. A reference to one that isn't is left out for
   * now, as its foreign key would turn the row away, and `deferred` counts it; the document is
   * then written again in full once everything is in. Rich text has no foreign keys, so it's
   * never deferred. Leave it out to keep every reference.
   */
  written?: (collection: string, id: number) => boolean
  /** What rich text's fields ask for (the upload feature looks the collection up in it) */
  req?: unknown
  /**
   * The array rows' and blocks' ids used so far. PostgreSQL keeps each kind of row in a table of
   * its own, by its id, so ids must differ between documents too; MongoDB never cared. A row whose
   * id is taken, or that has none, gets a new one, written back into the document given, so
   * remapping it again (without this) gives the same rows.
   */
  rowIds?: Set<string>
}

class Remapper {
  readonly notes: RemapNotes = {
    dangling: [],
    deferred: 0,
    richTextRemoved: 0,
    unknownBlocks: [],
    nulsRemoved: 0,
  }

  constructor(private readonly options: RemapOptions) {}

  /** The new id of a document in a collection, or null if it's gone (or not written yet) */
  resolve(collection: string, raw: unknown, path: string, inRichText: boolean): number | null {
    const key = idKey(raw)
    const id = key === undefined ? undefined : this.options.maps.get(collection)?.get(key)
    if (id === undefined) {
      this.notes.dangling.push(path)
      return null
    }
    if (!inRichText && this.options.written && !this.options.written(collection, id)) {
      this.notes.deferred++
      return null
    }
    return id
  }

  relationship(
    field: RelationshipField | UploadField,
    value: unknown,
    path: string,
    inRichText: boolean,
  ): unknown {
    const one = (item: unknown): unknown => {
      if (item == null) return null
      if (Array.isArray(field.relationTo)) {
        if (!isObject(item) || typeof item.relationTo !== 'string') {
          this.notes.dangling.push(path)
          return null
        }
        const id = this.resolve(item.relationTo, item.value, path, inRichText)
        return id === null ? null : { relationTo: item.relationTo, value: id }
      }
      return this.resolve(field.relationTo, item, path, inRichText)
    }
    if (field.hasMany) {
      if (value == null) return value
      // One value where the field now takes several
      return [value]
        .flat()
        .map(one)
        .filter((item) => item !== null)
    }
    return one(value)
  }

  fields(fields: FlattenedField[], data: Doc, prefix: string, inRichText: boolean): Doc {
    const out: Doc = {}
    for (const field of fields) {
      if (!('name' in field) || !(field.name in data)) continue
      // A virtual field is worked out as it's read, and has no column
      if ('virtual' in field && field.virtual) continue
      if (field.type === 'join') continue
      out[field.name] = this.value(field, data[field.name], `${prefix}${field.name}`, inRichText)
    }
    return out
  }

  value(field: FlattenedField, value: unknown, path: string, inRichText: boolean): unknown {
    if (value === undefined || value === null) return value
    switch (field.type) {
      case 'relationship':
      case 'upload':
        return this.relationship(field, value, path, inRichText)
      case 'array':
        return Array.isArray(value)
          ? value.filter(isObject).map((row) => ({
              ...this.fields(field.flattenedFields, row, `${path}.`, inRichText),
              id: this.rowId(row, inRichText),
            }))
          : null
      case 'blocks':
        return Array.isArray(value) ? this.blocks(field, value, path, inRichText) : null
      case 'group':
      case 'tab':
        return isObject(value)
          ? this.fields(field.flattenedFields, value, `${path}.`, inRichText)
          : null
      case 'richText':
        return this.richText(field, value, path)
      default:
        return toPlain(value)
    }
  }

  /** An array row's or block's id (see rowIds), as Payload makes them */
  rowId(row: Doc, inRichText: boolean): string {
    const plain = toPlain(row.id)
    let id = typeof plain === 'number' ? String(plain) : typeof plain === 'string' ? plain : ''
    // Rows in rich text aren't kept in tables
    const used = inRichText ? undefined : this.options.rowIds
    if (!id || used?.has(id)) {
      id = randomBytes(12).toString('hex')
      if (used) row.id = id
    }
    used?.add(id)
    return id
  }

  blocks(field: FlattenedBlocksField, rows: unknown[], path: string, inRichText: boolean) {
    const out: Doc[] = []
    for (const row of rows) {
      if (!isObject(row)) continue
      const block = findBlock(field, row.blockType, this.options.config)
      if (!block) {
        this.notes.unknownBlocks.push(`${path}: ${String(row.blockType)}`)
        continue
      }
      out.push({
        ...this.fields(block.flattenedFields, row, `${path}.`, inRichText),
        blockType: row.blockType,
        ...('blockName' in row ? { blockName: toPlain(row.blockName) } : {}),
        id: this.rowId(row, inRichText),
      })
    }
    return out
  }

  /**
   * Lexical rich text. A node that shows another document (a relationship or upload node) holds
   * its id as `value`; nodes with fields of their own (links, blocks, uploads) say which through
   * their feature, as Payload's own hooks find them. A node showing a document that's gone is
   * taken out, and a link to one keeps its text without the link: the site can't show either.
   */
  richText(field: RichTextField, value: unknown, path: string): unknown {
    if (!isObject(value) || !isObject(value.root)) return toPlain(value)
    const features = (field.editor as { editorConfig?: { features?: LexicalFeatures } } | undefined)
      ?.editorConfig?.features
    const where = `${path} (rich text)`

    const visit = (node: Doc): Doc[] => {
      const out: Doc = {}
      for (const [key, v] of Object.entries(node)) {
        if (key !== 'children' && key !== 'fields' && key !== 'value') out[key] = toPlain(v)
      }
      const type = typeof node.type === 'string' ? node.type : ''
      if ((type === 'relationship' || type === 'upload') && typeof node.relationTo === 'string') {
        const id = this.resolve(node.relationTo, node.value, where, true)
        if (id === null) {
          this.notes.richTextRemoved++
          return []
        }
        out.value = id
      } else if ('value' in node) {
        out.value = toPlain(node.value)
      }

      let unwrap = false
      if (isObject(node.fields)) {
        const subFields = features?.getSubFields?.get(type)?.({ node, req: this.options.req })
        if (subFields?.length) {
          const fields = this.fields(
            flattenAllFields({ fields: subFields }),
            node.fields,
            `${where} `,
            true,
          )
          out.fields = { ...(toPlain(node.fields) as Doc), ...fields }
          // An internal link to a document that's gone
          const doc = node.fields.doc
          if (type === 'link' && isObject(doc) && doc.value != null && fields.doc === null) {
            this.notes.richTextRemoved++
            unwrap = true
          }
        } else {
          if (type === 'block' || type === 'inlineBlock') {
            this.notes.unknownBlocks.push(`${where}: ${String(node.fields.blockType)}`)
          }
          out.fields = toPlain(node.fields)
        }
      } else if ('fields' in node) {
        out.fields = toPlain(node.fields)
      }

      if (Array.isArray(node.children)) {
        out.children = node.children.flatMap((child) => (isObject(child) ? visit(child) : []))
      }
      return unwrap ? ((out.children as Doc[] | undefined) ?? []) : [out]
    }

    return { ...(toPlain(value) as Doc), root: visit(value.root)[0] }
  }
}

type LexicalFeatures = {
  getSubFields?: Map<string, (args: { node: unknown; req: unknown }) => Field[] | null | undefined>
}

function findBlock(
  field: FlattenedBlocksField,
  slug: unknown,
  config: SanitizedConfig,
): FlattenedBlock | undefined {
  for (const item of field.blockReferences ?? field.blocks) {
    const block = typeof item === 'string' ? config.blocks?.find((b) => b.slug === item) : item
    if (block && block.slug === slug) return block
  }
  return undefined
}

/**
 * A document as Payload writes it to PostgreSQL: only the fields the config has, references
 * changed to the new ids, and dates and MongoDB's own types as plain values. Its id isn't
 * included; it goes in as the document's new id.
 */
export function remapDocument(
  fields: FlattenedField[],
  doc: Doc,
  options: RemapOptions,
): { data: Doc; notes: RemapNotes } {
  const remapper = new Remapper(options)
  const data = withoutNuls(remapper.fields(fields, doc, '', false), remapper.notes) as Doc
  return { data, notes: remapper.notes }
}

/**
 * The value with every NUL character taken out of its text, keys included, counted in `notes`.
 * PostgreSQL stores neither text nor JSON with one in it, and MongoDB does: the old site's records
 * keep the tags read from each recording, whose fixed-width fields are padded with them.
 */
export function withoutNuls(value: unknown, notes: Pick<RemapNotes, 'nulsRemoved'>): unknown {
  const clean = (text: string) => {
    if (!text.includes('\u0000')) return text
    notes.nulsRemoved += text.split('\u0000').length - 1
    return text.replaceAll('\u0000', '')
  }
  if (typeof value === 'string') return clean(value)
  if (Array.isArray(value)) return value.map((item) => withoutNuls(item, notes))
  if (
    value &&
    typeof value === 'object' &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value))
  ) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [clean(key), withoutNuls(item, notes)]),
    )
  }
  return value
}

/**
 * The field whose document is gone, if the document can't do without it: a required reference
 * at its top level, which PostgreSQL won't store empty (a voiceprint of a deleted recording, a
 * form submission of a deleted form). Collections with drafts are left alone: a draft may lack
 * any field, so their columns allow nothing.
 */
export function orphanedBy(
  fields: FlattenedField[],
  doc: Doc,
  notes: RemapNotes,
  drafts: boolean,
): string | undefined {
  if (drafts) return undefined
  return fields.find(
    (field) =>
      (field.type === 'relationship' || field.type === 'upload') &&
      field.required &&
      !field.hasMany &&
      doc[field.name] != null &&
      notes.dangling.includes(field.name),
  )?.name
}

/** The collections a set of fields points at, outside rich text */
export function referencedCollections(
  fields: FlattenedField[],
  config: SanitizedConfig,
  found = new Set<string>(),
): Set<string> {
  for (const field of fields) {
    if (field.type === 'relationship' || field.type === 'upload') {
      for (const slug of [field.relationTo].flat()) found.add(slug)
    } else if (field.type === 'array' || field.type === 'group' || field.type === 'tab') {
      referencedCollections(field.flattenedFields, config, found)
    } else if (field.type === 'blocks') {
      for (const item of field.blockReferences ?? field.blocks) {
        const block = typeof item === 'string' ? config.blocks?.find((b) => b.slug === item) : item
        if (block) referencedCollections(block.flattenedFields, config, found)
      }
    }
  }
  return found
}

/**
 * The order to write collections in, so that what a document points at is usually written
 * before it: PostgreSQL checks each reference as the row goes in. Collections that point at each
 * other (or a document at a later one of its own collection) can't all be; those references are
 * filled in afterwards. Otherwise in the config's order.
 */
export function writeOrder(
  collections: { slug: string; flattenedFields: FlattenedField[] }[],
  config: SanitizedConfig,
): string[] {
  const slugs = new Set(collections.map((c) => c.slug))
  const needs = new Map(
    collections.map((c) => [
      c.slug,
      [...referencedCollections(c.flattenedFields, config)].filter(
        (slug) => slug !== c.slug && slugs.has(slug),
      ),
    ]),
  )
  const order: string[] = []
  const left = collections.map((c) => c.slug)
  while (left.length) {
    const ready = left.findIndex((slug) => needs.get(slug)!.every((n) => order.includes(n)))
    const [next] = left.splice(ready === -1 ? 0 : ready, 1)
    order.push(next)
  }
  return order
}

// Mongoose's rules for naming a model's collection (mongoose/lib/helpers/pluralize.js), which
// Payload leaves it to apply to each collection's slug
const UNCOUNTABLE = new Set([
  'advice',
  'energy',
  'excretion',
  'digestion',
  'cooperation',
  'health',
  'justice',
  'labour',
  'machinery',
  'equipment',
  'information',
  'pollution',
  'sewage',
  'paper',
  'money',
  'species',
  'series',
  'rain',
  'rice',
  'fish',
  'sheep',
  'moose',
  'deer',
  'news',
  'expertise',
  'status',
  'media',
])
const PLURALS: [RegExp, string][] = [
  [/human$/i, 'humans'],
  [/(m)an$/i, '$1en'],
  [/(pe)rson$/i, '$1ople'],
  [/(child)$/i, '$1ren'],
  [/^(ox)$/i, '$1en'],
  [/(ax|test)is$/i, '$1es'],
  [/(octop|vir)us$/i, '$1i'],
  [/(alias|status)$/i, '$1es'],
  [/(bu)s$/i, '$1ses'],
  [/(buffal|tomat|potat)o$/i, '$1oes'],
  [/([ti])um$/i, '$1a'],
  [/sis$/i, 'ses'],
  [/(?:([^f])fe|([lr])f)$/i, '$1$2ves'],
  [/(hive)$/i, '$1s'],
  [/([^aeiouy]|qu)y$/i, '$1ies'],
  [/(x|ch|ss|sh)$/i, '$1es'],
  [/(matr|vert|ind)ix|ex$/i, '$1ices'],
  [/([m|l])ouse$/i, '$1ice'],
  [/(kn|w|l)ife$/i, '$1ives'],
  [/(quiz)$/i, '$1zes'],
  [/^goose$/i, 'geese'],
  [/s$/i, 's'],
  [/([^a-z])$/, '$1'],
  [/$/, 's'],
]

/** The MongoDB collection Payload keeps a collection's documents in */
export function mongoCollectionName(slug: string): string {
  const name = slug.toLowerCase()
  if (UNCOUNTABLE.has(name)) return name
  const rule = PLURALS.find(([pattern]) => pattern.test(name))
  return rule ? name.replace(rule[0], rule[1]) : name
}

/** Where Payload keeps a collection's or global's versions in MongoDB */
export const mongoVersionsName = (slug: string) => `_${slug}_versions`

// ---------------------------------------------------------------------------------------------
// What a few collections need besides their references
// ---------------------------------------------------------------------------------------------

/**
 * The guid podcast apps know a sermon's episode by, as the feed gave it on MongoDB: one the sermon
 * stored, else from its old site id or else its MongoDB id. Stored on the sermon, as its id
 * changes with the move.
 */
export const podcastGuidOf = (sermon: Doc) =>
  episodeGuid({
    id: idKey(sermon._id) as unknown as number,
    legacyId: typeof sermon.legacyId === 'number' ? sermon.legacyId : null,
    podcastGuid: typeof sermon.podcastGuid === 'string' ? sermon.podcastGuid : null,
  })

/**
 * A recording's public id, which its address on the site and in the podcast feed is made from:
 * the one it has, or else a new one, as the site gives one saved before there were public ids
 * when it starts. Stored on the recording, as its id changes with the move.
 */
export const publicIdOf = (recording: Doc): string =>
  typeof recording.publicId === 'string' && recording.publicId
    ? recording.publicId
    : globalThis.crypto.randomUUID()

/**
 * An activity entry's item id, which is text: the new id of the item it's about, or null if
 * that's gone (a deleted item's entry keeps its title). An entry about a global or a sign-in
 * keeps what it has.
 */
export function remapActivityDocId(entry: Doc, maps: IdMaps): string | null | undefined {
  const { docId, itemType } = entry
  if (docId == null || typeof itemType !== 'string' || !maps.has(itemType)) {
    return docId === undefined ? undefined : (toPlain(docId) as string | null)
  }
  const id = maps.get(itemType)!.get(idKey(docId) ?? '')
  return id === undefined ? null : String(id)
}

/**
 * Whether a background job is still to run: scheduled publishing that hasn't happened. Finished
 * and failed jobs are history, which isn't copied.
 */
export const isPendingJob = (job: Doc) => job.completedAt == null && job.hasError !== true

/**
 * A pending job's input with its ids changed: the document to publish (as text, as Payload
 * queues it) and who scheduled it. Undefined if the document is gone, as the job then has
 * nothing to do.
 */
export function remapJobInput(input: unknown, maps: IdMaps): Doc | null | undefined {
  if (!isObject(input)) return input as null | undefined
  const out = toPlain(input) as Doc
  const ref = (value: unknown) => {
    if (!isObject(value) || typeof value.relationTo !== 'string') return undefined
    return maps.get(value.relationTo)?.get(idKey(value.value) ?? '')
  }
  if (isObject(input.doc)) {
    const id = ref(input.doc)
    if (id === undefined) return undefined
    out.doc = { relationTo: input.doc.relationTo, value: String(id) }
  }
  if (isObject(input.user)) {
    const id = ref(input.user)
    // Without whoever scheduled it, it publishes with full access, as a job of Payload's own does
    out.user = id === undefined ? null : { relationTo: input.user.relationTo, value: id }
  }
  return out
}

const OBJECT_ID = /\b[0-9a-f]{24}\b/i

/**
 * Whether a saved admin preference (a list's columns, a field left open) can be copied as it is:
 * it mustn't name a document by its MongoDB id, which would mean nothing on PostgreSQL. Payload
 * makes those again as editors use the admin.
 */
export const isSimplePreference = (preference: Doc) =>
  !OBJECT_ID.test(String(preference.key ?? '')) &&
  !OBJECT_ID.test(JSON.stringify(toPlain(preference.value ?? null)))
