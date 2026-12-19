/** What a list's row labels say (RowLabel, ./index) */
export type RowLabelOptions = {
  /** The row's field whose words label it, as a dotted path for one in a group ("link.label") */
  from: string
  /** What one row is, as the list's singular label says it ("Button") */
  noun: string
  /** Whether the number stays in front of the words ("Button 1: Plan a Visit") */
  numbered?: boolean
}

export const ROW_LABEL_PATH = '@/components/RowLabel#RowLabel'

/**
 * A list's row label for its config's admin.components.RowLabel: every list whose rows are
 * labeled by their own words uses this one component
 */
export const rowLabel = (options: RowLabelOptions) => ({
  path: ROW_LABEL_PATH,
  clientProps: options,
})
