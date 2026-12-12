/**
 * Keys a script can put in the `context` of its Local API calls. Kept apart from the rest of the
 * activity log, with nothing imported, so scripts and the import's shared settings can use them
 * without loading the log itself.
 */

/**
 * Pass `context: { [ACTIVITY_ACTOR]: 'the sermon import' }` so the activity log says which script
 * made a change, rather than "the system." A signed-in person, when there is one, comes first.
 */
export const ACTIVITY_ACTOR = 'activityActor'

/**
 * Pass `context: { [SKIP_ACTIVITY]: true }` to leave a script's changes out of the activity log.
 * Nothing does by default: a bulk script that would flood the log has to opt out on purpose.
 */
export const SKIP_ACTIVITY = 'skipActivity'
