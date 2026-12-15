import type { FlattenedBlock, FlattenedField } from 'payload'

// Change on every save, or say nothing a person changed: the entry's action covers the status
const ALWAYS_SKIPPED = new Set(['id', 'createdAt', 'updatedAt', 'deletedAt', '_status'])

// Where an upload collection keeps what it knows of its file, all hidden in the admin
const FILE_FIELDS = ['filename', 'mimeType', 'filesize', 'width', 'height']

/**
 * Whether a field's changes are worth naming: not one Payload or a hook keeps up to date by itself
 * (hidden fields, like a sermon's search text, or ones the admin never shows, like the folder an
 * upload's file is stored in).
 */
function isNamed(field: FlattenedField): field is FlattenedField & { name: string } {
  if (!('name' in field) || ALWAYS_SKIPPED.has(field.name)) return false
  if (field.type === 'join' || ('virtual' in field && field.virtual)) return false
  return !(field.hidden || field.admin?.hidden || field.admin?.disabled)
}

type Row = Record<string, unknown>

const isRow = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** A related document as its id, whether it was filled in ({ id, name, slug }) or not (the id) */
const idOf = (value: unknown) => (isRow(value) && 'id' in value ? value.id : value)

/**
 * A relationship's or upload's value with each related document as its id: one, several, or,
 * related to more than one collection, { relationTo, value }.
 */
function related(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(related)
  if (isRow(value) && typeof value.relationTo === 'string' && 'value' in value) {
    return { relationTo: value.relationTo, value: idOf(value.value) }
  }
  return idOf(value)
}

const blocksOf = (field: Extract<FlattenedField, { type: 'blocks' }>): FlattenedBlock[] =>
  [...(field.blockReferences ?? []), ...field.blocks].filter(
    (block): block is FlattenedBlock => typeof block === 'object',
  )

/** A row's values, each with the related documents in it as ids, as its fields say */
function withIds(value: unknown, fields: FlattenedField[]): unknown {
  if (!isRow(value)) return value
  const row: Row = { ...value }
  for (const field of fields) {
    if ('name' in field && field.name in row) row[field.name] = fieldWithIds(field, row[field.name])
  }
  return row
}

function fieldWithIds(field: FlattenedField, value: unknown): unknown {
  switch (field.type) {
    case 'relationship':
    case 'upload':
      return related(value)
    case 'array':
      return Array.isArray(value) ? value.map((row) => withIds(row, field.flattenedFields)) : value
    case 'blocks':
      return Array.isArray(value)
        ? value.map((row) => {
            const block = isRow(row)
              ? blocksOf(field).find(({ slug }) => slug === row.blockType)
              : undefined
            return block ? withIds(row, block.flattenedFields) : row
          })
        : value
    case 'group':
    case 'tab':
      return withIds(value, field.flattenedFields)
    default:
      return value
  }
}

const isDocument = (value: object): value is { id: unknown } =>
  'id' in value && ('createdAt' in value || 'updatedAt' in value)

/**
 * A value as it can be compared. Empty values (null, missing, "", [], {}) are all the same, and
 * keys are put in order. Related documents left in it (fieldWithIds does the fields) count as
 * their ids: a whole document, and a link or upload in rich text, { relationTo, value }.
 */
function comparable(value: unknown): unknown {
  if (value === undefined || value === null || value === '') return null
  if (value instanceof Date) return value.toISOString()
  if (Array.isArray(value)) return value.length ? value.map(comparable) : null
  if (typeof value === 'object') {
    if (isDocument(value)) return comparable(value.id)
    const row = value as Row
    const linked = typeof row.relationTo === 'string' && isRow(row.value)
    const entries = Object.keys(row)
      .sort()
      .map((key) => [key, comparable(linked && key === 'value' ? idOf(row.value) : row[key])])
      .filter(([, item]) => item !== null)
    return entries.length ? Object.fromEntries(entries) : null
  }
  return value
}

const differs = (field: FlattenedField, before: unknown, after: unknown) =>
  JSON.stringify(comparable(fieldWithIds(field, before))) !==
  JSON.stringify(comparable(fieldWithIds(field, after)))

/**
 * The names of the top-level fields whose values differ between two versions of a document, in
 * the order the fields are defined. Only names: what was in them is never kept.
 *
 * The document before a save is read in full, with its relationships as ids. The one after is
 * read as the person saving sees it: it may have related documents filled in, which count as
 * their ids, and it lacks the fields they may not read (a field's read access can hide it) or
 * didn't ask for. A field missing from it isn't known to have changed, so isn't named.
 */
export function changedFields(
  fields: FlattenedField[],
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown> | null | undefined,
): string[] {
  if (!after) return []
  return fields
    .filter(isNamed)
    .filter(
      (field) => field.name in after && differs(field, before?.[field.name], after[field.name]),
    )
    .map(({ name }) => name)
}

/** Whether an upload's file was replaced, which only fields hidden in the admin show */
export function fileChanged(
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown> | null | undefined,
): boolean {
  if (!before || !after) return false
  return FILE_FIELDS.some(
    (key) =>
      key in after &&
      JSON.stringify(comparable(before[key])) !== JSON.stringify(comparable(after[key])),
  )
}
