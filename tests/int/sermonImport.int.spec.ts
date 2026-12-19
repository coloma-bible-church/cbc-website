// @vitest-environment node
import { editorConfigFactory } from '@payloadcms/richtext-lexical'
import { createRequire } from 'module'
import type { Payload, RichTextField } from 'payload'
import { getVersionsMax } from 'payload/shared'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { ACTIVITY_ACTOR } from '@/activity/context'
import { SKIP_DUPLICATE_CHECKS } from '@/collections/Sermons/hooks/preventDuplicates'
import { KEEP_SERMON_TIME } from '@/collections/Sermons/hooks/sermonTime'
import type { Sermon } from '@/payload-types'
import { formatPassage } from '@/sermons/bible'
import {
  audioHistory,
  audioUse,
  audioWarning,
  changedFields,
  checkAudioRecord,
  cleanText,
  existingSermonWrite,
  idRanges,
  importContext,
  isThrottled,
  keepsDeletedIds,
  mapPassage,
  mapPassages,
  mergeSeries,
  newSermon,
  outlineToLexical,
  planAudioDocs,
  planImport,
  planSlugs,
  recordingsInUse,
  redact,
  sermonDates,
  serviceFor,
  seriesKey,
  sermonUpdate,
  SERIES_RENAMES,
  SKIP_LEGACY_IDS,
  tooManyCopiesFailed,
  VERSION_SELECT,
  versionIsBehind,
  type AudioHistory,
  type AudioUse,
  type CmsAudio,
  type CmsExport,
  type CmsPassage,
  type CmsSermon,
  type ImportOptions,
  type LatestVersion,
  type PlannedSermon,
  type SavedSermon,
  type SermonData,
  type SermonVersion,
  type SermonWrite,
} from '@/sermons/importMapping'
import { sermonSlug } from '@/sermons/services'
import { startTestPayload } from '../helpers/testPayload'

const passage = (book: string, sc = '', sv = '', ec = '', ev = ''): CmsPassage => ({
  book,
  start: { chapter: sc, verse: sv },
  end: { chapter: ec, verse: ev },
})

// Real records from the old site's export, with their audio records' file names
const DETAILS: Record<string, CmsSermon> = {
  '15': {
    title: 'The Submissive Wife',
    date: '2013-09-08',
    description:
      'Believing wives are to submit to the leadership of their husbands, even as the church submits to Christ.',
    passages: [passage('Ephesians', '5', '22', '5', '24')],
    speaker: '',
    topic: 'Spirit Filled Family Life',
    series: 'Family Life Controlled by the Spirit',
    audioId: '45',
    tags: '',
    content:
      '<p>I.  Every wife is to be in <em>submission</em> to her <em>own</em> husband.  (Eph. 5:22-24)</p>\n<p>     A.  The wife is commanded to submit to her husband.</p>\n<p>          1.  The wife is to submit to her husband as to the Lord.</p>',
  },
  '22': {
    title: 'Presenting the Character and Cause of Christ',
    date: '2014-01-26',
    description:
      'Worship of Jesus is appropriate, for He is God and is glorious in both pre-incarnate and incarnate state.',
    passages: [passage('1 John', '', '2', '1', '2')],
    speaker: '',
    series: 'True Knowledge; True Assurance',
    audioId: '54',
    content:
      '<p>Worship and service toward Christ will only come when He is the passion of your life.</p>\n<p><strong>I.  The incarnation of Christ.  (1 John 1:2a, c)</strong></p>',
  },
  '37': {
    title: 'The Need for Holiness',
    date: '2014-03-09',
    description: 'The Need for Holyness',
    passages: [passage('1 Peter', '13')],
    speaker: '',
    series: '',
    audioId: '69',
    content: '',
  },
  '244': {
    title: 'Fixed on a Divine Foundation',
    date: '2016-09-04',
    description: 'Nothing stands for very long, lest it stand upon a firm foundation.',
    passages: [passage('2 John', '', '1', '', '3')],
    speaker: '',
    series: 'True Knowledge; True Assurance',
    audioId: '275',
    content: '',
  },
  '388': {
    title: 'Main Themes of Acts',
    date: '2018-08-19',
    description: '',
    passages: [passage('Acts')],
    speaker: '',
    series: 'Book of Acts',
    audioId: '440',
    content: '',
  },
  '501': {
    title: 'Galatians 5',
    date: '2020-10-18',
    description: '',
    passages: [passage('Genesis')],
    speaker: 'Mike Sortwell',
    series: '',
    audioId: '598',
    content: '',
  },
  '503': {
    title: 'Galatians 5',
    date: '2020-10-18',
    description: 'Sunday Evening Series',
    passages: [passage('Genesis')],
    speaker: 'Mike Sortwell',
    series: '',
    audioId: '597',
    content: '',
  },
  '509': {
    title: 'Galatians 5 cont.',
    date: '2019-12-29',
    description: '',
    passages: [passage('Genesis')],
    speaker: 'Mike Sortwell',
    series: '',
    audioId: '604',
    content: '',
  },
  '510': {
    title: 'Galatians 5 Cont.',
    date: '2020-11-29',
    description: '',
    passages: [passage('Genesis')],
    speaker: 'Mike Sortwell',
    series: '',
    audioId: '604',
    content: '',
  },
  '666': {
    title: 'Wednesday Evening Teaching',
    date: '2023-08-02',
    description: '',
    passages: [passage('Genesis')],
    speaker: 'William Brown',
    series: '',
    audioId: '782',
    content: '',
  },
  '751': {
    title: 'Raised to Life, Reconciled to God',
    date: '2024-04-28',
    description: '',
    passages: [passage('Ephesians', '2', '1', '1', '22')],
    speaker: 'William Brown',
    series: 'Ephesians',
    audioId: '870',
    content: '',
  },
  '795': {
    title: 'Greater Expectations',
    date: '2024-11-03',
    description: '',
    passages: [passage('Acts', '1', '1', '1', '11')],
    speaker: 'William Brown',
    series: 'Acts',
    audioId: '918',
    content: '',
  },
  // Its audio record (1014) is a PDF of the notes: it wasn't recorded
  '868': {
    title: 'Love Covers a Multitude of Sins',
    date: '2025-08-03',
    description: 'Unfortunately, this sermon was not recorded. Sermon notes are attached.',
    passages: [passage('James', '5', '13', '5', '20')],
    speaker: 'William Brown',
    series: 'Light, Love, and Grace: Dealing with Sin in the Life of the Church',
    audioId: '1014',
    content: '',
  },
  '999': {
    title: '10-18-26 Sunday School',
    date: '2026-10-17',
    description: '',
    passages: [passage('Genesis')],
    speaker: 'William Brown',
    series: '',
    audioId: '1193',
    content: '',
  },
}

const EXPORT: CmsExport = {
  exportedAt: '2026-10-28T01:47:49.400Z',
  // The old site lists 15 twice, and 37 without a status
  list: [
    ...Object.keys(DETAILS)
      .filter((id) => id !== '37')
      .map((id) => ({ id, status: 'Published' })),
    { id: '15', status: 'Published' },
    { id: '37' },
  ],
  details: DETAILS,
}

// The overrides in importMapping.ts are for editors to fill in; the tests don't depend on them
const NO_OVERRIDES: ImportOptions = {
  seriesRenames: {},
  audioOverrides: {},
  serviceOverrides: {},
  skipLegacyIds: [],
}

const AUDIO: Record<string, CmsAudio> = {
  '45': { fileName: '2013-9-8-p-m.mp3' },
  '54': { fileName: '2014-1-26-a-m.mp3' },
  '69': { fileName: '2014-3-9-p-m.mp3' },
  '275': { fileName: '2016-9-4-a-m.mp3' },
  '440': { fileName: '2018-8-19-p-m.mp3' },
  '597': { fileName: '10-18-2020-p-m.mp3' },
  '598': { fileName: '10-18-2020-a-m.mp3' },
  '604': { fileName: '11-29-2020-a-m.mp3' },
  '782': { fileName: '8-2-23-wed.mp3' },
  '870': { fileName: '4-28-24-p-m.mp3' },
  '918': { fileName: '11-3-24-a-m.mp3' },
  '1014': { fileName: '03-love-covers-a-multitude-of-sins.pdf' },
  '1193': { fileName: '10-18-26-sunday-school.mp3' },
}

const label = (p: CmsPassage) => {
  const { passage: mapped } = mapPassage(p)
  return mapped && formatPassage(mapped)
}

describe('passages', () => {
  it('maps book names to codes and strings to numbers', () => {
    expect(mapPassage(passage('Ephesians', '5', '22', '5', '24'))).toEqual({
      passage: { book: 'Eph', startChapter: 5, startVerse: 22, endChapter: null, endVerse: 24 },
      problem: undefined,
    })
    expect(label(passage('Joshua', '16', '1', '17', '18'))).toBe('Joshua 16:1–17:18')
    expect(label(passage('Matthew', '5', '', '7', ''))).toBe('Matthew 5–7')
    expect(label(passage('Psalms', '143'))).toBe('Psalms 143')
    expect(label(passage('Colossians', '3', '12'))).toBe('Colossians 3:12')
  })

  it('keeps the whole verse of a half-verse reference', () => {
    expect(label(passage('1 Corinthians', '12', '27', '12', '31a'))).toBe('1 Corinthians 12:27–31')
    expect(label(passage('1 Corinthians', '12', '31b', '12', '31b'))).toBe('1 Corinthians 12:31')
    expect(label(passage('Malachi', '1', '2b', '1', '3a'))).toBe('Malachi 1:2–3')
  })

  it('places verses that have no chapter', () => {
    // One-chapter books only have chapter 1
    expect(label(passage('2 John', '', '1', '', '3'))).toBe('2 John 1:1–3')
    expect(label(passage('Philemon', '', '1', '', '25'))).toBe('Philemon 1:1–25')
    expect(label(passage('3 John', '1', '4', '', '8'))).toBe('3 John 1:4–8')
    // Elsewhere the end's chapter
    expect(label(passage('1 John', '', '2', '1', '2'))).toBe('1 John 1:2')
    expect(label(passage('1 Peter', '', '4', '1', '4'))).toBe('1 Peter 1:4')
    // An end verse without an end chapter stays in the start's chapter
    expect(label(passage('Acts', '16', '19', '', '40'))).toBe('Acts 16:19–40')
  })

  it('drops the parts that are wrong, and says why', () => {
    const noChapter = mapPassage(passage('1 Peter', '13'))
    expect(noChapter.passage).toEqual({ book: '1Pet' })
    expect(noChapter.problem).toMatch(/no chapter 13/)

    // A mistyped end chapter is read as the start's chapter
    const backwards = mapPassage(passage('Ephesians', '2', '1', '1', '22'))
    expect(formatPassage(backwards.passage!)).toBe('Ephesians 2:1–22')
    expect(backwards.problem).toMatch(/ends before it starts/)
    expect(label(passage('Acts', '2', '1', '1', ''))).toBe('Acts 2:1')
    expect(label(passage('John', '3', '16', '3', '10'))).toBe('John 3:16')

    const unknown = mapPassage(passage('Hezekiah', '3', '1'))
    expect(unknown.passage).toBeUndefined()
    expect(unknown.problem).toMatch(/unknown book/)

    const unreadable = mapPassage(passage('John', '3', 'x16'))
    expect(formatPassage(unreadable.passage!)).toBe('John 3')
    expect(unreadable.problem).toMatch(/unreadable/)

    const verseOnly = mapPassage(passage('John', '', '16'))
    expect(verseOnly.passage).toEqual({ book: 'John' })
    expect(verseOnly.problem).toMatch(/without a chapter/)
  })

  it('treats a bare Genesis as the old CMS default, and other bare books as the whole book', () => {
    expect(mapPassage(passage('Genesis'))).toEqual({ placeholder: true })
    expect(mapPassage(passage('Genesis', '3'))).toMatchObject({ passage: { book: 'Gen' } })
    expect(mapPassage(passage('Acts'))).toEqual({ passage: { book: 'Acts' }, problem: undefined })
    expect(mapPassage(passage(''))).toEqual({})
  })

  it('drops duplicates and placeholders from a sermon’s list', () => {
    const { passages, problems, placeholder } = mapPassages([
      passage('Psalms', '51'),
      passage('Psalms', '32'),
      passage('Psalms', '51'),
      passage('Genesis'),
      passage(''),
    ])
    expect(passages.map(formatPassage)).toEqual(['Psalms 51', 'Psalms 32'])
    expect(problems).toEqual([])
    expect(placeholder).toBe(true)
  })
})

describe('services and dates', () => {
  it('reads the service from the file name or the title', () => {
    for (const [fileName, title, service] of [
      ['9-6-26-a-m.mp3', 'Worth the Wait', 'morning'],
      ['2014-3-30-early-a-m.mp3', 'Firstfruits', 'morning'],
      ['august-14-2022-morning.mp3', 'Matthew 6:9', 'morning'],
      ['9-6-26-p-m.mp3', 'We Will Sing in that Day', 'evening'],
      ['10-18-26-sunday-school.mp3', '10-18-26 Sunday School', 'sunday-school'],
      ['10-4-26-sundayschool.mp3', 'Sunday School 10/4/26', 'sunday-school'],
      ['2-8-26-ss-m-p-3.mp3', 'The Confession of Sin that Pleases God', 'sunday-school'],
      ['genesis-3-20-4-26.m4a', '8/9 Sunday School', 'sunday-school'],
      // Nothing says, so planImport guesses
      ['t001_20181223.mp3', 'God With Us', undefined],
      ['the-booth-of-david-and-the-remnant-of-mankind.m4a', 'The Booth of David', undefined],
      ['class-notes.mp3', 'Bible Class', undefined],
      [undefined, 'The Model Prayer Part 1', undefined],
    ] as const) {
      expect(serviceFor(fileName, title), fileName).toBe(service)
    }
  })

  it('dates sermons at their service time in Michigan, a minute apart when they share one', () => {
    const dates = sermonDates([
      { legacyId: 15, day: '2013-09-08', service: 'evening' },
      { legacyId: 22, day: '2014-01-26', service: 'morning' },
      { legacyId: 402, day: '2018-12-23', service: 'morning' },
      { legacyId: 401, day: '2018-12-23', service: 'morning' },
      { legacyId: 999, day: '2026-10-18', service: 'sunday-school' },
    ])
    expect(dates.get(15)).toBe('2013-09-08T22:00:00.000Z') // 18:00 EDT
    expect(dates.get(22)).toBe('2014-01-26T16:00:00.000Z') // 11:00 EST
    expect(dates.get(401)).toBe('2018-12-23T16:00:00.000Z')
    expect(dates.get(402)).toBe('2018-12-23T16:01:00.000Z')
    expect(dates.get(999)).toBe('2026-10-18T13:45:00.000Z') // 09:45 EDT
  })
})

describe('slugs', () => {
  const morning = '2020-10-18T15:00:00.000Z'
  const evening = '2020-10-18T22:00:00.000Z'

  it('suffixes the later of two sermons that would share a slug', () => {
    const slugs = planSlugs([
      { legacyId: 503, date: evening, title: 'Galatians 5', service: 'evening' },
      { legacyId: 501, date: morning, title: 'Galatians 5', service: 'morning' },
    ])
    expect(slugs.get(501)).toBe('2020-10-18-galatians-5')
    expect(slugs.get(503)).toBe('2020-10-18-galatians-5-pm')
  })

  it('falls back to numbers, and avoids slugs other sermons have', () => {
    const slugs = planSlugs(
      [
        { legacyId: 1, date: morning, title: 'Galatians 5', service: 'morning' },
        { legacyId: 2, date: morning, title: 'Galatians 5', service: 'morning' },
        { legacyId: 3, date: morning, title: 'Galatians 5', service: 'sunday-school' },
      ],
      { taken: ['2020-10-18-galatians-5'] },
    )
    expect([...slugs.values()]).toEqual([
      '2020-10-18-galatians-5-am',
      '2020-10-18-galatians-5-2',
      '2020-10-18-galatians-5-3',
    ])
  })

  it('keeps the slugs of sermons imported before', () => {
    const slugs = planSlugs(
      [
        { legacyId: 501, date: morning, title: 'Galatians 5', service: 'morning' },
        { legacyId: 503, date: evening, title: 'Galatians 5', service: 'evening' },
      ],
      { imported: new Map([[503, '2020-10-18-galatians-5']]) },
    )
    expect(slugs.get(503)).toBe('2020-10-18-galatians-5')
    expect(slugs.get(501)).toBe('2020-10-18-galatians-5-am')
  })

  it('keeps suffixed slugs of long titles within the slug length', () => {
    const title =
      'Contextualization and the Dividing Line of Faith: Why the Gospel Is Never Merely Cultural'
    const slugs = planSlugs([
      { legacyId: 1, date: evening, title, service: 'evening' },
      { legacyId: 2, date: evening, title, service: 'evening' },
    ])
    const slug = slugs.get(2)!
    expect(slug).toMatch(/^2020-10-18-contextualization-.*-pm$/)
    expect(slug.length).toBeLessThanOrEqual(91)
  })
})

describe('series', () => {
  it('merges titles that differ only by a leading "The", case or punctuation', () => {
    expect(seriesKey('The Gospel of Luke')).toBe(seriesKey('gospel of  Luke'))
    expect(seriesKey('The Gospel of Luke')).not.toBe(seriesKey('Luke'))
    expect(seriesKey('True Knowledge; True Assurance')).toBe('true knowledge true assurance')

    const { seriesFor, merges } = mergeSeries([
      'The Gospel of Luke',
      'The  Gospel of Luke',
      'Gospel of Luke',
      'Light, Love, and Grace: Dealing with Sin in the Life of the Church',
      '',
      undefined,
    ])
    expect(seriesFor.get('Gospel of Luke')).toBe('The Gospel of Luke')
    expect(seriesFor.get('The Gospel of Luke')).toBe('The Gospel of Luke')
    expect(merges).toEqual([{ title: 'The Gospel of Luke', from: ['Gospel of Luke'] }])
  })

  it('keeps "Book of Acts" and "Acts" apart: they are two runs through Acts', () => {
    expect(seriesKey('Book of Acts')).not.toBe(seriesKey('Acts'))
    expect(SERIES_RENAMES).toEqual({})
    const { seriesFor, merges } = mergeSeries(['Acts', 'Acts', 'Book of Acts'])
    expect(seriesFor.get('Book of Acts')).toBe('Book of Acts')
    expect(seriesFor.get('Acts')).toBe('Acts')
    expect(merges).toEqual([])
  })

  it('can still merge or rename series through SERIES_RENAMES', () => {
    const { seriesFor, merges } = mergeSeries(['Acts', 'Book of Acts'], { 'Book of Acts': 'Acts' })
    expect(seriesFor.get('Book of Acts')).toBe('Acts')
    expect(merges).toEqual([{ title: 'Acts', from: ['Book of Acts'] }])
  })
})

describe('audio records', () => {
  it('accepts MP3 and M4A files with plain names', () => {
    expect(checkAudioRecord({ fileName: '2013-9-8-p-m.mp3' })).toEqual({
      fileName: '2013-9-8-p-m.mp3',
    })
    expect(checkAudioRecord({ fileName: 'matthew-1815-20.m4a' })).toEqual({
      fileName: 'matthew-1815-20.m4a',
    })
    expect(checkAudioRecord({ fileName: '03-love-covers-a-multitude-of-sins.pdf' })).toMatchObject({
      kind: 'not-audio',
    })
    expect(checkAudioRecord({ fileName: '../secret.mp3' })).toMatchObject({ kind: 'audio-missing' })
    expect(checkAudioRecord(undefined)).toMatchObject({ kind: 'audio-missing' })
  })
})

describe('planImport', () => {
  const plan = planImport(EXPORT, (id) => AUDIO[id], NO_OVERRIDES)
  const sermon = (id: number) => plan.sermons.find((s) => s.legacyId === id)!
  const warningsFor = (id: number) => plan.warnings.filter((w) => w.legacyId === id)

  it('maps every sermon once, oldest first', () => {
    expect(plan.sermons).toHaveLength(Object.keys(EXPORT.details).length)
    const dates = plan.sermons.map((s) => s.date)
    expect(dates).toEqual([...dates].sort())
    expect(sermon(15)).toMatchObject({
      title: 'The Submissive Wife',
      day: '2013-09-08',
      date: '2013-09-08T22:00:00.000Z',
      service: 'evening',
      published: true,
      speaker: undefined,
      series: 'Family Life Controlled by the Spirit',
      passages: [{ book: 'Eph', startChapter: 5, startVerse: 22, endVerse: 24 }],
      audio: '2013-9-8-p-m.mp3',
    })
    expect(sermon(751)).toMatchObject({ speaker: 'William Brown', series: 'Ephesians' })
    expect(sermon(37).description).toBe('The Need for Holyness')
    expect(sermon(501).description).toBeUndefined()
  })

  it('gives a recording two sermons share to the one preached on its date', () => {
    // 11-29-2020-a-m.mp3 is sermon 510's (2020-11-29), not 509's (2019-12-29)
    expect(plan.audio.get('11-29-2020-a-m.mp3')).toEqual({
      fileName: '11-29-2020-a-m.mp3',
      mimeType: 'audio/mpeg',
      legacyIds: [510],
    })
    expect(plan.audio.size).toBe(12)
    expect(sermon(509).audio).toBeUndefined()
    expect(warningsFor(509)).toContainEqual({
      kind: 'audio-date-mismatch',
      legacyId: 509,
      message:
        '11-29-2020-a-m.mp3 is dated 2020-11-29; imported without audio, which stays with sermon 510',
    })
    expect(plan.warnings.filter((w) => w.kind === 'shared-audio')).toEqual([])
  })

  it('doesn’t hand a recording AUDIO_OVERRIDES takes off its sermon to another', () => {
    // As the audio-removed warning advises, once an editor took it off 510
    for (const override of [null, '11-29-2020-replacement.mp3']) {
      const overridden = planImport(EXPORT, (id) => AUDIO[id], {
        ...NO_OVERRIDES,
        audioOverrides: { 510: override },
      })
      const find = (id: number) => overridden.sermons.find((s) => s.legacyId === id)!
      expect(find(510).audio).toBe(override ?? undefined)
      expect(find(509).audio).toBeUndefined()
      expect(overridden.audio.has('11-29-2020-a-m.mp3')).toBe(false)
      expect(overridden.warnings).toContainEqual({
        kind: 'audio-date-mismatch',
        legacyId: 509,
        message:
          '11-29-2020-a-m.mp3 is dated 2020-11-29; imported without audio, which stays with ' +
          `sermon 510 (given ${override ?? 'no recording'} by AUDIO_OVERRIDES)`,
      })
    }
    // Naming it for the other sermon gives it that one
    const moved = planImport(EXPORT, (id) => AUDIO[id], {
      ...NO_OVERRIDES,
      audioOverrides: { 509: '11-29-2020-a-m.mp3', 510: null },
    })
    expect(moved.audio.get('11-29-2020-a-m.mp3')?.legacyIds).toEqual([509])
    expect(moved.warnings.filter((w) => w.kind === 'audio-date-mismatch')).toEqual([])
    // An override doesn't need the old site's audio record to be readable
    const unreadable = planImport(
      EXPORT,
      (id) => {
        if (id === '604') throw new Error('unreadable record')
        return AUDIO[id]
      },
      { ...NO_OVERRIDES, audioOverrides: { 509: null, 510: null } },
    )
    expect(unreadable.audio.has('11-29-2020-a-m.mp3')).toBe(false)
  })

  it('imports a sermon whose audio record is a PDF without audio', () => {
    expect(sermon(868).audio).toBeUndefined()
    expect(warningsFor(868).map((w) => w.kind)).toEqual(['not-audio', 'service-guessed'])
  })

  it('keeps the old series names and flags what needs a look', () => {
    expect(sermon(388).series).toBe('Book of Acts')
    expect(sermon(795).series).toBe('Acts')
    expect(plan.seriesMerges).toEqual([])

    expect(sermon(666).service).toBe('other')
    expect(warningsFor(666).map((w) => w.kind)).toEqual([
      'placeholder-passage',
      'service-guessed',
      'not-sunday',
    ])
    expect(warningsFor(37).map((w) => w.kind)).toEqual(['passage', 'not-published'])
    expect(sermon(501).passages).toEqual([])
    expect(warningsFor(15)).toEqual([])
  })

  it('creates the sermons the old site didn’t publish as drafts', () => {
    expect(sermon(37).published).toBe(false)
    expect(warningsFor(37)).toContainEqual(
      expect.objectContaining({
        message: 'the old site lists it as "no status"; imported as a draft',
      }),
    )
    expect(plan.sermons.filter((s) => !s.published).map((s) => s.legacyId)).toEqual([37])

    const unlisted = planImport({ ...EXPORT, list: [] }, (id) => AUDIO[id], NO_OVERRIDES)
    expect(unlisted.sermons.every((s) => !s.published)).toBe(true)
  })

  it('dates a Sunday School class the old site put on the Saturday before on the Sunday', () => {
    expect(sermon(999)).toMatchObject({
      service: 'sunday-school',
      day: '2026-10-18',
      date: '2026-10-18T13:45:00.000Z',
    })
    expect(warningsFor(999).map((w) => w.kind)).toEqual(['placeholder-passage', 'moved-to-sunday'])
    expect(warningsFor(999)[1].message).toBe(
      'the old site dates it 2026-10-17, a Saturday; dated the Sunday after, 2026-10-18',
    )
  })

  it('cleans up whitespace in titles', () => {
    expect(cleanText('Heaven:  Who Will We Know There? ')).toBe('Heaven: Who Will We Know There?')
  })
})

describe('planImport with shared recordings and unclear services', () => {
  // More real sermons, by id: [date, title, recording]
  const SERMONS: Record<string, [string, string, string?]> = {
    '401': ['2018-12-23', 'God With Us', 't001_20181223.mp3'],
    '402': ['2018-12-23', 'Us With God', 't002_20181223.mp3'],
    '488': ['2020-08-23', 'Christ Cursed to Free us from the Law', '8-23-20-p-m.mp3'],
    '537': ['2021-05-16', 'The Sermon on the Mount Cont.', '5-16-2021-a-m.mp3'],
    '538': ['2021-05-16', 'Sunday Morning Sermon on the Mount', '5-16-2021-a-m.mp3'],
    '666': ['2023-08-02', 'Wednesday Evening Teaching', '8-2-23-wed.mp3'],
    '668': ['2023-08-06', 'God’s Will and Your Sanctification', '8-23-20-p-m.mp3'],
    '746': ['2024-03-29', 'Good Friday 2024', '3-29-24-good-friday.mp3'],
    '763': ['2024-07-03', 'The Blessing of Abraham and the Curse of the Cross', '6-30-24-a-m.mp3'],
    '768': ['2024-06-30', 'The Blessing of Abraham and the Curse of the Cross', '6-30-24-a-m.mp3'],
    '788': ['2024-10-20', 'Morning Sermon', '10-20-24-a-m.mp3'],
    '789': ['2024-10-20', 'Our Helmet, Our Sword', 'our-helmet-our-sword.m4a'],
    '862': ['2025-08-17', 'For Whom Much Has Been Forgiven', 'matthew-1815-20.m4a'],
    '867': ['2025-08-17', 'Children of Promise', 'galatians-421-31.m4a'],
    '911': ['2026-02-08', 'The Confession of Sin that Pleases God', '2-8-26-ss-m-p-3.mp3'],
    '964': ['2026-07-19', 'The Mountain and the Branch of the Lord', 'isaiah-2-4.m4a'],
    '965': ['2026-07-26', 'The Branch of the Lord', 'isaiah-2-4.m4a'],
    '973': ['2026-08-15', '8/16/26 Sunday School', '8-16-26-sunday-school.mp3'],
  }
  const data: CmsExport = {
    list: Object.keys(SERMONS).map((id) => ({ id, status: 'Published' })),
    details: Object.fromEntries(
      Object.entries(SERMONS).map(([id, [date, title, fileName]]) => [
        id,
        { date, title, audioId: fileName && id },
      ]),
    ),
  }
  const findAudio = (id: string) => ({ fileName: SERMONS[id]?.[2] })
  const planWith = (options: ImportOptions = {}) =>
    planImport(data, findAudio, { ...NO_OVERRIDES, ...options })
  const plan = planWith()
  const sermon = (id: number) => plan.sermons.find((s) => s.legacyId === id)!
  const kinds = (id: number) => plan.warnings.filter((w) => w.legacyId === id).map((w) => w.kind)

  it('gives a recording to the sermon on its date, and the others none', () => {
    expect(sermon(488).audio).toBe('8-23-20-p-m.mp3')
    expect(sermon(668).audio).toBeUndefined()
    expect(plan.warnings).toContainEqual({
      kind: 'audio-date-mismatch',
      legacyId: 668,
      message:
        '8-23-20-p-m.mp3 is dated 2020-08-23; imported without audio, which stays with sermon 488',
    })
    // A Wednesday entry of the Sunday before's sermon
    expect(sermon(768).audio).toBe('6-30-24-a-m.mp3')
    expect(sermon(763)).toMatchObject({ audio: undefined, service: 'other' })
    expect(kinds(488)).toEqual([])
  })

  it('leaves a recording shared when its name has no date, or several sermons match it', () => {
    expect(plan.audio.get('isaiah-2-4.m4a')?.legacyIds).toEqual([964, 965])
    expect(plan.audio.get('5-16-2021-a-m.mp3')?.legacyIds).toEqual([537, 538])
    expect(kinds(965)).toContain('shared-audio')
    expect(kinds(537)).toEqual(['same-service', 'shared-audio'])
  })

  it('lets AUDIO_OVERRIDES give or take a recording', () => {
    const overridden = planWith({
      audioOverrides: { 668: '8-23-20-p-m.mp3', 488: null, 965: 'not a file' },
    })
    const find = (id: number) => overridden.sermons.find((s) => s.legacyId === id)!
    expect(find(668).audio).toBe('8-23-20-p-m.mp3')
    expect(find(488).audio).toBeUndefined()
    expect(find(965).audio).toBeUndefined()
    expect(overridden.warnings).toContainEqual(
      expect.objectContaining({ kind: 'audio-missing', legacyId: 965 }),
    )
    // Only the recording no override touches is still decided by its date
    const mismatched = overridden.warnings.filter((w) => w.kind === 'audio-date-mismatch')
    expect(mismatched.map((w) => w.legacyId)).toEqual([763])

    // Taking one off the sermon preached on its date leaves the others without it too
    const takenOff = planWith({ audioOverrides: { 488: null, 768: null } })
    const sermonOf = (id: number) => takenOff.sermons.find((s) => s.legacyId === id)!
    expect([sermonOf(668).audio, sermonOf(763).audio]).toEqual([undefined, undefined])
    expect(takenOff.audio.has('8-23-20-p-m.mp3')).toBe(false)
    expect(takenOff.audio.has('6-30-24-a-m.mp3')).toBe(false)
  })

  it('keeps the service a recording’s name gives when AUDIO_OVERRIDES takes it off', () => {
    // As the import advises, once an editor took 8-23-20-p-m.mp3 off 488: still the evening service
    const takenOff = planWith({ audioOverrides: { 488: null, 668: null } })
    const find = (id: number) => takenOff.sermons.find((s) => s.legacyId === id)!
    expect(find(488)).toMatchObject({ audio: undefined, service: 'evening' })
    expect(find(488).date).toBe(sermon(488).date)
    expect(takenOff.warnings.filter((w) => w.legacyId === 488)).toEqual([])
    // A recording from another day says nothing about the sermon's own service, as without it
    expect(find(668)).toMatchObject({ service: sermon(668).service, date: sermon(668).date })
    expect(kinds(668)).toContain('service-guessed')
    expect(takenOff.warnings.filter((w) => w.legacyId === 668).map((w) => w.kind)).toContain(
      'service-guessed',
    )
  })

  it('reads Sunday School from a lone "ss" in the file name', () => {
    expect(sermon(911).service).toBe('sunday-school')
    expect(kinds(911)).toEqual([])
  })

  it('guesses the service when nothing says, and warns', () => {
    // The first of two unmarked sermons on a Sunday is the morning one, the second the evening
    expect(sermon(401).service).toBe('morning')
    expect(sermon(402).service).toBe('evening')
    expect(sermon(862).service).toBe('morning')
    expect(sermon(867).service).toBe('evening')
    // The day already has a morning recording
    expect(sermon(789).service).toBe('evening')
    // Weekdays: Wednesday teaching, Good Friday
    expect(sermon(666).service).toBe('other')
    expect(sermon(746).service).toBe('other')
    for (const id of [401, 402, 666, 746, 763, 789, 862, 867]) {
      expect(kinds(id), String(id)).toContain('service-guessed')
    }
    expect(plan.warnings).toContainEqual({
      kind: 'service-guessed',
      legacyId: 402,
      message: "guessed evening: neither the recording's name nor the title says which service",
    })
    expect(kinds(788)).toEqual([])
  })

  it('takes the service from SERVICE_OVERRIDES instead', () => {
    const overridden = planWith({ serviceOverrides: { 746: 'evening', 788: 'sunday-school' } })
    const find = (id: number) => overridden.sermons.find((s) => s.legacyId === id)!
    expect(find(746).service).toBe('evening')
    expect(find(788).service).toBe('sunday-school')
    // 789 is now the only morning sermon that day
    expect(find(789).service).toBe('morning')
    expect(overridden.warnings.filter((w) => w.legacyId === 746).map((w) => w.kind)).toEqual([
      'not-sunday',
    ])
  })

  it('warns when sermons share a day and service', () => {
    expect(plan.warnings).toContainEqual({
      kind: 'same-service',
      legacyId: 538,
      message: '2 sermons on 2021-05-16 at the morning service',
    })
    expect(plan.warnings.filter((w) => w.kind === 'same-service').map((w) => w.legacyId)).toEqual([
      537, 538,
    ])
  })

  it('moves a Saturday Sunday School class to the Sunday', () => {
    expect(sermon(973)).toMatchObject({ day: '2026-08-16', service: 'sunday-school' })
    expect(kinds(973)).toEqual(['moved-to-sunday'])
  })

  it('leaves out the sermons in SKIP_LEGACY_IDS, as if the old site didn’t have them', () => {
    expect(SKIP_LEGACY_IDS).toEqual([])
    // Editors deleted 538, the second entry of 537, and 488; 12345 was never in the export
    const skipping = planWith({ skipLegacyIds: [538, 488, 12345] })
    expect(skipping.skipped).toEqual([488, 538])
    const ids = skipping.sermons.map((s) => s.legacyId)
    expect(ids).toEqual(
      plan.sermons.map((s) => s.legacyId).filter((id) => id !== 538 && id !== 488),
    )
    expect(skipping.warnings.filter((w) => w.legacyId === 538 || w.legacyId === 488)).toEqual([])
    for (const { legacyIds } of skipping.audio.values()) {
      expect(legacyIds).not.toContain(538)
      expect(legacyIds).not.toContain(488)
    }

    // 537 has its service and its recording to itself, so nothing is left to settle
    expect(skipping.audio.get('5-16-2021-a-m.mp3')?.legacyIds).toEqual([537])
    expect(skipping.warnings.filter((w) => w.legacyId === 537)).toEqual([])
    expect(skipping.sermons.find((s) => s.legacyId === 537)?.date).toBe(sermon(537).date)

    // A recording stays with the sermon preached on its date even when that one's left out
    expect(skipping.sermons.find((s) => s.legacyId === 668)?.audio).toBeUndefined()
    expect(skipping.audio.has('8-23-20-p-m.mp3')).toBe(false)
    expect(skipping.warnings).toContainEqual({
      kind: 'audio-date-mismatch',
      legacyId: 668,
      message:
        '8-23-20-p-m.mp3 is dated 2020-08-23; imported without audio, which stays with sermon ' +
        '488 (in SKIP_LEGACY_IDS)',
    })
  })

  it('lists ids as short ranges', () => {
    expect(idRanges([37, 22, 15, 24, 23, 22, 40, 41])).toBe('15, 22-24, 37, 40-41')
    expect(idRanges([])).toBe('')
  })
})

describe('changedFields', () => {
  const data: SermonData = {
    title: 'Raised to Life, Reconciled to God',
    date: '2024-04-28T22:00:00.000Z',
    service: 'evening',
    speaker: 3,
    series: null,
    passages: [{ book: 'Eph', startChapter: 2, startVerse: 1, endChapter: null, endVerse: 22 }],
    audio: 7,
    description: null,
    outline: null,
    legacyId: 751,
  }

  it('sees a saved sermon as unchanged however the database returns it', () => {
    const saved = {
      ...data,
      date: '2024-04-28T22:00:00Z',
      speaker: { id: 3, name: 'William Brown' },
      passages: [{ id: 'abc', book: 'Eph', startChapter: 2, startVerse: 1, endVerse: 22 }],
      description: '',
    } as unknown as Partial<Sermon>
    expect(changedFields(saved, data)).toEqual([])
  })

  it('lists the fields that differ, but never the status', () => {
    const saved = {
      ...data,
      title: 'Raised to Life',
      passages: [],
      _status: 'draft',
    } as Partial<Sermon>
    expect(changedFields(saved, data)).toEqual(['title', 'passages'])
  })
})

describe('re-runs and failures', () => {
  const saved: SavedSermon = {
    title: 'Raised to Life, Reconciled to God',
    date: '2024-04-28T22:00:00.000Z',
    service: 'evening',
    speaker: 3,
    series: null,
    passages: [{ book: 'Eph', startChapter: 2, startVerse: 1, endChapter: null, endVerse: 22 }],
    audio: null,
    description: null,
    outline: null,
    legacyId: 751,
    slug: '2024-04-28-raised-to-life-reconciled-to-god',
    _status: 'published',
  }
  // Its latest version as the import reads it, saved along with it
  const version: LatestVersion = { ...saved }
  const planned: SermonData = {
    title: saved.title,
    date: saved.date,
    service: 'evening',
    speaker: 3,
    series: null,
    passages: [{ book: 'Eph', startChapter: 2, startVerse: 1, endChapter: null, endVerse: 22 }],
    audio: 7,
    description: null,
    outline: null,
    legacyId: 751,
  }

  it('sees a missing version, or a published one the sermon disagrees with, as behind', () => {
    expect(versionIsBehind(saved, undefined)).toBe(true)
    expect(versionIsBehind(saved, version)).toBe(false)
    // However the database returns the version, and whatever its timestamps say: renaming a
    // speaker moves the sermon's updatedAt without a version
    const renamed = { ...saved, updatedAt: '2026-10-27T11:00:00.000Z' }
    const asStored = {
      ...version,
      updatedAt: '2026-10-27T10:00:00.000Z',
      date: '2024-04-28T22:00:00Z',
      speaker: { id: 3 },
      passages: [{ id: 'abc', book: 'Eph', startChapter: 2, startVerse: 1, endVerse: 22 }],
      description: '',
    }
    expect(versionIsBehind(renamed, asStored)).toBe(false)
    // The fields the import owns, and the slug
    for (const stale of [
      { title: 'Raised to Life' },
      { date: '2024-04-28T16:00:00.000Z' },
      { service: 'morning' as const },
      { speaker: 4 },
      { series: 2 },
      { passages: [] },
      { description: 'Ephesians 2' },
      { audio: 7 },
      { slug: '2024-04-28-raised-to-life' },
      { legacyId: null },
    ]) {
      expect(versionIsBehind(saved, { ...version, ...stale }), JSON.stringify(stale)).toBe(true)
    }
    // An editor's draft is never behind, however it differs
    const draft: LatestVersion = { ...version, title: 'An editor’s draft', _status: 'draft' }
    expect(versionIsBehind(saved, draft)).toBe(false)
    expect(versionIsBehind({ ...saved, _status: 'draft' }, { ...version, _status: 'draft' })).toBe(
      false,
    )
  })

  // What its versions say: created without a recording, given one and had it taken off, or unsure
  const never: AudioHistory = { kind: 'never' }
  const removed: AudioHistory = { kind: 'removed', audio: ['7'] }
  const unknown: AudioHistory = { kind: 'unknown', reason: 'it has no saved version yet' }
  // Its versions as findVersions returns them
  const saves = (...versions: Partial<LatestVersion>[]): SermonVersion[] =>
    versions.map((v) => ({ version: { ...version, ...v } }))
  // Whether the database keeps a deleted recording's id in the versions that had it
  const MONGODB = { keepsDeletedIds: true }
  const SQLITE = { keepsDeletedIds: false }

  it('reads from a sermon’s versions whether it has ever had a recording', () => {
    // Created without one (its copy failed), and edited since
    expect(audioHistory(saves({}), 10, MONGODB)).toEqual(never)
    expect(
      audioHistory(saves({}, { title: 'Raised to Life' }, { _status: 'draft' }), 10, MONGODB),
    ).toEqual(never)
    // Created with one that an editor took off, or given one by an earlier run and had it taken off,
    // in whatever order they come back
    for (const db of [MONGODB, SQLITE]) {
      expect(audioHistory(saves({ audio: 7 }, {}), 10, db)).toEqual(removed)
      expect(audioHistory(saves({ title: 'B' }, { audio: 7 }, {}), 10, db)).toEqual(removed)
    }
    // With the ids of the recordings it had, however they're returned
    expect(
      audioHistory(saves({ audio: 5 }, { audio: { id: 7 } }, { audio: 5 }), 10, MONGODB),
    ).toEqual({ kind: 'removed', audio: ['5', '7'] })
    // MongoDB keeps the id of a recording that was deleted under Sermon audio
    expect(audioHistory(saves({ audio: '6650c0ffee' }, {}), 10, MONGODB)).toEqual({
      kind: 'removed',
      audio: ['6650c0ffee'],
    })
    expect(keepsDeletedIds('mongoose')).toBe(true)
  })

  it('can’t tell when versions are missing, or SQLite may have cleared a removal', () => {
    for (const db of [MONGODB, SQLITE]) {
      // A failed save left none
      expect(audioHistory([], 10, db)).toMatchObject({
        kind: 'unknown',
        reason: /no saved version/,
      })
      // Payload has pruned the oldest, or may have
      const ten = saves(...Array.from({ length: 10 }, (_, i) => ({ title: `Edit ${i}` })))
      expect(audioHistory(ten, 10, db)).toMatchObject({ kind: 'unknown', reason: /10 versions/ })
      // Only the one the import created it with
      expect(audioHistory(saves({}), 10, db)).toEqual(never)
    }
    // SQLite clears a deleted recording from every version, so once the sermon has been saved
    // again, a removal saved with any other change, or none, looks like no recording at all
    expect(keepsDeletedIds('sqlite')).toBe(false)
    for (const edits of [
      [{}],
      [{ description: 'Edited' }],
      [{ title: 'Raised to Life' }],
      [{ title: 'A draft', _status: 'draft' as const }, {}],
    ]) {
      const versions = saves({}, ...edits)
      expect(audioHistory(versions, 10, SQLITE), JSON.stringify(edits)).toMatchObject({
        kind: 'unknown',
        reason: /changed since the import created it/,
      })
      expect(audioHistory(versions, 10, MONGODB)).toEqual(never)
    }
    // Unpublishing rewrites the version in place, which moves only its updatedAt
    const created = { createdAt: '2026-10-27T10:00:00.000Z', updatedAt: '2026-10-27T10:00:00.000Z' }
    const unpublished = [{ ...saves({ _status: 'draft' })[0], ...created, updatedAt: '2026-10-28' }]
    expect(audioHistory(unpublished, 10, SQLITE)).toMatchObject({ kind: 'unknown' })
    expect(audioHistory(unpublished, 10, MONGODB)).toEqual(never)
    expect(audioHistory([{ ...saves({})[0], ...created }], 10, SQLITE)).toEqual(never)
  })

  it('decides what each sermon does with its planned recording', () => {
    const use = (
      existing: SavedSermon | undefined,
      latest: LatestVersion | undefined,
      history?: AudioHistory,
      overwrite = false,
    ) => audioUse(existing, latest, { docId: 7, history, overwrite })
    expect(use(undefined, undefined)).toBe('create')
    expect(use({ ...saved, audio: 7 }, { ...version, audio: 7 })).toBe('keep')
    // An editor linked it in a draft
    expect(use(saved, { ...version, audio: 7, _status: 'draft' })).toBe('keep')
    expect(use(saved, version, never)).toBe('link')
    // Another recording, or one deleted under Sermon audio that MongoDB still has the id of
    expect(use({ ...saved, audio: 5 }, { ...version, audio: 5 }, never)).toBe('other')
    expect(use(saved, version, removed)).toBe('removed')
    expect(use(saved, version, unknown)).toBe('unknown')
    // The versions weren't read
    expect(use(saved, version)).toBe('unknown')
    expect(use(saved, { ...version, title: 'An editor’s draft', _status: 'draft' }, never)).toBe(
      'editor-draft',
    )
    // A removal outranks a draft: publishing it wouldn't get the recording back
    expect(use(saved, { ...version, _status: 'draft' }, removed)).toBe('removed')
    // --overwrite puts it back whatever happened to it
    expect(use(saved, version, removed, true)).toBe('link')
    expect(use({ ...saved, audio: 5 }, { ...version, audio: 5 }, undefined, true)).toBe('link')
    // Without a document yet, nothing can have it
    expect(audioUse(saved, version, { history: never })).toBe('link')
    expect(audioUse({ ...saved, audio: 5 }, version, { history: never })).toBe('other')
  })

  it('copies only the recordings a sermon creates, keeps or links', () => {
    const recordings = [
      { fileName: 'shared.mp3', legacyIds: [535, 539] },
      { fileName: 'removed.mp3', legacyIds: [540] },
      { fileName: 'new.mp3', legacyIds: [541] },
      { fileName: 'drafted.mp3', legacyIds: [542, 543] },
      // Its sermon is past --limit, or SKIP_LEGACY_IDS leaves it out
      { fileName: 'later.mp3', legacyIds: [900] },
    ]
    const uses = new Map<number, AudioUse>([
      [535, 'keep'],
      [539, 'removed'],
      [540, 'removed'],
      [541, 'create'],
      [542, 'editor-draft'],
      [543, 'unknown'],
    ])
    const { used, unused } = recordingsInUse(recordings, uses)
    expect(used.map((r) => r.fileName)).toEqual(['shared.mp3', 'new.mp3'])
    expect(unused.map((r) => r.fileName)).toEqual(['removed.mp3', 'drafted.mp3', 'later.mp3'])
    // Linking a sermon to it brings it back in
    uses.set(540, 'link').set(543, 'other')
    expect(recordingsInUse(recordings, uses).used.map((r) => r.fileName)).toEqual([
      'shared.mp3',
      'removed.mp3',
      'new.mp3',
    ])
  })

  it('warns about a sermon left without its recording, naming the one taken off', () => {
    const settle = 'set AUDIO_OVERRIDES[510] = null in src/sermons/importMapping.ts to settle it'
    // The recordings with documents at the end of the run, by file name
    const docs = new Map<string, unknown>([
      ['11-29-2020-a-m.mp3', 7],
      ['5-23-2021-a-m.mp3', 8],
    ])
    const warning = (audio: string, use: AudioUse, history?: AudioHistory) =>
      audioWarning({ legacyId: 510, audio }, use, history, docs)

    expect(warning('11-29-2020-a-m.mp3', 'removed', removed)).toEqual({
      kind: 'audio-removed',
      legacyId: 510,
      message: `11-29-2020-a-m.mp3 was taken off the sermon after the import, which leaves it off; ${settle}`,
    })
    // AUDIO_OVERRIDES gives it another recording than the one an editor took off
    expect(warning('11-29-2020-replacement.mp3', 'removed', removed)?.message).toBe(
      '11-29-2020-a-m.mp3 was taken off the sermon after the import, so the import leaves ' +
        '11-29-2020-replacement.mp3 off it too. Upload 11-29-2020-replacement.mp3 in the admin ' +
        `if the sermon should have it, or ${settle}.`,
    )
    // One MongoDB still has the id of, deleted under Sermon audio since
    expect(
      warning('5-23-2021-a-m.mp3', 'removed', { kind: 'removed', audio: ['6650c0ffee'] })?.message,
    ).toMatch(/^a recording since deleted under Sermon audio was taken off .* Link 5-23-2021/)

    // A recording the run left out still has its document, so it's linked, not uploaded again
    expect(warning('5-23-2021-a-m.mp3', 'unknown', unknown)).toEqual({
      kind: 'audio-not-linked',
      legacyId: 510,
      message:
        "5-23-2021-a-m.mp3 wasn't linked: the import can't tell whether a recording was taken off " +
        `the sermon (it has no saved version yet). Link it in the admin if the sermon should have it, or ${settle}.`,
    })
    expect(warning('6-6-2021-a-m.mp3', 'unknown', unknown)?.message).toMatch(/\. Upload it in/)
    // This run saved the version it was missing, which the next run reads
    const unsaved: AudioHistory = { ...unknown, unsaved: true }
    expect(
      audioWarning({ legacyId: 510, audio: '6-6-2021-a-m.mp3' }, 'unknown', unsaved, docs, true),
    ).toEqual({
      kind: 'audio-not-linked',
      legacyId: 510,
      message:
        "6-6-2021-a-m.mp3 wasn't linked yet: the sermon had no saved version, so the import " +
        "couldn't tell whether a recording was taken off it. This run saved one, so the next run " +
        'links it. To leave it off, set AUDIO_OVERRIDES[510] = null in src/sermons/importMapping.ts.',
    })
    expect(
      audioWarning({ legacyId: 510, audio: '6-6-2021-a-m.mp3' }, 'unknown', unsaved, docs)?.message,
    ).toMatch(/no saved version yet\)\. Upload it in/)
    expect(warning('5-23-2021-a-m.mp3', 'editor-draft', never)?.message).toMatch(
      /unpublished draft .* Link the recording in the admin, or publish the draft/,
    )
    expect(warning('6-6-2021-a-m.mp3', 'editor-draft', never)?.message).toMatch(/\. Publish the/)
    for (const use of ['create', 'keep', 'link', 'other'] as const) {
      expect(warning('5-23-2021-a-m.mp3', use, never)).toBeUndefined()
    }
    expect(audioWarning({ legacyId: 510 }, undefined, undefined, docs)).toBeUndefined()
  })

  it('links the recording a sermon was created without, and sends nothing else', () => {
    const link: SermonWrite = { action: 'link-audio', data: { audio: 7 } }
    expect(existingSermonWrite(saved, version, planned, false, never)).toEqual(link)
    // The old site's other values wait for --overwrite
    expect(
      existingSermonWrite(saved, version, { ...planned, title: 'Raised to Life' }, false, never),
    ).toEqual(link)
    // An unpublished sermon nobody has edited since the import gets it too
    const unpublished = { ...saved, _status: 'draft' as const }
    expect(
      existingSermonWrite(unpublished, { ...version, _status: 'draft' }, planned, false, never),
    ).toEqual(link)
  })

  it('leaves a sermon’s recording alone when it has one, or the plan has none for it', () => {
    const none: SermonWrite = { action: 'none' }
    // Its own, or one an editor linked in a draft
    expect(
      existingSermonWrite({ ...saved, audio: 5 }, { ...version, audio: 5 }, planned, false, never),
    ).toEqual(none)
    expect(
      existingSermonWrite(saved, { ...version, audio: 5, _status: 'draft' }, planned, false, never),
    ).toEqual(none)
    // AUDIO_OVERRIDES says none, the old site has none, or its copy failed again
    expect(existingSermonWrite(saved, version, { ...planned, audio: null }, false, never)).toEqual(
      none,
    )
  })

  it('never puts back a recording someone took off, or one it can’t be sure about', () => {
    const none: SermonWrite = { action: 'none' }
    expect(existingSermonWrite(saved, version, planned, false, removed)).toEqual(none)
    expect(existingSermonWrite(saved, version, planned, false, unknown)).toEqual(none)
    expect(existingSermonWrite(saved, version, planned)).toEqual(none)
    // Nor when it saves a version that's behind
    expect(existingSermonWrite(saved, undefined, planned, false, removed)).toEqual({
      action: 'save',
      data: sermonUpdate(saved),
      changed: [],
      linksAudio: false,
    })
  })

  it('leaves the recording for an editor to link when they have an unpublished draft', () => {
    const none: SermonWrite = { action: 'none' }
    const draft: LatestVersion = { ...version, title: 'An editor’s draft', _status: 'draft' }
    expect(existingSermonWrite(saved, draft, planned, false, never)).toEqual(none)
    expect(audioUse(saved, draft, { docId: 7, history: never })).toBe('editor-draft')
    // Even a draft that only changes what the import doesn't own, like the outline
    const outlineOnly: LatestVersion = { ...version, _status: 'draft' }
    expect(existingSermonWrite(saved, outlineOnly, planned, false, never)).toEqual(none)
    expect(audioUse(saved, outlineOnly, { docId: 7, history: never })).toBe('editor-draft')
    // And an editor's draft of an unpublished sermon
    const unpublished = { ...saved, _status: 'draft' as const }
    expect(existingSermonWrite(unpublished, draft, planned, false, never)).toEqual(none)
    expect(audioUse(unpublished, draft, { docId: 7, history: never })).toBe('editor-draft')
  })

  it('saves a sermon whose version is behind from its own values, with its missing recording', () => {
    const later = { ...planned, title: 'Raised to Life' }
    expect(existingSermonWrite(saved, undefined, later, false, never)).toEqual({
      action: 'save',
      data: sermonUpdate({ ...saved, audio: 7 }),
      changed: [],
      linksAudio: true,
    })
    // The same with no recording to link
    expect(
      existingSermonWrite(saved, undefined, { ...planned, audio: null }, false, never),
    ).toEqual({
      action: 'save',
      data: sermonUpdate(saved),
      changed: [],
      linksAudio: false,
    })
  })

  it('puts the old site’s values back with --overwrite, the recording among them', () => {
    const edited = { ...saved, title: 'Raised to Life' }
    expect(existingSermonWrite(edited, { ...version, ...edited }, planned, true)).toEqual({
      action: 'save',
      data: sermonUpdate(edited, planned),
      changed: ['title', 'audio'],
      linksAudio: true,
    })
    // Even one someone took off
    expect(existingSermonWrite(saved, version, planned, true, removed)).toMatchObject({
      action: 'save',
      changed: ['audio'],
      linksAudio: true,
    })
    expect(
      existingSermonWrite({ ...saved, audio: 7 }, { ...version, audio: 7 }, planned, true),
    ).toEqual({ action: 'none' })
  })

  it('retries Cosmos DB’s busy responses, ExceededTimeLimit included, and nothing else', () => {
    expect(isThrottled({ code: 16500 })).toBe(true)
    expect(isThrottled({ statusCode: 429 })).toBe(true)
    expect(isThrottled(new Error('Error=16500, RetryAfterMs=12, Details=...'))).toBe(true)
    expect(isThrottled({ code: 50, codeName: 'ExceededTimeLimit' })).toBe(true)
    expect(isThrottled(new Error('save failed', { cause: { code: 50 } }))).toBe(true)
    expect(isThrottled(new Error('E11000 duplicate key error'))).toBe(false)
    expect(isThrottled({ code: 11000 })).toBe(false)
    expect(isThrottled(undefined)).toBe(false)
  })

  it('writes with a new context each time, so what one write’s hooks note in it can’t reach the next', () => {
    const first = importContext()
    // As a hook notes something in its request's context: the very object the write was given
    first.noted = true
    expect(importContext()).toEqual({
      disableRevalidate: true,
      [SKIP_DUPLICATE_CHECKS]: true,
      [KEEP_SERMON_TIME]: true,
      [ACTIVITY_ACTOR]: 'the sermon import',
    })
  })

  it('links recordings whose copy failed to the document they have, and only skips writing it', () => {
    const recordings = ['a.mp3', 'b.mp3', 'c.mp3', 'd.mp3'].map((fileName) => ({ fileName }))
    const docs = new Map([
      ['a.mp3', { id: 1, filesize: 41_000_000, duration: 2843 }],
      ['b.mp3', { id: 2, filesize: 41_000_000, duration: null }],
    ])
    const failed = planAudioDocs(recordings, docs, new Set(['a.mp3', 'b.mp3', 'c.mp3']))
    expect([...failed.ids]).toEqual([
      ['a.mp3', 1],
      ['b.mp3', 2],
    ])
    expect(failed.todo).toEqual([{ fileName: 'd.mp3' }])

    const copied = planAudioDocs(recordings, docs, new Set())
    expect(copied.todo.map((r) => r.fileName)).toEqual(['b.mp3', 'c.mp3', 'd.mp3'])
  })

  it('stops when more than half the copies fail', () => {
    expect(tooManyCopiesFailed({ attempted: 942, failed: 942 })).toBe(true)
    expect(tooManyCopiesFailed({ attempted: 10, failed: 6 })).toBe(true)
    expect(tooManyCopiesFailed({ attempted: 10, failed: 5 })).toBe(false)
    expect(tooManyCopiesFailed({ attempted: 0, failed: 0 })).toBe(false)
  })

  it('prints errors without connection strings or SAS tokens', () => {
    const key = 'c2VjcmV0a2V5c2VjcmV0a2V5/+=='
    const conn = `DefaultEndpointsProtocol=https;AccountName=cbcaudio;AccountKey=${key};EndpointSuffix=core.windows.net`
    expect(redact(`Invalid ${conn}`)).not.toContain(key)
    expect(redact(`Invalid ${conn}`)).toContain('AccountName=cbcaudio;AccountKey=REDACTED;')
    expect(
      redact(
        'https://cbcaudio.blob.core.windows.net/sermons/a.mp3?sv=2024-11-04&sig=SeCr%2Bet&sp=r',
      ),
    ).toBe('https://cbcaudio.blob.core.windows.net/sermons/a.mp3?sv=2024-11-04&sig=REDACTED&sp=r')
    expect(redact('BlobEndpoint=https://x/;SharedAccessSignature=sv=2024&sig=SeCret')).toBe(
      'BlobEndpoint=https://x/;SharedAccessSignature=REDACTED',
    )
    expect(redact('mongodb://cbc:pa55word@cbc.mongo.cosmos.azure.com:10255/?ssl=true')).toBe(
      'mongodb://REDACTED@cbc.mongo.cosmos.azure.com:10255/?ssl=true',
    )
  })
})

describe('with Payload', () => {
  let payload: Payload
  let stop: () => Promise<void>
  const { JSDOM } = createRequire(import.meta.url)('jsdom') as {
    JSDOM: new (html: string) => { window: { document: Document } }
  }
  const plan = planImport(EXPORT, (id) => AUDIO[id], NO_OVERRIDES)
  // As the import writes
  const asImport = () => ({ overrideAccess: true, depth: 0, context: importContext() }) as const
  let editorConfig: ReturnType<typeof editorConfigFactory.fromField>

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('sermonImport'))
    const field = payload.collections.sermons.config.fields.find(
      (f) => 'name' in f && f.name === 'outline',
    ) as RichTextField
    editorConfig = editorConfigFactory.fromField({ field })
  })

  afterAll(async () => {
    await stop?.()
  })

  const planned = (id: number) => plan.sermons.find((s) => s.legacyId === id)!
  const toData = (s: PlannedSermon, extra: Partial<SermonData> = {}): SermonData => ({
    title: s.title,
    date: s.date,
    service: s.service,
    speaker: null,
    series: null,
    passages: s.passages,
    audio: null,
    description: s.description ?? null,
    outline: outlineToLexical(s.outlineHtml, editorConfig, JSDOM),
    legacyId: s.legacyId,
    ...extra,
  })
  // As the import creates and saves sermons
  const create = (d: SermonData, slug = sermonSlug(d.date, d.title), published = true) =>
    payload.create({ collection: 'sermons', data: newSermon(d, slug, published), ...asImport() })
  const save = (existing: Sermon, d?: SermonData) =>
    payload.update({
      collection: 'sermons',
      id: existing.id,
      data: sermonUpdate(existing, d),
      ...asImport(),
    })
  const reread = (id: number) => payload.findByID({ collection: 'sermons', id, depth: 0 })
  const versionsOf = async (id: number) =>
    (
      await payload.findVersions({
        collection: 'sermons',
        where: { parent: { equals: id } },
        depth: 0,
        pagination: false,
        overrideAccess: true,
      })
    ).docs
  // As the import reads a sermon's latest version
  const latestVersion = async (id: number) =>
    (
      await payload.find({
        collection: 'sermons',
        draft: true,
        where: { id: { equals: id } },
        select: VERSION_SELECT,
        depth: 0,
        limit: 1,
        pagination: false,
        overrideAccess: true,
      })
    ).docs[0]
  // What a sermon's versions say about its recording, as the import reads them: on SQLite here,
  // unless told to read them as MongoDB would
  const historyOf = async (
    id: number,
    db = { keepsDeletedIds: keepsDeletedIds(payload.db.name) },
  ) => audioHistory(await versionsOf(id), getVersionsMax(payload.collections.sermons.config), db)
  // What a run without --overwrite does with a sermon's planned recording, and to the sermon
  const audioUseOf = async (id: number, docId: unknown, db?: { keepsDeletedIds: boolean }) =>
    audioUse(await reread(id), await latestVersion(id), { docId, history: await historyOf(id, db) })
  // The recordings that have documents, by file name, as the import reads them
  const audioDocIds = async () =>
    new Map(
      (await payload.find({ collection: 'sermon-audio', depth: 0, pagination: false })).docs.map(
        (doc) => [doc.filename ?? '', doc.id as unknown] as const,
      ),
    )
  const rerun = async (id: number, d: SermonData) => {
    const write = existingSermonWrite(
      await reread(id),
      await latestVersion(id),
      d,
      false,
      await historyOf(id),
    )
    if (write.action !== 'none') {
      await payload.update({ collection: 'sermons', id, data: write.data, ...asImport() })
    }
    return write
  }
  // Taking a recording off a sermon and publishing it, as an editor does in the admin
  const takeOff = (id: number) =>
    payload.update({
      collection: 'sermons',
      id,
      data: { audio: null, _status: 'published' },
      ...asImport(),
    })
  const latestOf = async (id: number) => (await versionsOf(id)).find((v) => v.latest)!
  const recording = (filename: string) =>
    payload.db.create({
      collection: 'sermon-audio',
      data: { filename, mimeType: 'audio/mpeg', filesize: 41_000_000, duration: 2843 },
    })
  // Deletes a recording without the check that turns away deleting one a sermon still has. The
  // import must still cope when that happens outside the admin.
  const deletePastTheCheck = (id: number) =>
    payload.db.deleteOne({ collection: 'sermon-audio', where: { id: { equals: id } } })
  const isPublic = async (legacyId: number) =>
    (
      await payload.find({
        collection: 'sermons',
        where: { legacyId: { equals: legacyId } },
        overrideAccess: false,
      })
    ).docs.length === 1

  it('converts outlines with the outline field’s editor', () => {
    const outline = outlineToLexical(EXPORT.details['15'].content, editorConfig, JSDOM)!
    const paragraphs = outline.root.children as unknown as {
      type: string
      children: { text: string }[]
    }[]
    expect(paragraphs.map((p) => p.type)).toEqual(['paragraph', 'paragraph', 'paragraph'])
    expect(paragraphs[0].children.map((c) => c.text).join('')).toMatch(/^I\.\s+Every wife/)
    // <em> is italic, format 2
    expect(paragraphs[0].children[1]).toMatchObject({ text: 'submission', format: 2 })

    expect(outlineToLexical('', editorConfig, JSDOM)).toBeNull()
    expect(outlineToLexical('<p>&nbsp;</p>\n<p> </p>', editorConfig, JSDOM)).toBeNull()
  })

  it('creates sermons Payload accepts, and sees them as unchanged afterwards', async () => {
    const audio = await payload.db.create({
      collection: 'sermon-audio',
      data: {
        filename: '2013-9-8-p-m.mp3',
        mimeType: 'audio/mpeg',
        filesize: 41_000_000,
        duration: 2843,
      },
    })
    const speaker = await payload.create({
      collection: 'speakers',
      data: { name: 'William Brown', slug: 'william-brown' },
      ...asImport(),
    })

    const first = toData(planned(15), { audio: audio.id })
    const created = await create(first)
    expect(created.slug).toBe('2013-09-08-the-submissive-wife')
    expect(created.passageLabel).toBe('Ephesians 5:22–24')
    expect(changedFields(created, first)).toEqual([])
    expect(await isPublic(15)).toBe(true)

    const second = toData(planned(751), { speaker: speaker.id })
    const saved = await create(second)
    expect(saved.passageLabel).toBe('Ephesians 2:1–22')
    const doc = await reread(saved.id)
    expect(changedFields(doc, second)).toEqual([])
    expect(changedFields(doc, { ...second, title: 'Changed' })).toEqual(['title'])
    expect(versionIsBehind(doc, await latestVersion(saved.id))).toBe(false)

    const recording = await payload.findByID({ collection: 'sermon-audio', id: audio.id })
    expect(recording).toMatchObject({ filename: '2013-9-8-p-m.mp3', duration: 2843 })
  })

  it('creates a sermon with a suffixed slug directly, in one version', async () => {
    const slugs = planSlugs(plan.sermons)
    await create(toData(planned(501)), slugs.get(501)!)

    const slug = slugs.get(503)!
    expect(slug).toBe('2020-10-18-galatians-5-pm')
    const doc = await create(toData(planned(503)), slug)
    expect(doc).toMatchObject({ slug, title: 'Galatians 5' })
    expect(doc.searchText).toMatch(/^galatians 5 \| sunday evening series/)
    expect(await versionsOf(doc.id)).toHaveLength(1)

    // Saving it again with --overwrite keeps the slug
    const updated = await save(doc, { ...toData(planned(503)), title: 'Galatians 5 (evening)' })
    expect(updated).toMatchObject({ slug, title: 'Galatians 5 (evening)' })
  })

  it('creates a sermon the old site didn’t publish as a draft, and saving keeps it one', async () => {
    const d = toData(planned(37))
    const doc = await create(d, undefined, false)
    expect(doc._status).toBe('draft')
    expect(await isPublic(37)).toBe(false)

    const updated = await save(doc, { ...d, title: 'The Need for Holiness!' })
    expect(updated).toMatchObject({ _status: 'draft', title: 'The Need for Holiness!' })
    expect(await isPublic(37)).toBe(false)
  })

  it('doesn’t unpublish a sermon with an editor’s unsaved draft when overwriting it', async () => {
    const d = toData(planned(244))
    const doc = await create(d)
    await payload.update({
      collection: 'sermons',
      id: doc.id,
      data: { title: 'An editor’s draft' },
      draft: true,
      ...asImport(),
    })
    const main = await reread(doc.id)
    // A newer draft isn't a missing version
    expect(versionIsBehind(main, await latestVersion(doc.id))).toBe(false)

    const saved = await save(main, d)
    expect(saved).toMatchObject({ _status: 'published', title: d.title })
    expect(await isPublic(244)).toBe(true)
  })

  it('writes the missing or stale version a failed save left behind', async () => {
    const d = toData(planned(22))
    const doc = await create(d)

    // The sermon saved, but its version didn't
    await payload.db.deleteVersions({
      collection: 'sermons',
      where: { parent: { equals: doc.id } },
    })
    expect(await latestVersion(doc.id)).toBeUndefined()
    expect(versionIsBehind(await reread(doc.id), undefined)).toBe(true)
    await save(await reread(doc.id))
    expect(versionIsBehind(await reread(doc.id), await latestVersion(doc.id))).toBe(false)
    expect(await reread(doc.id)).toMatchObject({ slug: doc.slug, _status: 'published' })

    // An update whose version didn't save: the sermon disagrees with its latest version
    await payload.db.updateOne({
      collection: 'sermons',
      id: doc.id,
      data: { title: 'Retitled', updatedAt: new Date(Date.now() + 60_000).toISOString() },
    })
    const stale = await reread(doc.id)
    expect(versionIsBehind(stale, await latestVersion(doc.id))).toBe(true)
    await save(stale)
    const [latest] = (await versionsOf(doc.id)).filter((v) => v.latest)
    expect(latest.version).toMatchObject({
      title: 'Retitled',
      slug: doc.slug,
      _status: 'published',
    })
    expect(versionIsBehind(await reread(doc.id), await latestVersion(doc.id))).toBe(false)
  })

  it('leaves a renamed speaker’s sermons and an editor’s draft of one as they are', async () => {
    const speaker = await payload.create({
      collection: 'speakers',
      data: { name: 'Mike Sortwell', slug: 'mike-sortwell' },
      ...asImport(),
    })
    const drafted = toData(planned(510), { speaker: speaker.id })
    const untouched = toData(planned(509), { speaker: speaker.id })
    const doc = await create(drafted)
    const other = await create(untouched)
    await payload.update({
      collection: 'sermons',
      id: doc.id,
      data: { title: 'An editor’s draft' },
      draft: true,
      ...asImport(),
    })
    const versions = [(await versionsOf(doc.id)).length, (await versionsOf(other.id)).length]
    const updated = [(await reread(doc.id)).updatedAt, (await reread(other.id)).updatedAt]
    await new Promise((resolve) => setTimeout(resolve, 20))

    // The rename rewrites the sermons' search text directly, in their latest versions too, and
    // leaves their updatedAt as it was
    await payload.update({
      collection: 'speakers',
      id: speaker.id,
      data: { name: 'Michael Sortwell' },
      ...asImport(),
    })
    const main = await reread(doc.id)
    expect(main.searchText).toContain('michael sortwell')
    expect([main.updatedAt, (await reread(other.id)).updatedAt]).toEqual(updated)
    expect(versionIsBehind(main, await latestVersion(doc.id))).toBe(false)
    expect(versionIsBehind(await reread(other.id), await latestVersion(other.id))).toBe(false)

    // A default run writes nothing, and the editor's draft stays the latest version
    expect(await rerun(doc.id, drafted)).toEqual({ action: 'none' })
    expect(await rerun(other.id, untouched)).toEqual({ action: 'none' })
    expect([(await versionsOf(doc.id)).length, (await versionsOf(other.id)).length]).toEqual(
      versions,
    )
    expect((await latestOf(doc.id)).version).toMatchObject({
      title: 'An editor’s draft',
      _status: 'draft',
    })
    expect(await reread(doc.id)).toMatchObject({ title: drafted.title, _status: 'published' })
  })

  it('links a recording to a sermon created without it, and changes nothing else', async () => {
    // Its copy failed on the first run, so the sermon was created without it
    const d = toData(planned(795))
    const slug = `${sermonSlug(d.date, d.title)}-2`
    const doc = await create(d, slug)
    const versions = (await versionsOf(doc.id)).length
    // The next run copies it and makes its document, as its sermon will be linked to it
    expect(await historyOf(doc.id)).toEqual({ kind: 'never' })
    expect(await audioUseOf(doc.id, undefined)).toBe('link')
    const audio = await recording('11-3-24-a-m.mp3')

    // The old site's other changes still wait for --overwrite
    const later = { ...d, title: 'Greater Expectations (Acts 1)', audio: audio.id }
    expect(await rerun(doc.id, later)).toEqual({ action: 'link-audio', data: { audio: audio.id } })
    expect(await reread(doc.id)).toMatchObject({
      audio: audio.id,
      title: d.title,
      slug,
      _status: 'published',
      passageLabel: doc.passageLabel,
      searchText: doc.searchText,
      legacyId: 795,
    })
    expect(await isPublic(795)).toBe(true)
    expect(await versionsOf(doc.id)).toHaveLength(versions + 1)
    expect((await latestOf(doc.id)).version).toMatchObject({ audio: audio.id, slug })
    // The next run has nothing to do but keep the recording in storage
    expect(await rerun(doc.id, later)).toEqual({ action: 'none' })
    expect(await audioUseOf(doc.id, audio.id)).toBe('keep')

    // A sermon the old site didn't publish gets it too, and stays a draft
    const unpublished = toData(planned(868))
    const draft = await create(unpublished, undefined, false)
    const notes = await recording('03-love-covers-a-multitude-of-sins.mp3')
    expect(await rerun(draft.id, { ...unpublished, audio: notes.id })).toMatchObject({
      action: 'link-audio',
    })
    expect(await reread(draft.id)).toMatchObject({ audio: notes.id, _status: 'draft' })
    expect(await isPublic(868)).toBe(false)
  })

  it('doesn’t link a recording AUDIO_OVERRIDES takes away', async () => {
    const overridden = planImport(EXPORT, (id) => AUDIO[id], {
      ...NO_OVERRIDES,
      audioOverrides: { 15: null },
    })
    const s = overridden.sermons.find((p) => p.legacyId === 15)!
    expect(s.audio).toBeUndefined()
    // The import's audio for a sermon is its planned recording's document, so none here
    const d = toData(s, { title: 'The Submissive Wife (no recording)' })
    const doc = await create(d, `${sermonSlug(d.date, d.title)}-override`)
    const versions = (await versionsOf(doc.id)).length
    expect(await rerun(doc.id, d)).toEqual({ action: 'none' })
    expect(await reread(doc.id)).toMatchObject({ audio: null })
    expect(await versionsOf(doc.id)).toHaveLength(versions)
  })

  it('leaves the recording of a sermon with an editor’s draft for the editor to link', async () => {
    const d = toData(planned(388))
    const doc = await create(d)
    await payload.update({
      collection: 'sermons',
      id: doc.id,
      data: { title: 'An editor’s draft' },
      draft: true,
      ...asImport(),
    })
    const audio = await recording('2018-8-19-p-m.mp3')
    const versions = (await versionsOf(doc.id)).length

    expect(await rerun(doc.id, { ...d, audio: audio.id })).toEqual({ action: 'none' })
    // The import warns about it instead. SQLite's versions can't rule out a removal once a
    // sermon's been saved again; MongoDB's can, and there it's the draft that's in the way.
    expect(await audioUseOf(doc.id, audio.id)).toBe('unknown')
    expect(await audioUseOf(doc.id, audio.id, { keepsDeletedIds: true })).toBe('editor-draft')
    expect(await versionsOf(doc.id)).toHaveLength(versions)
    expect((await latestOf(doc.id)).version).toMatchObject({ title: 'An editor’s draft' })
    expect(await reread(doc.id)).toMatchObject({ audio: null, _status: 'published' })

    // Why: Payload starts an update from the latest version, so sending only the recording would
    // make the editor's draft the sermon and unpublish it
    await payload.update({
      collection: 'sermons',
      id: doc.id,
      data: { audio: audio.id },
      ...asImport(),
    })
    expect(await reread(doc.id)).toMatchObject({ title: 'An editor’s draft', _status: 'draft' })
    expect(await isPublic(388)).toBe(false)
  })

  it('doesn’t put back a recording an editor took off, or copy it again', async () => {
    const audio = await recording('5-30-2021-a-m.mp3')
    const d = toData(planned(666), { title: 'Taken Off', legacyId: 540, audio: audio.id })
    // The import created it with its recording
    const doc = await create(d)
    expect(await audioUseOf(doc.id, audio.id)).toBe('keep')

    await takeOff(doc.id)
    const versions = (await versionsOf(doc.id)).length
    expect(await historyOf(doc.id)).toEqual({ kind: 'removed', audio: [String(audio.id)] })
    expect(await audioUseOf(doc.id, audio.id)).toBe('removed')
    expect(await rerun(doc.id, d)).toEqual({ action: 'none' })
    expect(await reread(doc.id)).toMatchObject({ audio: null, _status: 'published' })
    expect(await versionsOf(doc.id)).toHaveLength(versions)
    expect(await isPublic(540)).toBe(true)
    // No other sermon uses it, so later runs neither copy it nor complete its document
    const uses = new Map([[540, await audioUseOf(doc.id, audio.id)]])
    const recordings = [{ fileName: '5-30-2021-a-m.mp3', legacyIds: [540] }]
    expect(recordingsInUse(recordings, uses)).toEqual({ used: [], unused: recordings })

    // The same for one a later run linked after its copy failed
    const late = toData(planned(666), { title: 'Linked Late', legacyId: 543 })
    const lateDoc = await create(late)
    expect(await rerun(lateDoc.id, { ...late, audio: audio.id })).toMatchObject({
      action: 'link-audio',
    })
    await takeOff(lateDoc.id)
    expect(await audioUseOf(lateDoc.id, audio.id)).toBe('removed')
    expect(await rerun(lateDoc.id, { ...late, audio: audio.id })).toEqual({ action: 'none' })
    expect(await reread(lateDoc.id)).toMatchObject({ audio: null })
  })

  it('doesn’t copy, make or link a recording an editor took off and deleted', async () => {
    const audio = await recording('6-6-2021-a-m.mp3')
    const d = toData(planned(666), {
      title: 'Taken Off and Deleted',
      legacyId: 541,
      audio: audio.id,
    })
    const doc = await create(d)
    await takeOff(doc.id)
    // As OPERATIONS.md tells editors to, to remove it completely
    await payload.delete({ collection: 'sermon-audio', id: audio.id, ...asImport() })
    const versions = (await versionsOf(doc.id)).length

    // SQLite clears the deleted recording from every version, so they can't show the removal;
    // MongoDB keeps its id, which reads as removed (tested above)
    expect((await versionsOf(doc.id)).map((v) => v.version.audio)).toEqual([null, null])
    expect(await historyOf(doc.id)).toMatchObject({
      kind: 'unknown',
      reason: /changed since the import created it/,
    })
    // So it isn't copied or made a document, and there's nothing to link
    const uses = new Map([[541, await audioUseOf(doc.id, undefined)]])
    expect(uses.get(541)).toBe('unknown')
    const recordings = [{ fileName: '6-6-2021-a-m.mp3', legacyIds: [541] }]
    expect(recordingsInUse(recordings, uses).used).toEqual([])
    expect(await rerun(doc.id, { ...d, audio: null })).toEqual({ action: 'none' })
    expect(
      audioWarning(
        { legacyId: 541, audio: '6-6-2021-a-m.mp3' },
        uses.get(541),
        await historyOf(doc.id),
        await audioDocIds(),
      ),
    ).toMatchObject({ kind: 'audio-not-linked', message: /Upload it in the admin/ })
    // Even a document made for it some other way isn't linked
    const again = await recording('6-6-2021-a-m.mp3')
    expect(await rerun(doc.id, { ...d, audio: again.id })).toEqual({ action: 'none' })
    expect(await reread(doc.id)).toMatchObject({ audio: null })
    expect(await versionsOf(doc.id)).toHaveLength(versions)
  })

  it('doesn’t bring back a recording taken off along with other edits, then deleted', async () => {
    // How editors take one off in the admin: with other changes in the same save, or after a draft
    const edits: [string, (id: number) => Promise<unknown>][] = [
      [
        'with a new description',
        (id) =>
          payload.update({
            collection: 'sermons',
            id,
            data: { audio: null, description: 'Edited', _status: 'published' },
            ...asImport(),
          }),
      ],
      [
        'with a new title',
        (id) =>
          payload.update({
            collection: 'sermons',
            id,
            data: { audio: null, title: 'Retitled', _status: 'published' },
            ...asImport(),
          }),
      ],
      [
        'after a draft',
        async (id) => {
          await payload.update({
            collection: 'sermons',
            id,
            data: { title: 'A draft' },
            draft: true,
            ...asImport(),
          })
          await takeOff(id)
        },
      ],
    ]
    for (const [i, [how, edit]] of edits.entries()) {
      const legacyId = 560 + i
      const fileName = `7-${i + 4}-2021-a-m.mp3`
      const audio = await recording(fileName)
      const d = toData(planned(666), { title: `Edited ${i}`, legacyId, audio: audio.id })
      const doc = await create(d)
      await edit(doc.id)
      await payload.delete({ collection: 'sermon-audio', id: audio.id, ...asImport() })
      const versions = (await versionsOf(doc.id)).length

      // No version shows it any more, but the sermon's been saved since the import created it
      expect(await historyOf(doc.id), how).toMatchObject({ kind: 'unknown' })
      const uses = new Map([[legacyId, await audioUseOf(doc.id, undefined)]])
      expect(uses.get(legacyId), how).toBe('unknown')
      // So the next run neither copies it nor makes its document, and leaves the sermon alone
      const recordings = [{ fileName, legacyIds: [legacyId] }]
      expect(recordingsInUse(recordings, uses), how).toEqual({ used: [], unused: recordings })
      expect(await rerun(doc.id, { ...d, audio: null }), how).toEqual({ action: 'none' })
      expect(await reread(doc.id)).toMatchObject({ audio: null, _status: 'published' })
      expect(await versionsOf(doc.id)).toHaveLength(versions)
      expect(await isPublic(legacyId)).toBe(true)
    }
  })

  it('doesn’t bring back the recording of a sermon unpublished, then deleted', async () => {
    const fileName = '7-18-2021-a-m.mp3'
    const audio = await recording(fileName)
    const d = toData(planned(666), { title: 'Unpublished', legacyId: 566, audio: audio.id })
    const doc = await create(d)
    // The admin's Unpublish, then deleting the recording it still has. The admin turns that
    // delete away now, so it's done past the check, as from the database or before it existed.
    await payload.update({
      collection: 'sermons',
      id: doc.id,
      data: { _status: 'draft' },
      unpublishAllLocales: true,
      ...asImport(),
    })
    await deletePastTheCheck(audio.id)
    // Unpublishing rewrote the one version in place, and SQLite cleared the recording from it
    const versions = await versionsOf(doc.id)
    expect(versions.map((v) => [v.version.audio, v.version._status])).toEqual([[null, 'draft']])

    expect(await historyOf(doc.id)).toMatchObject({ kind: 'unknown' })
    const uses = new Map([[566, await audioUseOf(doc.id, undefined)]])
    const recordings = [{ fileName, legacyIds: [566] }]
    expect(recordingsInUse(recordings, uses)).toEqual({ used: [], unused: recordings })
    expect(await rerun(doc.id, { ...d, audio: null })).toEqual({ action: 'none' })
    expect(await reread(doc.id)).toMatchObject({ audio: null, _status: 'draft' })
    expect(await isPublic(566)).toBe(false)
  })

  it('can’t see on SQLite a recording deleted while a sermon nobody saved since had it', async () => {
    // The one case SQLite gets wrong, as audioHistory says: nothing is left to show it was there
    const audio = await recording('7-25-2021-a-m.mp3')
    const d = toData(planned(666), { title: 'Deleted With It', legacyId: 565, audio: audio.id })
    const doc = await create(d)
    await deletePastTheCheck(audio.id)
    expect(await reread(doc.id)).toMatchObject({ audio: null })
    expect(await historyOf(doc.id)).toEqual({ kind: 'never' })
  })

  it('doesn’t link a recording once the version a sermon was created with may be pruned', async () => {
    expect(getVersionsMax(payload.collections.sermons.config)).toBe(10)
    // Created without its recording, then saved ten times, so Payload deleted its first version
    const d = toData(planned(666), { title: 'Edited Often', legacyId: 542 })
    const doc = await create(d)
    for (let i = 1; i <= 10; i++) {
      await payload.update({
        collection: 'sermons',
        id: doc.id,
        data: { description: `Edit ${i}` },
        ...asImport(),
      })
    }
    expect(await versionsOf(doc.id)).toHaveLength(10)
    const audio = await recording('6-13-2021-a-m.mp3')

    expect(await historyOf(doc.id)).toMatchObject({ kind: 'unknown', reason: /10 versions/ })
    // So the import warns instead of linking it
    expect(await audioUseOf(doc.id, audio.id)).toBe('unknown')
    expect(await rerun(doc.id, { ...d, audio: audio.id })).toEqual({ action: 'none' })
    expect(await reread(doc.id)).toMatchObject({ audio: null, description: 'Edit 10' })
  })

  it('keeps a shared recording one sermon has, and leaves it off the other', async () => {
    const audio = await recording('5-23-2021-a-m.mp3')
    const keeps = toData(planned(666), { title: 'Sharing', legacyId: 535, audio: audio.id })
    const other = toData(planned(666), { title: 'Sharing Too', legacyId: 539, audio: audio.id })
    const keeper = await create(keeps)
    const doc = await create(other)
    // As the import's shared-audio warning invites
    await takeOff(doc.id)

    const uses = new Map([
      [535, await audioUseOf(keeper.id, audio.id)],
      [539, await audioUseOf(doc.id, audio.id)],
    ])
    expect([...uses.values()]).toEqual(['keep', 'removed'])
    const recordings = [{ fileName: '5-23-2021-a-m.mp3', legacyIds: [535, 539] }]
    expect(recordingsInUse(recordings, uses).used).toEqual(recordings)
    expect(await rerun(keeper.id, keeps)).toEqual({ action: 'none' })
    expect(await rerun(doc.id, other)).toEqual({ action: 'none' })
    expect(await reread(keeper.id)).toMatchObject({ audio: audio.id })
    expect(await reread(doc.id)).toMatchObject({ audio: null })
  })

  it('doesn’t move a recording taken off the sermon on its date to one that shared it', async () => {
    // The import gave 11-29-2020-a-m.mp3 to 510, preached that day, and created 509 without it
    const audio = await recording('11-29-2020-a-m.mp3')
    const as = (id: number, s: PlannedSermon, extra: Partial<SermonData> = {}) =>
      toData(s, { legacyId: id, ...extra })
    const owner = await create(as(570, planned(510), { audio: audio.id }), 'owner-510')
    const other = await create(as(571, planned(509)), 'other-509')
    await takeOff(owner.id)
    const docs = await audioDocIds()
    const settle = 'set AUDIO_OVERRIDES[510] = null in src/sermons/importMapping.ts to settle it'
    expect(
      audioWarning(
        planned(510),
        await audioUseOf(owner.id, audio.id),
        await historyOf(owner.id),
        docs,
      ),
    ).toEqual({
      kind: 'audio-removed',
      legacyId: 510,
      message: `11-29-2020-a-m.mp3 was taken off the sermon after the import, which leaves it off; ${settle}`,
    })

    // Following that advice, or giving 510 another recording, leaves 509 without it too
    for (const override of [null, '11-29-2020-replacement.mp3']) {
      const replanned = planImport(EXPORT, (id) => AUDIO[id], {
        ...NO_OVERRIDES,
        audioOverrides: { 510: override },
      })
      const find = (id: number) => replanned.sermons.find((s) => s.legacyId === id)!
      expect(find(509).audio).toBeUndefined()
      expect(await rerun(other.id, as(571, find(509)))).toEqual({ action: 'none' })
      // The run's audio for a sermon is its planned recording's document: none for the new file
      expect(await rerun(owner.id, as(570, find(510)))).toEqual({ action: 'none' })
      if (override) {
        // Its warning names the recording the editor took off, not the one AUDIO_OVERRIDES names
        const use = await audioUseOf(owner.id, docs.get(override))
        expect(use).toBe('removed')
        expect(audioWarning(find(510), use, await historyOf(owner.id), docs)?.message).toBe(
          '11-29-2020-a-m.mp3 was taken off the sermon after the import, so the import leaves ' +
            '11-29-2020-replacement.mp3 off it too. Upload 11-29-2020-replacement.mp3 in the ' +
            `admin if the sermon should have it, or ${settle}.`,
        )
      }
    }
    expect(await reread(other.id)).toMatchObject({ audio: null, _status: 'published' })
    expect(await reread(owner.id)).toMatchObject({ audio: null, _status: 'published' })
    expect(await versionsOf(other.id)).toHaveLength(1)
  })
})
