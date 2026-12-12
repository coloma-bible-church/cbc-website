import React from 'react'

import type { HomeContent } from '../types'
import { BulletinPanel } from './BulletinPanel'
import { HymnsPanel } from './HymnsPanel'
import { SermonPanel } from './SermonPanel'

/** The three boxes at the bottom: bulletin, sermon and hymns. Side by side from lg up. */
export const BottomPanels: React.FC<{ panels: HomeContent['panels'] }> = ({ panels }) => (
  <div className="grid lg:grid-cols-3">
    <BulletinPanel content={panels.bulletin} />
    <SermonPanel content={panels.sermon} />
    <HymnsPanel content={panels.hymns} />
  </div>
)
