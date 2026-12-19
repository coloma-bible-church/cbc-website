import { ViewDescription } from '@payloadcms/ui'
import type { ViewDescriptionServerProps } from 'payload'
import React from 'react'

import { groupMeBotId } from '@/groupme/bot'
import { isStaging } from '@/utilities/siteEnvironment'
import { PostToGroupMeForm } from './PostToGroupMeForm'

/**
 * The GroupMe posts' description, under the heading of their list and of each post, and in the
 * list the form that posts, so it comes after the page's heading and before the list's search. It
 * renders on the server, so all the browser learns about the bot is whether there is one, and
 * whether this is the staging site, where there never is.
 */
export function PostToGroupMe({
  description,
  id,
}: Pick<ViewDescriptionServerProps, 'description' | 'id'>) {
  return (
    <>
      <ViewDescription description={description} />
      {/* A post's own page has an id; the list hasn't */}
      {id === undefined && (
        <PostToGroupMeForm configured={Boolean(groupMeBotId())} staging={isStaging()} />
      )}
    </>
  )
}
