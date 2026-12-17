// Keeps each save's uploaded file to that save.
//
// The cloud storage plugin that @payloadcms/storage-azure is built on keeps a save's file in the
// request's `context` (so the file is still there when the save is stored) and never clears it.
// A Local API call given no `req` uses the very `context` object it's passed as its own. So one
// object passed to two saves carries the first save's file into the second, which then stores that
// file under its own name: in December 2026, seven bulletins' PDFs were replaced by their preview
// pictures that way. This forgets, as each save of a file collection starts, a file that a
// different request left in its context. tests/int/storedFiles.int.spec.ts runs the real plugin.
import type {
  CollectionBeforeChangeHook,
  CollectionBeforeOperationHook,
  PayloadRequest,
  Plugin,
} from 'payload'

/** Where the cloud storage plugin keeps a save's file, in the request's `context` */
export const STORAGE_CONTEXT_KEY = '_payloadCloudStorage'

// The request whose save kept each file: that save's own, which saves nested in it share
const keptBy = new WeakMap<object, PayloadRequest>()

const keptFile = (req: PayloadRequest): object | undefined => {
  const kept = req.context?.[STORAGE_CONTEXT_KEY]
  return kept && typeof kept === 'object' ? kept : undefined
}

/** A file kept by another request is forgotten before this save can store it */
const forgetOthersFile: CollectionBeforeOperationHook = ({ args, req }) => {
  const kept = keptFile(req)
  if (kept && keptBy.get(kept) !== req) delete req.context[STORAGE_CONTEXT_KEY]
  return args
}

/** Notes which request kept the file. Runs just after the storage plugin's own hook keeps it. */
const noteWhoKeptIt: CollectionBeforeChangeHook = ({ data, req }) => {
  const kept = keptFile(req)
  if (kept && !keptBy.has(kept)) keptBy.set(kept, req)
  return data
}

/**
 * For the collections `slugs`, each with files in storage. Goes after the storage plugins in the
 * list of plugins, so its hooks follow theirs.
 */
export const keepUploadsApart =
  (slugs: string[]): Plugin =>
  (config) => ({
    ...config,
    collections: config.collections?.map((collection) =>
      slugs.includes(collection.slug)
        ? {
            ...collection,
            hooks: {
              ...collection.hooks,
              beforeOperation: [forgetOthersFile, ...(collection.hooks?.beforeOperation ?? [])],
              beforeChange: [...(collection.hooks?.beforeChange ?? []), noteWhoKeptIt],
            },
          }
        : collection,
    ),
  })
