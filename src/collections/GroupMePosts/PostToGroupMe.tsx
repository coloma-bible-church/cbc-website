import React from 'react'

import { groupMeBotId } from '@/groupme/bot'
import { PostToGroupMeForm } from './PostToGroupMeForm'

/**
 * The form above the list of GroupMe posts. It renders on the server, so all the browser learns
 * about the bot is whether there is one.
 */
export function PostToGroupMe() {
  return <PostToGroupMeForm configured={Boolean(groupMeBotId())} />
}
