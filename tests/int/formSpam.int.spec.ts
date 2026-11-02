// @vitest-environment node
import type { Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { microsoftGraphAdapter, toGraphMessage } from '@/email/microsoftGraphAdapter'
import type { Form, User } from '@/payload-types'
import { startTestPayload } from '../helpers/testPayload'

let payload: Payload
let stop: () => Promise<void>
let admin: User
let form: Form

const asUser = (user: User | null) => ({ user, overrideAccess: false }) as const

const contactForm = (emails: NonNullable<Form['emails']>) => ({
  title: 'Contact',
  confirmationType: 'redirect' as const,
  redirect: { url: '/thanks' },
  emails,
})

// Payload's validation error, with the fields' own messages in its data
const invalid = (message: RegExp) => ({
  data: {
    errors: expect.arrayContaining([
      expect.objectContaining({ message: expect.stringMatching(message) }),
    ]),
  },
})

beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('formSpam'))
  admin = await payload.create({
    collection: 'users',
    data: { email: 'admin@example.test', name: 'Ada Admin', password: 'test-password-1' },
  })
  form = await payload.create({
    collection: 'forms',
    data: contactForm([{ emailTo: 'office@example.test', subject: 'New message' }]),
    ...asUser(admin),
  })
})

afterAll(async () => {
  await stop?.()
})

describe('form email recipients', () => {
  it('refuses recipients filled in from visitors’ answers', async () => {
    for (const field of ['emailTo', 'cc', 'bcc'] as const) {
      await expect(
        payload.create({
          collection: 'forms',
          data: contactForm([
            { emailTo: 'office@example.test', [field]: '{{email}}', subject: 'Thanks' },
          ]),
          ...asUser(admin),
        }),
      ).rejects.toMatchObject(invalid(/can't come from the form's answers/))
    }
  })

  it('refuses more addresses than an email can go to', async () => {
    await expect(
      payload.create({
        collection: 'forms',
        data: contactForm([
          {
            emailTo: 'a@example.test, b@example.test',
            cc: 'c@example.test; d@example.test',
            bcc: 'e@example.test, f@example.test',
            subject: 'New message',
          },
        ]),
        ...asUser(admin),
      }),
    ).rejects.toMatchObject(invalid(/at most 5 addresses/))
  })

  it('accepts fixed addresses, with the visitor as the reply-to', async () => {
    const saved = await payload.create({
      collection: 'forms',
      data: contactForm([
        {
          emailTo: 'Office <office@example.test>, pastor@example.test',
          cc: 'elders@example.test',
          replyTo: '{{email}}',
          subject: 'Message from {{name}}',
        },
      ]),
      ...asUser(admin),
    })
    expect(saved.emails?.[0]?.replyTo).toBe('{{email}}')
  })
})

describe('the Microsoft Graph adapter', () => {
  const ARGS = {
    defaultFromAddress: 'no-reply@example.org',
    defaultFromName: 'Church',
    defaultReplyTo: 'office@example.org',
  }

  it('refuses an email to more than 5 addresses, before calling Graph', async () => {
    const six = 'a@x.test, b@x.test; c@x.test, d@x.test, e@x.test, f@x.test'
    expect(() => toGraphMessage({ to: six }, ARGS)).toThrow('at most 5 addresses, not 6')
    expect(() =>
      toGraphMessage({ to: 'a@x.test', cc: 'b@x.test, c@x.test', bcc: 'd@x.test, e@x.test' }, ARGS),
    ).not.toThrow()

    const fetch = vi.spyOn(globalThis, 'fetch')
    const adapter = microsoftGraphAdapter(ARGS)({ payload })
    await expect(adapter.sendEmail({ to: six, subject: 'Hi', text: 'Hi' })).rejects.toThrow(
      'at most 5 addresses',
    )
    expect(fetch).not.toHaveBeenCalled()
    fetch.mockRestore()
  })
})

describe('public form submissions', () => {
  const submit = (submissionData: { field: string; value: unknown }[]) =>
    payload.create({
      collection: 'form-submissions',
      data: { form: form.id, submissionData } as never,
      ...asUser(null),
    })

  it('accepts an ordinary submission', async () => {
    const submission = await submit([
      { field: 'name', value: 'Ann' },
      { field: 'message', value: 'x'.repeat(10_000) },
    ])
    expect(submission.submissionData).toHaveLength(2)
  })

  it('refuses too many answers', async () => {
    const answers = Array.from({ length: 51 }, (_, i) => ({ field: `f${i}`, value: 'x' }))
    await expect(submit(answers)).rejects.toThrow('at most 50 answers')
  })

  it('refuses answers or field names that are too long', async () => {
    await expect(submit([{ field: 'message', value: 'x'.repeat(10_001) }])).rejects.toThrow(
      'An answer can be at most 10000 characters',
    )
    await expect(
      submit([{ field: 'message', value: { nested: 'x'.repeat(10_000) } }]),
    ).rejects.toThrow('An answer can be at most')
    await expect(submit([{ field: 'f'.repeat(101), value: 'x' }])).rejects.toThrow(
      'A field name can be at most 100 characters',
    )
  })
})
