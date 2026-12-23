/**
 * The id of a related document as a string, whether it came as the id or as the document itself,
 * and '' for none. No imports, so the admin's components can use it in the browser.
 */
export const relatedId = (value: unknown) =>
  value && typeof value === 'object' && 'id' in value ? String(value.id) : String(value ?? '')
