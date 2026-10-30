import Link from 'next/link'
import React, { Fragment } from 'react'

import { bulletinDay, formatBulletinDate } from '@/bulletins/dates'
import type { BulletinSermon, BulletinSermons } from '@/bulletins/queries'
import { formatTime, isSermonLine, serviceTime, WEEKLY_SERVICES } from '@/bulletins/services'
import { BULLETINS_PATH } from '@/bulletins/urls'
import { HeaderTheme } from '@/components/Sermons/HeaderTheme'
import type { Bulletin } from '@/payload-types'
import { sermonPath } from '@/sermons/urls'

type Service = NonNullable<Bulletin['services']>[number]
type Item = NonNullable<Service['items']>[number]

// The side column's headings, and the services' own
const heading = 'border-b border-border pb-2 text-xl font-semibold print:pb-1 print:text-[13pt]'

/** "Hymn #53 (A Mighty Fortress Is Our God)", as the printed bulletin writes a line */
function ItemLine({ item, sermon }: { item: Item; sermon?: BulletinSermon }) {
  const detail = [item.detail, item.passage].filter(Boolean).join(', ')
  const href = sermon && isSermonLine(item.label) ? sermonPath(sermon) : undefined
  // The sermon's title (or, without one, the label) links to its page
  const linked = (text: string) =>
    href ? (
      <Link className="underline print:no-underline" href={href}>
        {text}
      </Link>
    ) : (
      text
    )
  return (
    <li>
      <span className="font-medium">{detail ? item.label : linked(item.label)}</span>
      {detail && <span className="text-muted-foreground"> ({linked(detail)})</span>}
    </li>
  )
}

function ServiceOrder({
  index,
  service,
  sermons,
}: {
  index: number
  service: Service
  sermons: BulletinSermons
}) {
  const id = `service-${index + 1}`
  const time = serviceTime(service)
  const sermon = service.service ? sermons[service.service] : undefined
  const items = service.items ?? []
  return (
    <section aria-labelledby={id} className="break-inside-avoid">
      <h2 className={`${heading} flex flex-wrap items-baseline justify-between gap-x-4`} id={id}>
        <span>{service.name}</span>
        {time && <span className="text-base font-normal text-muted-foreground">{time}</span>}
      </h2>
      {items.length > 0 && (
        <ol className="mt-3 space-y-1.5 print:mt-2 print:space-y-0.5">
          {items.map((item, itemIndex) => (
            <ItemLine item={item} key={item.id ?? itemIndex} sermon={sermon} />
          ))}
        </ol>
      )}
    </section>
  )
}

/**
 * A week's bulletin, laid out like the printed one: the order of each service, and beside it the
 * congregational reading, the announcements and the weekly services. On paper it keeps its two
 * columns, without the site's header and footer (see the print rules in globals.css).
 */
export const BulletinView: React.FC<{ bulletin: Bulletin; sermons: BulletinSermons }> = ({
  bulletin,
  sermons,
}) => {
  const day = bulletinDay(bulletin.date) ?? bulletin.slug
  const services = bulletin.services ?? []
  const announcements = bulletin.announcements ?? []
  const { reference, text } = bulletin.reading ?? {}

  return (
    <article className="bulletin pt-24 pb-24 print:p-0 print:text-[10.5pt] print:leading-snug">
      <HeaderTheme />

      <div className="container print:max-w-none print:px-0">
        <nav aria-label="Breadcrumb" className="mb-4 text-sm text-muted-foreground print:hidden">
          <Link className="hover:underline" href={BULLETINS_PATH}>
            Bulletins
          </Link>
        </nav>

        <header className="mb-10 print:mb-4">
          <p className="text-sm uppercase text-muted-foreground">Coloma Bible Church</p>
          <h1 className="mt-1 text-3xl font-semibold md:text-5xl print:text-[20pt]">
            <time dateTime={day}>{formatBulletinDate(day)}</time>
          </h1>
          {bulletin.note && (
            <p className="mt-4 max-w-[48rem] whitespace-pre-line print:mt-2">{bulletin.note}</p>
          )}
        </header>

        <div className="grid gap-12 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] print:grid-cols-2 print:gap-8">
          <div className="flex flex-col gap-10 print:gap-4">
            {services.map((service, index) => (
              <ServiceOrder
                index={index}
                key={service.id ?? index}
                sermons={sermons}
                service={service}
              />
            ))}
          </div>

          <div className="flex flex-col gap-10 lg:border-l lg:border-border lg:pl-12 print:gap-4 print:border-l print:pl-8">
            {(reference || text) && (
              <section aria-labelledby="reading" className="break-inside-avoid">
                <h2 className={heading} id="reading">
                  Congregational Scripture Reading
                </h2>
                {reference && <p className="mt-3 font-medium print:mt-2">{reference}</p>}
                {text && <p className="mt-2 whitespace-pre-line">{text}</p>}
              </section>
            )}

            {announcements.length > 0 && (
              <section aria-labelledby="announcements">
                <h2 className={heading} id="announcements">
                  Announcements
                </h2>
                <ul className="mt-3 space-y-4 print:mt-2 print:space-y-2">
                  {announcements.map((announcement, index) => (
                    <li className="break-inside-avoid" key={announcement.id ?? index}>
                      {announcement.title && (
                        <h3 className="font-semibold">{announcement.title}</h3>
                      )}
                      <p className="whitespace-pre-line">{announcement.text}</p>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section aria-labelledby="weekly-services" className="break-inside-avoid">
              <h2 className={heading} id="weekly-services">
                Weekly Services
              </h2>
              <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 print:mt-2 print:gap-y-0">
                {WEEKLY_SERVICES.map(({ name, day: weekday, time }) => (
                  <Fragment key={name}>
                    <dt>{name}</dt>
                    <dd className="text-right">
                      {weekday} {formatTime(time)}
                    </dd>
                  </Fragment>
                ))}
              </dl>
            </section>
          </div>
        </div>
      </div>
    </article>
  )
}
