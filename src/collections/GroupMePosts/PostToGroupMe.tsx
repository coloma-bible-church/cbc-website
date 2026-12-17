import React from 'react'

import { groupMeBotId } from '@/groupme/bot'
import { isStaging } from '@/utilities/siteEnvironment'
import { PostToGroupMeForm } from './PostToGroupMeForm'

/**
 * The form above the list of GroupMe posts. It renders on the server, so all the browser learns
 * about the bot is whether there is one, and whether this is the staging site, where there never is.
 */
export function PostToGroupMe() {
  return <PostToGroupMeForm configured={Boolean(groupMeBotId())} staging={isStaging()} />
}
