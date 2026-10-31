import type { FlattenedField } from 'payload'

// Change on every save, or say nothing a person changed: the entry's action covers the status
const ALWAYS_SKIPPED = new Set(['id', 'createdAt', 'updatedAt', 'deletedAt', '_status'])

/**
 * Whether a field's changes are worth naming: not one Payload or a hook keeps up to date by itself
 * (hidden fields, like a sermon's search text, or ones the admin never shows, like a post's
 * populated authors), and not one some readers can't see, which would look changed to them.
 */
function isNamed(field: FlattenedField): field is FlattenedField & { name: string } {
  if (!('name' in field) || ALWAYS_SKIPPED.has(field.name)) return false
  if (field.type === 'join' || ('virtual' in field && field.virtual)) return false
  if (field.hidden || field.admin?.hidden || field.admin?.disabled) return false
  return !field.access?.read
}

const isDocument = (value: object): value is { id: unknown } =>
  'id' in value && ('createdAt' in value || 'updatedAt' in value)

/**
 * A value as it can be compared. The document before a save is read without its relationships
 * filled in, and the one after may have them filled in, so a related document counts as its id.
 * Empty values (null, missing, "", [], {}) are all the same, and keys are put in order.
 */
function comparable(value: unknown): unknown {
  if (value === undefined || value === null || value === '') return null
  if (value instanceof Date) return value.toISOString()
  if (Array.isArray(value)) return value.length ? value.map(comparable) : null
  if (typeof value === 'object') {
    if (isDocument(value)) return value.id
    const entries = Object.keys(value)
      .sort()
      .map((key) => [key, comparable((value as Record<string, unknown>)[key])] as const)
      .filter(([, item]) => item !== null)
    return entries.length ? Object.fromEntries(entries) : null
  }
  return value
}

/**
 * The names of the top-level fields whose values differ between two versions of a document, in
 * the order the fields are defined. Only names: what was in them is never kept.
 */
export function changedFields(
  fields: FlattenedField[],
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown> | null | undefined,
): string[] {
  return fields
    .filter(isNamed)
    .filter(
      ({ name }) =>
        JSON.stringify(comparable(before?.[name])) !== JSON.stringify(comparable(after?.[name])),
    )
    .map(({ name }) => name)
}
