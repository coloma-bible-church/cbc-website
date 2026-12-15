import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ContactForm } from '@/ContactPage/components/ContactForm'
import { messageEmail } from '@/messages/email'
import {
  CHECK_FIELDS,
  checkMessage,
  linkCount,
  OFFLINE,
  readMessage,
  RESULTS,
  resultFromQuery,
  resultPath,
} from '@/messages/form'
import { checkFormToken, formToken } from '@/messages/token'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const TOKEN = '1765000000000.page-token'

const form = (props: Partial<Parameters<typeof ContactForm>[0]> = {}) =>
  render(createElement(ContactForm, { token: TOKEN, ...props }))

const field = (label: RegExp | string) => screen.getByLabelText(label) as HTMLInputElement
const status = () => screen.getByRole('status')

function fillIn({
  name = 'Ann Lee',
  email = 'ann@example.test',
  phone = '',
  message = 'Hello!',
} = {}) {
  fireEvent.change(field('Your name'), { target: { value: name } })
  fireEvent.change(field('Your email address'), { target: { value: email } })
  fireEvent.change(field('Phone number (optional)'), { target: { value: phone } })
  fireEvent.change(field('Your message'), { target: { value: message } })
}

const send = () => fireEvent.click(screen.getByRole('button', { name: 'Send message' }))

/** The endpoint, answering once with `body` */
function answer(body: unknown, status = 200) {
  const fetch = vi.fn(async () => Response.json(body, { status }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

describe('the contact form without JavaScript', () => {
  const html = () => {
    const container = document.createElement('div')
    container.innerHTML = renderToStaticMarkup(createElement(ContactForm, { token: TOKEN }))
    return container
  }

  it('posts to the endpoint as an ordinary form that the browser checks', () => {
    const page = html()
    const formElement = page.querySelector('form')!
    expect(formElement.getAttribute('action')).toBe('/api/contact')
    expect(formElement.getAttribute('method')).toBe('post')
    // The browser's own checks, until the form's JavaScript takes over
    expect(formElement.hasAttribute('novalidate')).toBe(false)
    const input = (name: string) => page.querySelector(`[name="${name}"]`)!
    expect(input('name').hasAttribute('required')).toBe(true)
    expect(input('email').getAttribute('type')).toBe('email')
    expect(input('email').hasAttribute('required')).toBe(true)
    expect(input('phone').hasAttribute('required')).toBe(false)
    expect(input('message').hasAttribute('required')).toBe(true)
    expect(input('message').getAttribute('maxlength')).toBe('5000')
    expect(input('token').getAttribute('value')).toBe(TOKEN)
  })

  it('has a hidden field only robots fill in: off the screen, out of the keyboard’s way', () => {
    const page = html()
    const trap = page.querySelector('[name="contact_hp_note"]')!
    expect(trap.getAttribute('tabindex')).toBe('-1')
    expect(trap.getAttribute('autocomplete')).toBe('off')
    expect(trap.closest('[aria-hidden="true"]')).not.toBeNull()
  })

  it('says how sending went when the browser comes back to the page', () => {
    form({ result: 'sent' })
    expect(status().textContent).toBe(RESULTS.sent)
    cleanup()
    form({ result: 'busy' })
    expect(status().textContent).toBe(RESULTS.busy)
    cleanup()
    form()
    expect(status().textContent).toBe('')
  })
})

describe('the contact form with JavaScript', () => {
  it('has a heading, labeled fields, the note on privacy, and an empty live region', () => {
    form()
    expect(screen.getByRole('heading', { level: 2, name: 'Send us a message' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Send us a message' })).toBeTruthy()
    for (const label of ['Your name', 'Your email address', 'Your message']) {
      expect(field(label).required, label).toBe(true)
    }
    expect(field('Phone number (optional)').required).toBe(false)
    expect(screen.getByText(/only to reply to you/)).toBeTruthy()
    expect(status().textContent).toBe('')
  })

  it('checks the fields itself, marking each problem beside its field', async () => {
    const fetch = answer({ ok: true })
    form()
    expect(document.querySelector('form')!.noValidate).toBe(true)
    fillIn({ name: '', email: 'not an address', message: ' ' })
    send()

    expect(fetch).not.toHaveBeenCalled()
    expect(status().textContent).toBe(CHECK_FIELDS)
    const name = field('Your name')
    expect(name.getAttribute('aria-invalid')).toBe('true')
    expect(document.getElementById(name.getAttribute('aria-describedby')!)?.textContent).toBe(
      'Enter your name.',
    )
    expect(field('Your email address').getAttribute('aria-invalid')).toBe('true')
    expect(field('Your message').getAttribute('aria-invalid')).toBe('true')
    expect(field('Phone number (optional)').hasAttribute('aria-invalid')).toBe(false)
    // The first field to fix has the focus
    expect(document.activeElement).toBe(name)

    // Changing a field takes its problem away
    fireEvent.change(name, { target: { value: 'Ann' } })
    expect(name.hasAttribute('aria-invalid')).toBe(false)
    expect(name.hasAttribute('aria-describedby')).toBe(false)
  })

  it('sends without leaving the page, then says so and empties the form', async () => {
    const fetch = answer({ ok: true, code: 'sent', message: RESULTS.sent })
    form()
    fillIn({ phone: '(269) 555-0100', message: 'Line one\nLine two' })
    send()

    await waitFor(() => expect(status().textContent).toBe(RESULTS.sent))
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/contact')
    expect(init.method).toBe('POST')
    expect(init.headers).toEqual({ Accept: 'application/json' })
    const body = new URLSearchParams(init.body as URLSearchParams)
    expect(Object.fromEntries(body)).toEqual({
      name: 'Ann Lee',
      email: 'ann@example.test',
      phone: '(269) 555-0100',
      message: 'Line one\nLine two',
      contact_hp_note: '',
      token: TOKEN,
    })
    expect(field('Your name').value).toBe('')
    expect(field('Your message').value).toBe('')
  })

  it('says “Sending…” while it sends, and sends once however often it’s pressed', async () => {
    let reply: (value: Response) => void = () => {}
    const fetch = vi.fn(() => new Promise<Response>((resolve) => (reply = resolve)))
    vi.stubGlobal('fetch', fetch)
    form()
    fillIn()
    send()
    const button = await screen.findByRole('button', { name: 'Sending…' })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(button)
    expect(fetch).toHaveBeenCalledTimes(1)
    reply(Response.json({ ok: true, code: 'sent' }))
    await screen.findByRole('button', { name: 'Send message' })
  })

  it('marks the fields the website turned away, keeping what was typed', async () => {
    answer({ ok: false, code: 'invalid', errors: { message: 'Include at most 3 links.' } }, 400)
    form()
    fillIn({ message: 'https://a.test' })
    send()
    await waitFor(() => expect(status().textContent).toBe(CHECK_FIELDS))
    const message = field('Your message')
    expect(message.getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText('Include at most 3 links.')).toBeTruthy()
    expect(message.value).toBe('https://a.test')
  })

  it('takes the new token it’s given, so sending again works', async () => {
    answer({ ok: false, code: 'expired', token: 'new-token' }, 400)
    const { container } = form()
    fillIn()
    send()
    await waitFor(() => expect(status().textContent).toBe(RESULTS.expired))
    expect(container.querySelector<HTMLInputElement>('[name="token"]')!.value).toBe('new-token')
    expect(field('Your name').value).toBe('Ann Lee')
  })

  it.each([
    [
      'too many messages',
      () => answer({ errors: [{ message: 'Too many attempts.' }] }, 429),
      RESULTS.busy,
    ],
    ['a failure', () => answer({ ok: false, code: 'failed' }, 500), RESULTS.failed],
    ['an answer that isn’t the endpoint’s', () => answer('<html>', 502), RESULTS.failed],
    [
      'no connection',
      () =>
        vi.stubGlobal(
          'fetch',
          vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
        ),
      OFFLINE,
    ],
  ])('says what to do after %s', async (_, respond, text) => {
    respond()
    form()
    fillIn()
    send()
    await waitFor(() => expect(status().textContent).toBe(text))
    expect(within(status()).getByTestId('contact-form-status')).toBeTruthy()
  })
})

describe('a message’s checks', () => {
  it('keeps each detail on one line, without invisible characters, and the message’s lines', () => {
    const fields: Record<string, string> = {
      name: '  Ann​  Lee\n',
      email: ' ann@example.test ',
      phone: '\t269 555 0100 ',
      message: '\r\nHello\r\nthere\u0007\tfriend  \n\n',
    }
    expect(readMessage((name) => fields[name])).toEqual({
      name: 'Ann Lee',
      email: 'ann@example.test',
      phone: '269 555 0100',
      message: 'Hello\nthere\tfriend',
    })
    expect(readMessage(() => undefined)).toEqual({ name: '', email: '', phone: '', message: '' })
  })

  it('counts a link once, however it’s written', () => {
    expect(linkCount('see https://www.example.test/a and www.example.test and http://x.test')).toBe(
      3,
    )
    expect(linkCount('Email me at ann@example.test')).toBe(0)
  })

  it('accepts a phone number written any usual way, but not words', () => {
    const ok = { name: 'Ann', email: 'ann@example.test', message: 'Hi' }
    for (const phone of [
      '',
      '(269) 555-0100',
      '269.555.0100',
      '+1 269 555 0100 ext. 12',
      '555-0100 (cell)',
    ]) {
      expect(checkMessage({ ...ok, phone }), phone).toEqual({})
    }
    expect(checkMessage({ ...ok, phone: 'evenings' }).phone).toMatch(/area code/)
  })
})

describe('the result in the page’s address', () => {
  it('round-trips, and ignores anything it doesn’t know', () => {
    expect(resultPath('sent')).toBe('/contact?sent=1#send-a-message')
    expect(resultPath('busy')).toBe('/contact?error=busy#send-a-message')
    expect(resultFromQuery({ sent: '1' })).toBe('sent')
    expect(resultFromQuery({ error: 'busy' })).toBe('busy')
    expect(resultFromQuery({ error: ['expired', 'busy'] })).toBe('expired')
    expect(resultFromQuery({ error: 'sent' })).toBeNull()
    expect(resultFromQuery({ error: '<script>' })).toBeNull()
    expect(resultFromQuery({ error: 'toString' })).toBeNull()
    expect(resultFromQuery({})).toBeNull()
  })
})

describe('the form’s token', () => {
  const SECRET = 'test-secret'
  const now = Date.UTC(2026, 11, 14, 12)

  it('is good from a few seconds after the page was made until a day after', () => {
    const token = formToken(SECRET, now)
    expect(checkFormToken(token, SECRET, now)).toBe('early')
    expect(checkFormToken(token, SECRET, now + 2_999)).toBe('early')
    expect(checkFormToken(token, SECRET, now + 3_000)).toBe('ok')
    expect(checkFormToken(token, SECRET, now + 24 * 60 * 60 * 1000)).toBe('ok')
    expect(checkFormToken(token, SECRET, now + 24 * 60 * 60 * 1000 + 1)).toBe('expired')
  })

  it('can’t be made up or changed without the secret', () => {
    const token = formToken(SECRET, now)
    const [time, signature] = token.split('.')
    expect(checkFormToken(token, 'another secret', now + 60_000)).toBe('invalid')
    expect(checkFormToken(`${Number(time) - 60_000}.${signature}`, SECRET, now + 60_000)).toBe(
      'invalid',
    )
    for (const bad of [undefined, 42, '', time, `${time}.`, `${time}.${signature}x`]) {
      expect(checkFormToken(bad, SECRET, now + 60_000), String(bad)).toBe('invalid')
    }
  })
})

describe('the email', () => {
  const message = {
    name: 'Ann "<Lee>"',
    email: 'ann@example.test',
    phone: '',
    message: '<img src=x onerror=alert(1)>\nSecond line & more',
  }

  it('says who wrote, what they wrote, and how to answer, escaping everything typed', () => {
    const { subject, text, html } = messageEmail(
      message,
      'https://site.test/admin/collections/messages/7',
    )
    expect(subject).toBe('Website message from Ann "<Lee>"')
    expect(text).toContain('Name: Ann "<Lee>"\nEmail: ann@example.test\n\n<img src=x')
    expect(text).not.toContain('Phone:')
    expect(text).toContain('https://site.test/admin/collections/messages/7')
    expect(html).not.toMatch(/<img|<Lee>/)
    expect(html).toContain('&#60;img src=x onerror=alert(1)&#62;<br>Second line &#38; more')
    expect(html).toContain('Ann &#34;&#60;Lee&#62;&#34;')
    expect(html).not.toContain('mailto:')
    expect(html).toContain('ann@example.test')
    expect(html).not.toContain('Phone')
  })

  it('includes the phone number when there is one', () => {
    const { text, html } = messageEmail({ ...message, phone: '(269) 555-0100' }, '/admin')
    expect(text).toContain('Phone: (269) 555-0100')
    expect(html).toContain('(269) 555-0100')
  })
})
