// Checks that the tracked text files are written in American English.
// Run it with `pnpm lint:spelling`. It prints file:line: word -> suggestion
// for every British spelling it finds and exits 1 if there are any.
//
// It matches whole words, case-insensitively. Identifiers are split at
// camelCase boundaries too, so `colourMap` is caught. Words ending in -ise or
// -yse are caught by rule, not by list, and dates written day-first
// ("11 December 2026") are flagged. It can't check the punctuation around
// quotation marks.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// British stem -> [American stem, the endings both take].
const STEMS = {
  // -re -> -er
  centre: ['center', ['', 's']],
  centred: ['centered', ['']],
  centring: ['centering', ['']],
  centrepiece: ['centerpiece', ['', 's']],
  centrefold: ['centerfold', ['', 's']],
  metre: ['meter', ['', 's']],
  kilometre: ['kilometer', ['', 's']],
  centimetre: ['centimeter', ['', 's']],
  millimetre: ['millimeter', ['', 's']],
  theatre: ['theater', ['', 's']],
  // -ce -> -se
  licence: ['license', ['', 's']],
  licenced: ['licensed', ['']],
  defence: ['defense', ['', 's', 'less']],
  offence: ['offense', ['', 's']],
  pretence: ['pretense', ['', 's']],
  // doubled l
  cancelled: ['canceled', ['']],
  cancelling: ['canceling', ['']],
  labelled: ['labeled', ['']],
  labelling: ['labeling', ['']],
  modelled: ['modeled', ['']],
  modelling: ['modeling', ['']],
  travelled: ['traveled', ['']],
  travelling: ['traveling', ['']],
  traveller: ['traveler', ['', 's']],
  signalled: ['signaled', ['']],
  signalling: ['signaling', ['']],
  levelled: ['leveled', ['']],
  levelling: ['leveling', ['']],
  totalled: ['totaled', ['']],
  totalling: ['totaling', ['']],
  fuelled: ['fueled', ['']],
  fuelling: ['fueling', ['']],
  marshalled: ['marshaled', ['']],
  marshalling: ['marshaling', ['']],
  counselling: ['counseling', ['']],
  counsellor: ['counselor', ['', 's']],
  dialled: ['dialed', ['']],
  dialling: ['dialing', ['']],
  pencilled: ['penciled', ['']],
  pencilling: ['penciling', ['']],
  quarrelled: ['quarreled', ['']],
  quarrelling: ['quarreling', ['']],
  unravelled: ['unraveled', ['']],
  unravelling: ['unraveling', ['']],
  woollen: ['woolen', ['']],
  // single l
  fulfil: ['fulfill', ['', 's']],
  fulfilment: ['fulfillment', ['', 's']],
  enrol: ['enroll', ['', 's']],
  enrolment: ['enrollment', ['', 's']],
  instalment: ['installment', ['', 's']],
  instil: ['instill', ['', 's']],
  skilful: ['skillful', ['', 'ly']],
  wilful: ['willful', ['', 'ly']],
  // -ement
  judgement: ['judgment', ['', 's']],
  acknowledgement: ['acknowledgment', ['', 's']],
  // other
  grey: ['gray', ['', 's', 'er', 'ed', 'ish', 'scale']],
  programme: ['program', ['', 's', 'd']],
  catalogue: ['catalog', ['', 's', 'd']],
  analogue: ['analog', ['', 's']],
  amongst: ['among', ['']],
  whilst: ['while', ['']],
  learnt: ['learned', ['']],
  practise: ['practice', ['', 's', 'd']],
  practising: ['practicing', ['']],
  sceptic: ['skeptic', ['', 's', 'al', 'ism']],
  artefact: ['artifact', ['', 's']],
  aluminium: ['aluminum', ['']],
  jewellery: ['jewelry', ['']],
  mould: ['mold', ['', 's', 'ed', 'ing']],
  plough: ['plow', ['', 's', 'ed', 'ing']],
  tyre: ['tire', ['', 's']],
  cheque: ['check', ['', 's']],
  ageing: ['aging', ['']],
  cosy: ['cozy', ['']],
  kerb: ['curb', ['', 's']],
  paediatric: ['pediatric', ['', 's']],
  manoeuvre: ['maneuver', ['', 's', 'd']],
  foetus: ['fetus', ['', 'es']],
  sulphur: ['sulfur', ['']],
  storey: ['story', ['', 's']],
  draught: ['draft', ['', 's']],
  enquire: ['inquire', ['', 's', 'd']],
  enquiry: ['inquiry', ['']],
  enquiries: ['inquiries', ['']],
  sizeable: ['sizable', ['']],
  focussed: ['focused', ['']],
  focussing: ['focusing', ['']],
  focusses: ['focuses', ['']],
  benefitted: ['benefited', ['']],
  benefitting: ['benefiting', ['']],
}

// -our words are matched by prefix, so every form is caught (colourful, saviours, ...).
const OUR_PATTERN = new RegExp(
  '^(colour|honour|favour|labour|neighbour|behaviour|humour|rumour|saviour|endeavour|savour|' +
    'flavour|vigour|rigour|armour|harbour|odour|valour|fervour|splendour)(\\w*)$',
  'i',
)

// -ise -> -ize and -yse -> -yze are matched by rule: any word that ends this way is
// flagged unless it is an American -ise word. -yse is matched only in its verb
// endings, because `analyses` (the plural noun) is American.
const ISE_PATTERN = /^(\w+)is(e|ed|es|ing|er|ers)$/i
const ISATION_PATTERN = /^(\w+)is(ations?)$/i
const YSE_PATTERN = /^(\w+)ys(e|ed|ing|er|ers)$/i

// American words that end in -ise (base forms; the endings are added below).
const AMERICAN_ISE_BASES = [
  'advertise',
  'advise',
  'anise',
  'apprise',
  'arise',
  'bruise',
  'cerise',
  'chastise',
  'chemise',
  'comprise',
  'compromise',
  'concise',
  'cruise',
  'demise',
  'despise',
  'devise',
  'disguise',
  'enterprise',
  'excise',
  'exercise',
  'expertise',
  'franchise',
  'guise',
  'improvise',
  'incise',
  'likewise',
  'merchandise',
  'mortise',
  'noise',
  'otherwise',
  'paradise',
  'poise',
  'porpoise',
  'praise',
  'precise',
  'premise',
  'promise',
  'raise',
  'reprise',
  'revise',
  'rise',
  'supervise',
  'surprise',
  'televise',
  'tortoise',
  'treatise',
  'turquoise',
  'valise',
  'vise',
  'wise',
]
const AMERICAN_ISE_PREFIXES = [
  '',
  'un',
  're',
  'mis',
  'over',
  'under',
  'out',
  'pre',
  'dis',
  'self',
  'up',
  'sun',
  'fund',
  'mid',
]
// Plural nouns and names that the -ise rule would otherwise flag.
const AMERICAN_ISE = new Set(['crises', 'elise', 'denise', 'louise', 'eloise'])
for (const base of AMERICAN_ISE_BASES) {
  const root = base.slice(0, -1) // without the final e
  for (const prefix of AMERICAN_ISE_PREFIXES) {
    for (const form of [base, base + 's', base + 'd', root + 'ing', root + 'er', root + 'ers']) {
      AMERICAN_ISE.add(prefix + form)
    }
  }
}
// `lyse` is an American word (to break apart a cell).
const AMERICAN_YSE = new Set(['lyse', 'lysed', 'lysing'])

const entries = []
for (const [british, [american, endings]] of Object.entries(STEMS)) {
  for (const ending of endings) {
    entries.push({
      pattern: new RegExp('^' + british + ending + '$', 'i'),
      suggest: american + ending,
    })
  }
}

// Deliberate exceptions, matched by file and pattern, never by word alone.
//   file:    a RegExp tested against the repo-relative path
//   pattern: a global RegExp; the text it matches is blanked out, and the rest of the
//            line is still checked
//   reason:  why it is allowed
export const ALLOWLIST = [
  {
    // GitHub Actions spells its function and its conclusion value this way.
    file: /^\.github\/workflows\/[^/]+\.ya?ml$/,
    pattern: /\bcancelled\(\)|[=!]=\s*cancelled\b/g,
    reason: "GitHub Actions' cancelled() function and conclusion",
  },
  {
    // The same conclusion value, quoted, when code compares against GitHub's API.
    file: /./,
    pattern: /(['"])cancelled\1/gi,
    reason: "GitHub's 'cancelled' conclusion value, as a quoted string",
  },
]

// Lines with a day-first date ("11 December 2026", "30th October", "1 Mar") get
// flagged, except RFC 822 dates such as "Fri, 01 Mar 2024", which are a fixed format.
const DAY_FIRST_DATE =
  /\b\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\b/
const RFC_822_DATE = /\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} [A-Z][a-z]{2} \d{4}/
// "per cent" is British; American English writes "percent".
const PER_CENT = /\bper cent\b/i

// Files that are never checked: lockfiles, generated files, binaries, vendored data,
// this script and its test (they hold British examples on purpose), and files another
// branch is deleting.
const SKIP_FILES = [
  /(^|\/)pnpm-lock\.yaml$/,
  /(^|\/)payload-types\.ts$/,
  /^src\/migrations\/.*\.json$/,
  /^public\//,
  /^scripts\/voice\/requirements\.txt$/,
  /^scripts\/check-american-english\.mjs$/,
  /^tests\/int\/americanEnglish\.int\.spec\.ts$/,
  /\.(webp|png|jpe?g|gif|ico|svg|mp3|wav|onnx|woff2?|ttf|otf|pdf)$/i,
  // The Cosmos DB removal deletes these.
  /^\.github\/workflows\/move-database\.yml$/,
  /^scripts\/move-database\.sh$/,
  /^scripts\/dedicated-collections\.sh$/,
  /^src\/database\//,
  /^scripts\/copy-mongo-to-postgres\.ts$/,
  /^tests\/int\/collectionCount\.int\.spec\.ts$/,
  /^tests\/fixtures\/mongo-copy\//,
]

export function isSkipped(file) {
  return SKIP_FILES.some((re) => re.test(file))
}

function suggestionFor(word) {
  const lower = word.toLowerCase()
  for (const entry of entries) {
    if (entry.pattern.test(lower)) return entry.suggest
  }
  const our = OUR_PATTERN.exec(lower)
  if (our) return our[1].replace(/our$/, 'or') + our[2]
  if (AMERICAN_ISE.has(lower)) return null
  const isation = ISATION_PATTERN.exec(lower)
  if (isation) return isation[1] + 'iz' + isation[2]
  const ise = ISE_PATTERN.exec(lower)
  if (ise) return ise[1] + 'iz' + ise[2]
  if (AMERICAN_YSE.has(lower)) return null
  const yse = YSE_PATTERN.exec(lower)
  if (yse) return yse[1] + 'yz' + yse[2]
  return null
}

function splitIdentifier(token) {
  return token.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+/g) ?? []
}

// Returns [{ line, word, suggestion }] for the British spellings in `text`.
export function findBritishSpellings(text, file = '') {
  const found = []
  text.split(/\r?\n/).forEach((rawLine, index) => {
    let line = rawLine
    for (const allowed of ALLOWLIST) {
      if (allowed.file.test(file)) line = line.replace(allowed.pattern, ' ')
    }
    if (DAY_FIRST_DATE.test(line) && !RFC_822_DATE.test(line)) {
      found.push({
        line: index + 1,
        word: line.match(DAY_FIRST_DATE)[0],
        suggestion: 'put the month first, as in December 11, 2026',
      })
    }
    const perCent = line.match(PER_CENT)
    if (perCent) found.push({ line: index + 1, word: perCent[0], suggestion: 'percent' })
    const reported = new Set()
    for (const [token] of line.matchAll(/[A-Za-z]+/g)) {
      // Check the camelCase parts of an identifier, or the whole word in prose.
      const parts = splitIdentifier(token)
      for (const word of new Set(parts.length > 1 ? parts : [token])) {
        const suggestion = suggestionFor(word)
        if (!suggestion || reported.has(word.toLowerCase())) continue
        reported.add(word.toLowerCase())
        found.push({ line: index + 1, word, suggestion })
      }
    }
  })
  return found
}

function main() {
  const files = execFileSync('git', ['ls-files', '-z'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .split('\0')
    .filter(Boolean)
    .filter((file) => !isSkipped(file))
  let problems = 0
  for (const file of files) {
    let text
    try {
      text = readFileSync(file, 'utf8')
    } catch {
      continue
    }
    if (text.includes('\0')) continue // binary
    for (const { line, word, suggestion } of findBritishSpellings(text, file)) {
      console.log(`${file}:${line}: ${word} -> ${suggestion}`)
      problems++
    }
  }
  if (problems > 0) {
    console.log(`\n${problems} British spelling(s) found. Write American English.`)
    process.exit(1)
  }
  console.log('No British spellings found.')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main()
