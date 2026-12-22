// @vitest-environment node
import type { Field, Payload, TextField } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { LINK_ERROR, linkedPageSlug, missingPageWarning, validateSiteLink } from '@/fields/siteLink'
import { startTestPayload } from '../helpers/testPayload'

// Saving asks Next.js to refresh pages, and Next.js isn't running here
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

// Rich text as the editor saves it: paragraphs of words, some of them links
const words = (text: string) => ({
  type: 'text',
  version: 1,
  text,
  format: 0,
  detail: 0,
  mode: 'normal',
  style: '',
})
const element = (type: string, children: unknown[], extra: object = {}) => ({
  type,
  version: 1,
  children,
  direction: 'ltr',
  format: '',
  indent: 0,
  ...extra,
})
/** A link made in its form, or pasted in; an autolink is made as an address is typed */
const link = (url: string, text: string, type: 'link' | 'autolink' = 'link') =>
  element(type, [words(text)], { version: 3, fields: { linkType: 'custom', url, newTab: false } })
const richText = (...paragraphs: (string | object)[][]) => ({
  root: element(
    'root',
    paragraphs.map((children) =>
      element(
        'paragraph',
        children.map((child) => (typeof child === 'string' ? words(child) : child)),
      ),
    ),
  ),
})

/** A field by its name, wherever it is among these (in a tab, a row, a group) */
const fieldNamed = (fields: Field[], name: string): Field | undefined => {
  for (const field of fields) {
    if ('name' in field && field.name === name) return field
    const inside =
      field.type === 'tabs'
        ? fieldNamed(
            field.tabs.flatMap((tab) => tab.fields),
            name,
          )
        : 'fields' in field
          ? fieldNamed(field.fields, name)
          : undefined
    if (inside) return inside
  }
  return undefined
}

describe('the page an address names', () => {
  it('is the one part of an address on this website, without its ?, # or last /', () => {
    for (const address of [
      '/missions',
      ' /missions ',
      '/missions/',
      '/missions#trips',
      '/missions?from=menu',
      '/missions/#trips',
    ]) {
      expect(linkedPageSlug(address), address).toBe('missions')
    }
    // Decoded, as the page itself reads it
    expect(linkedPageSlug('/caf%C3%A9')).toBe('café')
    // The site's addresses are case-sensitive, so this is no page of the site's own
    expect(linkedPageSlug('/About')).toBe('About')
  })

  it('is none for the home page, the site’s own pages, files and anywhere else', () => {
    for (const address of [
      '',
      undefined,
      null,
      '/',
      '/#top',
      '/?q=1',
      '/about',
      '/about#beliefs',
      '/sermons',
      '/contact/',
      '/podcast.xml',
      '/sitemap.xml',
      '/missions/trips',
      '/sermons/grace-alone',
      '//example.org',
      'missions',
      'https://example.org/missions',
      'mailto:office@example.org',
      'tel:+12694683411',
      '/%',
    ]) {
      expect(linkedPageSlug(address), String(address)).toBeUndefined()
    }
  })

  it('is named in the warning when there’s no published page there', () => {
    expect(missingPageWarning('missions')).toBe(
      'There’s no published page at /missions, so this link would show “Page not found”. ' +
        'Publish the page first, or check the address.',
    )
  })
})

describe('links', () => {
  let payload: Payload
  let stop: () => Promise<void>

  const errorsOf = (promise: Promise<unknown>) =>
    promise.then(
      () => null,
      (err: { data?: { errors?: { message: string; path: string }[] } }) => err.data?.errors,
    )

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('link-fields'))
  })

  afterAll(async () => {
    await stop?.()
  })

  /** Publishes a page in Pages whose one Text section says this */
  const publishPage = (text: object) =>
    payload.create({
      collection: 'pages',
      data: {
        title: 'Missions',
        layout: [
          { blockType: 'pageHeading', size: 'short' },
          { blockType: 'text', text },
        ],
        _status: 'published',
      } as never,
    })

  type LinkFeature = {
    sanitizedServerFeatureProps?: { fields?: Field[] }
    clientFeatureProps?: { defaultLinkURL?: string }
  }

  /** A rich text field's links, as Payload put the editor together */
  const linkFeatureOf = (field: Field | undefined) => {
    const editor = (field as { editor?: { editorConfig?: unknown } } | undefined)?.editor
    const features = (editor?.editorConfig as { resolvedFeatureMap: Map<string, LinkFeature> })
      .resolvedFeatureMap
    return features.get('link')
  }

  /** A rich text field's link form */
  const linkForm = (field: Field | undefined) => {
    const fields = linkFeatureOf(field)?.sanitizedServerFeatureProps?.fields ?? []
    return (name: string) => fields.find((f) => 'name' in f && f.name === name) as TextField
  }

  /** A Pages Text section's rich text */
  const textSectionText = () => {
    const pages = payload.config.collections.find(({ slug }) => slug === 'pages')!
    const layout = fieldNamed(pages.fields, 'layout')
    const textBlock = (layout as { blocks: { slug: string; fields: Field[] }[] }).blocks.find(
      ({ slug }) => slug === 'text',
    )!
    return textBlock.fields[0]
  }

  /** A sermon's outline */
  const sermonOutline = () => {
    const sermons = payload.config.collections.find(({ slug }) => slug === 'sermons')!
    return fieldNamed(sermons.fields, 'outline')
  }

  it('in a Pages Text section go only where a button can, in a menu link’s fields', () => {
    const form = linkForm(textSectionText())
    expect(form('url')).toMatchObject({ label: 'Goes to', required: true })
    expect(form('url').validate).toBe(validateSiteLink)
    expect(form('url').admin?.components?.afterInput).toEqual([
      '@/fields/FieldWarning#MissingPageWarning',
    ])
    expect(form('url').admin?.description).toBe(
      '/about for a page on this website, https://… for another website, mailto:… for an email ' +
        'address or tel:… for a phone number.',
    )
    expect(form('text')).toMatchObject({ label: 'Words on the link', required: true })
    expect(form('newTab')).toMatchObject({ type: 'checkbox', label: 'Open in a new tab' })

    // Nothing else lost its link: a sermon's outline still has one, which takes any address
    const outline = linkForm(sermonOutline())
    expect(outline('url')).toMatchObject({ label: 'Goes to', required: true })
    expect(outline('url').validate).not.toBe(validateSiteLink)
    expect(outline('text')).toMatchObject({ label: 'Words on the link' })
  })

  it('open with “Goes to” empty, as a button’s does, not with Payload’s “https://”', () => {
    // Typing /about after "https://" would make "https:///about"
    expect(linkFeatureOf(textSectionText())?.clientFeatureProps?.defaultLinkURL).toBe('')
    expect(linkFeatureOf(sermonOutline())?.clientFeatureProps?.defaultLinkURL).toBe('')
  })

  it('in a Pages Text section are turned down when a button’s would be, saying which', async () => {
    const turnedDown = (words: string, where: string) => [
      expect.objectContaining({
        path: 'layout.1.text',
        message: `The link on the words “${words}” ${where}. ${LINK_ERROR}`,
      }),
    ]
    // Typed without its /
    expect(await errorsOf(publishPage(richText(['See ', link('about', 'our beliefs')])))).toEqual(
      turnedDown('our beliefs', 'goes to “about”'),
    )
    // Without https://, deep in a later paragraph
    expect(
      await errorsOf(
        publishPage(
          richText(['Welcome.'], ['Visit ', link('www.example.org', 'the mission board'), '.']),
        ),
      ),
    ).toEqual(turnedDown('the mission board', 'goes to “www.example.org”'))
    // Made as an http:// address was typed, and so never checked in a link's form
    expect(
      await errorsOf(
        publishPage(richText([link('http://example.org', 'http://example.org', 'autolink')])),
      ),
    ).toEqual(turnedDown('http://example.org', 'goes to “http://example.org”'))
    // Pasted in with no address at all
    expect(await errorsOf(publishPage(richText([link('', 'Give')])))).toEqual(
      turnedDown('Give', 'goes nowhere'),
    )
  })

  it('in a Pages Text section go to a page here, another website, an email or a phone', async () => {
    const page = await publishPage(
      richText([
        link('/about#beliefs', 'what we believe'),
        link('https://example.org/missions', 'the mission board'),
        link('mailto:office@example.org', 'email'),
        link('tel:+12694683411', 'call'),
        link('https://www.example.org', 'www.example.org', 'autolink'),
      ]),
    )
    expect(page.id).toBeTruthy()
  })

  it('in a sermon’s outline keep the address they came from the old site with', async () => {
    const sermon = await payload.create({
      collection: 'sermons',
      data: {
        title: 'Grace Alone',
        date: '2026-12-06T16:00:00Z',
        service: 'morning',
        outline: richText(['Notes: ', link('notes.htm', 'the handout')]),
        _status: 'published',
      } as never,
      context: { disableRevalidate: true },
    })
    expect(JSON.stringify(sermon.outline)).toContain('"url":"notes.htm"')
  })

  it('in the menu have short words and go only where a button can', async () => {
    const save = (label: string, url: string) =>
      errorsOf(
        payload.updateGlobal({
          slug: 'header',
          data: { navItems: [{ link: { label, url } }] },
        }),
      )
    expect(await save('Our Missionaries Abroad', '/missions')).toEqual([
      expect.objectContaining({ path: 'navItems.0.link.label' }),
    ])
    expect(await save('Missions', 'missions')).toEqual([
      expect.objectContaining({ path: 'navItems.0.link.url', message: LINK_ERROR }),
    ])
    expect(await save('Missionaries Abroad', '/missions')).toBeNull()
  })
})
