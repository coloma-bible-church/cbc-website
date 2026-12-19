import type { UIFieldServerProps } from 'payload'
import React from 'react'

import { howToFree, kindOf, mediaUsage, placeText } from './usage'

import './UsedIn.scss'

const baseClass = 'used-in'

/**
 * A Media item's sidebar list of where it's chosen, as published or in a draft, each linked to
 * its page, speaker or series in the admin, and what to do before deleting it while it's used.
 * Shows nothing for an item not yet saved.
 */
export async function UsedIn({ id, req, data }: UIFieldServerProps) {
  if (id == null) return null
  const places = await mediaUsage(req, id)
  const blocking = places.filter((place) => !place.remade)
  return (
    <div className={`field-type ${baseClass}`}>
      <h2 className={`${baseClass}__heading`}>Used in</h2>
      {places.length ? (
        <ul className={`${baseClass}__list`}>
          {places.map((place) => (
            <li key={`${place.href} ${place.where}`}>
              <a href={place.href}>{placeText(place)}</a>
            </li>
          ))}
        </ul>
      ) : (
        <p className={`${baseClass}__note`}>Nowhere: nothing has it chosen.</p>
      )}
      {blocking.length > 0 && (
        <p className={`${baseClass}__note`}>
          {howToFree(blocking, kindOf((data as { mimeType?: unknown } | undefined)?.mimeType))}
        </p>
      )}
    </div>
  )
}
