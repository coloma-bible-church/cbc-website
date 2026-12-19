// @vitest-environment node
// About page > Services in the admin: each row picks a weekly service from the church's Google
// Calendar (src/AboutPage/servicePicker.ts), with warnings under it, errors that stop a publish,
// rows that follow a rename or a time change on every save (servicePickerChecks.ts), and labels
// that read as the page does
import type { Field, Payload, PayloadRequest, Tab } from 'payload'
import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { CalendarServiceSelect } from '@/AboutPage/CalendarServiceSelect'
import { AboutPage } from '@/AboutPage/config'
import { ABOUT_DEFAULTS } from '@/AboutPage/defaults'
import { ServiceRowLabel } from '@/AboutPage/RowLabel'
import {
  followedWarning,
  NEVER_READ_WARNING,
  pickedText,
  readOn,
  resolvePickedRows,
  SERVICE_ERRORS,
  SERVICE_PICKER_HELP,
  serviceOptions,
  serviceProblem,
  serviceRowLabel,
  SERVICES_TAB_DESCRIPTION,
  serviceWarnings,
  savedCopyWarning,
} from '@/AboutPage/servicePicker'
import { followCalendarServices, validateCalendarService } from '@/AboutPage/servicePickerChecks'
import { PhotoRows } from '@/blocks/PhotoRows/config'
import { ContactPage } from '@/ContactPage/config'
import type { WeeklyService } from '@/events/arrange'
import { serviceKey } from '@/events/weekly'
import type { WeeklyServices } from '@/google/weeklyServices'
import { HomePage } from '@/HomePage/config'
import type { AboutPage as AboutPageData } from '@/payload-types'
import { startTestPayload } from '../helpers/testPayload'

vi.setConfig({ testTimeout: 60_000 })

// What the website read of the calendar, as each test sets it
const calendar = vi.hoisted(() => ({
  read: (async () => ({ services: [], source: 'none' })) as () => Promise<unknown>,
}))
vi.mock('@/google/weeklyServices', async (original) => ({
  ...(await original<typeof import('@/google/weeklyServices')>()),
  getWeeklyServices: () => calendar.read(),
}))

// The admin's form around the field, as each test sets it
const form = vi.hoisted(() => ({
  fields: {} as Record<string, { value?: unknown; rows?: unknown[] }>,
  path: 'services.0.calendarService',
  showError: false,
}))

// Payload's admin pieces, as plain markup that shows what they were given
vi.mock('@payloadcms/ui', async () => {
  const { createElement: h } = await import('react')
  return {
    useField: ({ potentiallyStalePath }: { potentiallyStalePath: string }) => ({
      disabled: false,
      path: potentiallyStalePath,
      setValue: () => {},
      showError: form.showError,
      value: form.fields[potentiallyStalePath]?.value,
    }),
    useFormFields: <T>(selector: (context: [typeof form.fields, () => void]) => T) =>
      selector([form.fields, () => undefined]),
    useRowLabel: () => {
      const path = form.path.split('.').slice(0, 2).join('.')
      return { path, rowNumber: Number(path.split('.')[1]) }
    },
    SelectInput: (props: {
      AfterInput?: ReactNode
      description?: string
      options: { label: string; value: string }[]
      placeholder?: string
      required?: boolean
      value?: string
    }) =>
      h(
        'div',
        { 'data-required': String(Boolean(props.required)), 'data-value': props.value ?? '' },
        h('span', { className: 'placeholder' }, props.placeholder),
        h(
          'ul',
          null,
          props.options.map((option) => h('li', { key: option.value }, option.label)),
        ),
        props.AfterInput,
        h('p', { className: 'help' }, props.description),
      ),
  }
})

// Saving asks Next.js to refresh pages, and Next.js isn't running here
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

const service = (title: string, weekday: number, time: string | null) =>
  ({ title, weekday, time }) as WeeklyService

const SCHOOL = service('Sunday School', 0, '09:45')
const MORNING = service('Morning Worship', 0, '11:00')
const EVENING = service('Evening Worship', 0, '18:00')
const WEDNESDAY = service('Bible Study and Prayer Meeting', 3, '18:30')
const LORDS_DAY = service('Lord’s Day Worship', 0, '11:00')
const CALENDAR = [SCHOOL, MORNING, EVENING, WEDNESDAY]

const read = (services: WeeklyService[]): WeeklyServices => ({ services, source: 'calendar' })
const SAVED: WeeklyServices = {
  services: CALENDAR,
  source: 'saved',
  savedAt: '2026-12-18T20:05:00.000Z',
}
const NOTHING: WeeklyServices = { services: [], source: 'none' }

const key = serviceKey
const KEYS = CALENDAR.map(key)

// The site's no-break spaces, as plain ones, to compare words
const plain = (text: string | null | undefined) => (text ?? '').replace(/\u00a0/g, ' ')

describe('the list a row picks its service from', () => {
  it('is the weekly services on the calendar, written as the pages write them', () => {
    const options = serviceOptions(read(CALENDAR), KEYS[1])
    expect(options.map(({ label }) => plain(label as string))).toEqual([
      'Sunday School · Sun 9:45 am',
      'Morning Worship · Sun 11:00 am',
      'Evening Worship · Sun 6:00 pm',
      'Bible Study and Prayer Meeting · Wed 6:30 pm',
    ])
    // Each keeps the service's key, and never breaks a line inside "Sun 11:00 am"
    expect(options.map(({ value }) => value)).toEqual(KEYS)
    expect(options[1].label).toBe('Morning Worship\u00a0·\u00a0Sun\u00a011:00\u00a0am')
  })

  it('keeps the row’s own pick in it when the calendar no longer has it as stored', () => {
    // Renamed on the calendar: the row's pick as it was, at the end
    const renamed = serviceOptions(read([SCHOOL, LORDS_DAY, EVENING, WEDNESDAY]), KEYS[1])
    expect(renamed.map(({ label }) => plain(label as string))).toEqual([
      'Sunday School · Sun 9:45 am',
      'Lord’s Day Worship · Sun 11:00 am',
      'Evening Worship · Sun 6:00 pm',
      'Bible Study and Prayer Meeting · Wed 6:30 pm',
      'Morning Worship · Sun 11:00 am',
    ])
    expect(renamed.at(-1)?.value).toBe(KEYS[1])
    // A pick the migration filled in from a service gone by then has only a title
    const titleOnly = key({ title: 'Youth Group', weekday: null, time: null })
    expect(serviceOptions(read(CALENDAR), titleOnly).at(-1)).toEqual({
      label: 'Youth Group',
      value: titleOnly,
    })
    // Never read: only the row's own pick, if any
    expect(serviceOptions(NOTHING, KEYS[0]).map(({ value }) => value)).toEqual([KEYS[0]])
    expect(serviceOptions(NOTHING, null)).toEqual([])
    // Nothing that isn't a key is added
    expect(serviceOptions(read(CALENDAR), 'sunday-school')).toHaveLength(4)
  })
})

describe('what a row’s pick says under it', () => {
  const rowsFor = (keys: (string | null)[], weekly: WeeklyServices) =>
    resolvePickedRows(keys, weekly)

  it('is nothing when the calendar has it as picked', () => {
    for (const row of rowsFor(KEYS, read(CALENDAR))) {
      expect(serviceProblem(row)).toBeUndefined()
      expect(serviceWarnings(row, read(CALENDAR))).toEqual([])
    }
  })

  it('warns that the calendar calls it something else now, which the page shows', () => {
    const weekly = read([SCHOOL, LORDS_DAY, EVENING, WEDNESDAY])
    const [, morning] = rowsFor(KEYS, weekly)
    expect(morning.status).toBe('followed')
    expect(serviceProblem(morning)).toBeUndefined()
    expect(serviceWarnings(morning, weekly).map(plain)).toEqual([
      'On the calendar this is now Lord’s Day Worship · Sun 11:00 am, which the page shows. ' +
        'Saving keeps it that way.',
    ])
    // A new time, under the same title
    const moved = read([SCHOOL, MORNING, service('Evening Worship', 0, '17:00'), WEDNESDAY])
    expect(plain(serviceWarnings(rowsFor(KEYS, moved)[2], moved)[0])).toBe(
      'On the calendar this is now Evening Worship · Sun 5:00 pm, which the page shows. Saving ' +
        'keeps it that way.',
    )
  })

  it('warns when the list is the copy the website saved, saying when it read it', () => {
    expect(serviceWarnings(rowsFor(KEYS, SAVED)[0], SAVED).map(plain)).toEqual([
      'The website can’t read the church’s Google Calendar right now. This list is what it read ' +
        'on Friday, December 18, 2026 at 3:05 pm.',
    ])
    // In Coloma's time: 3:05 pm on Friday is 20:05 UTC in December
    expect(readOn('2026-12-18T20:05:00.000Z')).toBe('Friday, December 18, 2026 at 3:05\u00a0pm')
    expect(savedCopyWarning(undefined)).toBe(
      'The website can’t read the church’s Google Calendar right now. This list is what it read ' +
        'last.',
    )
  })

  it('warns when the website has never read the calendar, and keeps the row’s pick', () => {
    const [row] = rowsFor([KEYS[0]], NOTHING)
    expect(row.status).toBe('unread')
    expect(serviceProblem(row)).toBeUndefined()
    expect(serviceWarnings(row, NOTHING)).toEqual([NEVER_READ_WARNING])
    expect(NEVER_READ_WARNING).toBe(
      'The website hasn’t read the church’s Google Calendar yet, so this list is empty. Your ' +
        'choice is kept.',
    )
  })

  it('names what would stop the page being published: none picked, gone, or picked twice', () => {
    const weekly = read([SCHOOL, MORNING, WEDNESDAY])
    const rows = rowsFor([KEYS[0], null, KEYS[2], KEYS[0]], weekly)
    expect(rows.map(({ status }) => status)).toEqual(['found', 'unpicked', 'gone', 'repeat'])
    expect(rows.map(serviceProblem).map(plain)).toEqual([
      '',
      'Pick the service this row is about, from the church’s Google Calendar.',
      'This service is no longer on the church’s Google Calendar, so the page leaves this row ' +
        'out. Pick another, or delete the row.',
      'Another row already shows Sunday School · Sun 9:45 am. Pick a different service, or ' +
        'delete this row.',
    ])
    expect(SERVICE_ERRORS.none).toBe(plain(serviceProblem(rows[1])))
  })
})

describe('a row’s label', () => {
  const labels = (keys: (string | null)[], weekly: WeeklyServices) =>
    resolvePickedRows(keys, weekly).map((row, index) => plain(serviceRowLabel(row, index + 1)))

  it('reads as the page shows the row, with its title, day and time from the calendar', () => {
    expect(labels(KEYS, read(CALENDAR))).toEqual([
      'Sunday School · Sun 9:45 am',
      'Morning Worship · Sun 11:00 am',
      'Evening Worship · Sun 6:00 pm',
      'Bible Study and Prayer Meeting · Wed 6:30 pm',
    ])
    // Renamed on the calendar: the new title, as the page shows it
    expect(labels([KEYS[1]], read([LORDS_DAY]))).toEqual(['Lord’s Day Worship · Sun 11:00 am'])
  })

  it('says what to do when the row has no service the page can show', () => {
    expect(labels([KEYS[0], null, KEYS[2], KEYS[0]], read([SCHOOL, MORNING]))).toEqual([
      'Sunday School · Sun 9:45 am',
      'Service 2: pick its service',
      'Evening Worship: no longer on the calendar, pick its service',
      'Sunday School · Sun 9:45 am: another row already shows it, pick a different service',
    ])
  })

  it('is the title the row stored while nothing has been read, as the page shows it then', () => {
    expect(labels([KEYS[1], null], NOTHING)).toEqual(['Morning Worship', 'Service 2'])
  })
})

describe('a row’s service when comparing versions', () => {
  it('is named from what the version stored, without asking the calendar', () => {
    expect(plain(pickedText(KEYS[3]))).toBe('Bible Study and Prayer Meeting · Wed 6:30 pm')
    expect(pickedText(key({ title: 'Youth Group', weekday: null, time: null }))).toBe('Youth Group')
    expect(plain(pickedText(key({ title: 'Retreat', weekday: 6, time: null })))).toBe(
      'Retreat · Sat, all day',
    )
    for (const value of [null, undefined, '', 'sunday-school', 42]) {
      expect(pickedText(value), String(value)).toBe('')
    }
  })
})

/** A row of the form: its service, by key */
const setForm = (keys: (string | null)[], path: string, showError = false) => {
  form.fields = {
    services: { rows: keys.map(() => ({})), value: keys.length },
    ...Object.fromEntries(keys.map((value, i) => [`services.${i}.calendarService`, { value }])),
  }
  form.path = path
  form.showError = showError
}

const field = {
  name: 'calendarService',
  label: 'Service',
  admin: { description: SERVICE_PICKER_HELP },
}

/** The words in a piece of markup, as a screen reader would read them */
const words = (html: string | undefined) =>
  plain(
    (html ?? '')
      .replace(/<[^>]*>/g, '')
      .replace(/&#x27;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, '&'),
  )

const select = (weekly: WeeklyServices) => {
  const html = renderToStaticMarkup(
    createElement(CalendarServiceSelect, { field, path: form.path, weekly } as never),
  )
  return {
    options: [...html.matchAll(/<li>(.*?)<\/li>/g)].map(([, option]) => words(option)),
    // FieldWarning's live region, which is always there
    warning: words(/role="status">(.*?)<\/div>/.exec(html)?.[1]),
    help: words(/<p class="help">(.*?)<\/p>/.exec(html)?.[1]),
    placeholder: words(/<span class="placeholder">(.*?)<\/span>/.exec(html)?.[1]),
    required: /data-required="(\w+)"/.exec(html)?.[1],
  }
}

describe('the service picker in the form', () => {
  it('lists the calendar’s services, with its help, and warns of nothing when all is well', () => {
    setForm(KEYS, 'services.1.calendarService')
    expect(select(read(CALENDAR))).toEqual({
      options: [
        'Sunday School · Sun 9:45 am',
        'Morning Worship · Sun 11:00 am',
        'Evening Worship · Sun 6:00 pm',
        'Bible Study and Prayer Meeting · Wed 6:30 pm',
      ],
      warning: '',
      help: 'From the church’s Google Calendar. To change its name, day or time, change the event there.',
      placeholder: 'Pick a service',
      required: 'true',
    })
  })

  it('warns of a pick another row already has as soon as it’s made, until a publish shows it', () => {
    setForm([KEYS[0], KEYS[0]], 'services.1.calendarService')
    expect(select(read(CALENDAR)).warning).toBe(
      'Another row already shows Sunday School · Sun 9:45 am. Pick a different service, or ' +
        'delete this row.',
    )
    // The first row is the one the page shows
    setForm([KEYS[0], KEYS[0]], 'services.0.calendarService')
    expect(select(read(CALENDAR)).warning).toBe('')
    // Once a publish has shown the error on the field, it isn't said twice
    setForm([KEYS[0], KEYS[0]], 'services.1.calendarService', true)
    expect(select(read(CALENDAR)).warning).toBe('')
  })

  it('says what the calendar calls the service now, and where an old list came from', () => {
    setForm(KEYS, 'services.1.calendarService')
    const renamed = select({ ...SAVED, services: [SCHOOL, LORDS_DAY, EVENING, WEDNESDAY] })
    expect(renamed.options.at(-1)).toBe('Morning Worship · Sun 11:00 am')
    expect(renamed.warning).toBe(
      `${plain(followedWarning(LORDS_DAY))} ${plain(savedCopyWarning(SAVED.savedAt))}`,
    )
  })

  it('keeps the row’s pick while nothing has been read, and asks for none', () => {
    setForm([KEYS[1], null], 'services.1.calendarService')
    expect(select(NOTHING)).toMatchObject({
      options: [],
      warning: NEVER_READ_WARNING,
      required: 'false',
    })
    setForm([KEYS[1], null], 'services.0.calendarService')
    expect(select(NOTHING).options).toEqual(['Morning Worship · Sun 11:00 am'])
  })

  it('labels each row as the page shows it, following the picks', () => {
    const label = (weekly: WeeklyServices) =>
      words(renderToStaticMarkup(createElement(ServiceRowLabel, { weekly })))
    setForm(KEYS, 'services.1.calendarService')
    expect(label(read([SCHOOL, LORDS_DAY, EVENING, WEDNESDAY]))).toBe(
      'Lord’s Day Worship · Sun 11:00 am',
    )
    setForm([KEYS[0], null], 'services.1.calendarService')
    expect(label(read(CALENDAR))).toBe('Service 2: pick its service')
  })
})

/** A request of its own: each reads the calendar once */
const req = () => ({ payload: { logger: { error: vi.fn() } } }) as unknown as PayloadRequest
const rowsOf = (keys: (string | null)[]) =>
  keys.map((calendarService, i) => ({ id: `row-${i}`, calendarService }))

/** What publishing says of row `index`, as Payload checks it on a save */
const check = async (keys: (string | null)[], index: number) => {
  const services = rowsOf(keys)
  return validateCalendarService(keys[index], {
    data: { services },
    path: ['services', String(index), 'calendarService'],
    req: req(),
    siblingData: { ...services[index] },
  } as never)
}

describe('publishing the About page', () => {
  beforeEach(() => {
    calendar.read = async () => read([SCHOOL, MORNING, WEDNESDAY])
  })

  it('needs every row to have a service the calendar has, each once', async () => {
    const keys = [KEYS[0], null, KEYS[2], KEYS[0], KEYS[1]]
    expect(await Promise.all(keys.map((_, i) => check(keys, i)))).toEqual([
      true,
      SERVICE_ERRORS.none,
      SERVICE_ERRORS.gone,
      SERVICE_ERRORS.repeat('Sunday School\u00a0·\u00a0Sun\u00a09:45\u00a0am'),
      true,
    ])
  })

  it('finds the row while the form is open, by the row itself or its id', async () => {
    const services = rowsOf([KEYS[0], KEYS[0]])
    const args = { data: { services }, req: req() } as const
    expect(
      await validateCalendarService(KEYS[0], { ...args, siblingData: services[1] } as never),
    ).toBe(SERVICE_ERRORS.repeat('Sunday School\u00a0·\u00a0Sun\u00a09:45\u00a0am'))
    expect(
      await validateCalendarService(KEYS[0], {
        ...args,
        siblingData: { ...services[0] },
      } as never),
    ).toBe(true)
    // A row it can't place is checked on its own
    expect(
      await validateCalendarService(KEYS[2], { data: {}, req: req(), siblingData: {} } as never),
    ).toBe(SERVICE_ERRORS.gone)
  })

  it('passes every row while nothing has been read from the calendar, or can be', async () => {
    calendar.read = async () => NOTHING
    expect(await check([null, KEYS[2]], 0)).toBe(true)
    expect(await check([null, KEYS[2]], 1)).toBe(true)
    calendar.read = async () => {
      throw new Error('database down')
    }
    expect(await check([null], 0)).toBe(true)
  })

  it('reads the calendar once for every row of one save', async () => {
    const reads = vi.fn(async () => read(CALENDAR))
    calendar.read = reads
    const one = req()
    const services = rowsOf(KEYS)
    for (const [index, row] of services.entries()) {
      await validateCalendarService(row.calendarService, {
        data: { services },
        path: ['services', String(index), 'calendarService'],
        req: one,
        siblingData: row,
      } as never)
    }
    await followCalendarServices({ req: one, value: services } as never)
    expect(reads).toHaveBeenCalledTimes(1)
  })
})

describe('saving the About page', () => {
  const follow = async (keys: (string | null)[]) =>
    (
      (await followCalendarServices({ req: req(), value: rowsOf(keys) } as never)) as {
        calendarService: string | null
      }[]
    ).map(({ calendarService }) => calendarService)

  it('stores each row’s service as the calendar has it now, renamed or moved', async () => {
    const moved = service('Evening Worship', 0, '17:00')
    calendar.read = async () => read([SCHOOL, LORDS_DAY, moved, WEDNESDAY])
    expect(await follow(KEYS)).toEqual([KEYS[0], key(LORDS_DAY), key(moved), KEYS[3]])
  })

  it('moves a repeat along with the row it repeats, and leaves gone and empty rows be', async () => {
    calendar.read = async () => read([SCHOOL, LORDS_DAY])
    expect(await follow([KEYS[1], KEYS[1], KEYS[2], null])).toEqual([
      key(LORDS_DAY),
      key(LORDS_DAY),
      KEYS[2],
      null,
    ])
  })

  it('leaves the rows as they are when the calendar can’t be read', async () => {
    calendar.read = async () => NOTHING
    const rows = rowsOf(KEYS)
    expect(await followCalendarServices({ req: req(), value: rows } as never)).toBe(rows)
    calendar.read = async () => {
      throw new Error('database down')
    }
    expect(await followCalendarServices({ req: req(), value: rows } as never)).toBe(rows)
    // Nothing to follow when the save has no rows
    expect(await followCalendarServices({ req: req(), value: undefined } as never)).toBeUndefined()
  })
})

describe('About page > Services on a database', () => {
  let payload: Payload
  let stop: () => Promise<void>

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('about-service-picker'))
  })

  afterAll(async () => {
    await stop?.()
  })

  const services = (keys: (string | null)[]) =>
    ABOUT_DEFAULTS.services.slice(0, keys.length).map((row, i) => ({
      ...row,
      calendarService: keys[i],
    }))
  const publish = (keys: (string | null)[]) =>
    payload.updateGlobal({
      slug: 'about-page',
      data: { _status: 'published', services: services(keys) },
      context: { disableRevalidate: true },
    })
  const saved = async (draft = false) =>
    ((await payload.findGlobal({ slug: 'about-page', draft })) as AboutPageData).services?.map(
      (row) => row.calendarService,
    )

  it('publishes rows the calendar has, storing each as the calendar has it now', async () => {
    calendar.read = async () => read([SCHOOL, LORDS_DAY, EVENING, WEDNESDAY])
    await publish(KEYS)
    expect(await saved()).toEqual([KEYS[0], key(LORDS_DAY), KEYS[2], KEYS[3]])
  })

  it('won’t publish a row the calendar no longer has, saying which and what to do', async () => {
    calendar.read = async () => read([SCHOOL, MORNING, WEDNESDAY])
    const refused = await publish(KEYS).catch((error: unknown) => error)
    expect(refused).toMatchObject({
      data: {
        errors: [{ message: SERVICE_ERRORS.gone, path: 'services.2.calendarService' }],
      },
    })
    // A draft is kept as it is: the editor fixes it before publishing
    await payload.updateGlobal({
      slug: 'about-page',
      draft: true,
      data: { services: services(KEYS) },
      context: { disableRevalidate: true },
    })
    expect(await saved(true)).toEqual(KEYS)
  })

  it('publishes as it is when the website has never read the calendar', async () => {
    calendar.read = async () => NOTHING
    await publish([KEYS[0], null, KEYS[2]])
    expect(await saved()).toEqual([KEYS[0], null, KEYS[2]])
  })
})

/** Every description the admin shows in these fields, hidden fields left out */
function helpIn(fields: Field[], at: string): [string, string][] {
  return fields.flatMap((field): [string, string][] => {
    const named = 'name' in field && field.name ? `${at}.${field.name}` : at
    if (field.admin && 'hidden' in field.admin && field.admin.hidden) return []
    const own: [string, string][] =
      field.admin && 'description' in field.admin && typeof field.admin.description === 'string'
        ? [[named, field.admin.description]]
        : []
    if (field.type === 'tabs') {
      return field.tabs.flatMap((tab: Tab) => [
        ...(typeof tab.description === 'string'
          ? [[`${at}[${String(tab.label)}]`, tab.description] as [string, string]]
          : []),
        ...helpIn(tab.fields, 'name' in tab && tab.name ? `${at}.${tab.name}` : at),
      ])
    }
    if ('fields' in field) return [...own, ...helpIn(field.fields, named)]
    return own
  })
}

describe('the admin’s words about the service times', () => {
  const tabOf = (label: string) =>
    (AboutPage.fields[0] as { tabs: Tab[] }).tabs.find((tab) => tab.label === label)!

  it('say each About row picks its service from the calendar, which the pages follow', () => {
    expect(tabOf('Services').description).toBe(SERVICES_TAB_DESCRIPTION)
    expect(SERVICES_TAB_DESCRIPTION).toBe(
      'One row for each of the church’s services, with a photo, in the order people see them. ' +
        'Each row picks a weekly service from the church’s Google Calendar, and shows its name, ' +
        'day and time from there. The home page’s Service Times and the Contact page list these ' +
        'same services, in this order. To change a name or time, change the event in Google ' +
        'Calendar; the website follows within 15 minutes.',
    )
    const list = tabOf('Services').fields[0] as Field & { type: 'array' }
    expect(list.hooks?.beforeChange).toEqual([followCalendarServices])
    expect(list.fields[0]).toMatchObject({
      name: 'calendarService',
      label: 'Service',
      validate: validateCalendarService,
      admin: { description: SERVICE_PICKER_HELP },
    })
    expect(AboutPage.admin?.description).toMatch(
      /^What the About page says, with its photos\. The services’ names, days and times come from the church’s Google Calendar\. The church’s address and phone number at the bottom of the page come from Site settings\. /,
    )
  })

  it('say the home and Contact pages’ times come from the About page, in the same words', () => {
    const FROM_ABOUT =
      'The service times come from the About page’s Services, with their names and times from ' +
      'the church’s Google Calendar.'
    expect(HomePage.admin?.description).toContain(FROM_ABOUT)
    expect(ContactPage.admin?.description).toContain(FROM_ABOUT)
    const homeHelp = Object.fromEntries(helpIn(HomePage.fields, 'home'))
    expect(homeHelp['home[Top of the page]']).toBe(
      'The big photo at the top, with the heading and buttons. The service times beside them ' +
        'come from the About page’s Services, with their names and times from the church’s ' +
        'Google Calendar.',
    )
    expect(homeHelp['home[What to expect]']).toContain('the About page’s Morning Worship lines')
  })

  it('send an editor to the About page for a service in a Photo rows block', () => {
    const rows = PhotoRows.fields.find((f) => 'name' in f && f.name === 'rows')
    const detail =
      rows && 'fields' in rows ? rows.fields.find((f) => 'name' in f && f.name === 'detail') : null
    expect((detail?.admin as { description?: string }).description).toBe(
      'Optional. A short line under the heading, like a role. For a regular service, leave it ' +
        'empty and link to the About page’s Services, whose times follow the church’s Google ' +
        'Calendar.',
    )
  })

  it('never say the times come from Site settings any longer', () => {
    const help = [
      ...helpIn(AboutPage.fields, 'about'),
      ...helpIn(HomePage.fields, 'home'),
      ...helpIn(ContactPage.fields, 'contact'),
      ...helpIn(PhotoRows.fields, 'photoRows'),
      ['about', String(AboutPage.admin?.description)],
      ['home', String(HomePage.admin?.description)],
      ['contact', String(ContactPage.admin?.description)],
    ]
    expect(help.length).toBeGreaterThan(30)
    for (const [where, text] of help) {
      expect(text, where).not.toMatch(/\b(time|day)s?\b[^.]*\bSite settings/)
      expect(text, where).not.toMatch(/Sunday Morning Worship/)
    }
  })
})
