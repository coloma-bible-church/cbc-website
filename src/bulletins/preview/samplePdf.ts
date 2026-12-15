// A small, made-up bulletin as a one-page PDF, written from scratch: for the tests, and for the
// check that the site can still draw previews (src/app/(payload)/api/health/previews). Never a
// real bulletin, which mustn't be in the repository.

/** A JPEG to put on the page, as its bytes and size in pixels */
export type SampleImage = { data: Uint8Array; width: number; height: number }

type Options = {
  /** The big heading near the top of the page */
  heading?: string
  /** A picture in the right-hand column */
  image?: SampleImage
}

// US Letter, in points
const WIDTH = 612
const HEIGHT = 792

const LEFT_COLUMN = [
  'Welcome! We are glad you are here.',
  'Sunday School 9:45 am',
  'Morning Worship 11:00 am',
  'Prayer Meeting Wednesday 6:30 pm',
  '',
  'Hymn 1: Be Thou My Vision',
  'Scripture: Psalm 23',
  'Sermon: The Good Shepherd',
  'Hymn 2: How Firm a Foundation',
]

const RIGHT_COLUMN = ['This week', 'Men’s breakfast Saturday at 8', 'Potluck after the service']

/** A string as a PDF literal: ( ) and \ escaped, curly quotes as WinAnsi's */
const literal = (text: string) =>
  `(${text
    .replace(/[\\()]/g, (char) => `\\${char}`)
    .replace(/’/g, '\\222')
    .replace(/[^\x20-\x7e\\]/g, '?')})`

/** Lines of text from (x, y) down, at `size` points with a line every `leading` */
const lines = (font: string, size: number, x: number, y: number, leading: number, text: string[]) =>
  [
    'BT',
    `/${font} ${size} Tf ${leading} TL ${x} ${y} Td`,
    ...text.map((line, i) => `${i ? 'T* ' : ''}${literal(line)} Tj`),
    'ET',
  ].join('\n')

/**
 * A one-page US Letter PDF laid out like a church bulletin: a navy band with the church's name, a
 * heading, two columns of text in Helvetica (one of the PDF standard fonts, which a PDF may use
 * without including it) and, given one, a JPEG picture in the right-hand column.
 */
export function samplePdf({ heading = 'Sunday Bulletin', image }: Options = {}): Uint8Array {
  const encoder = new TextEncoder()
  const content = [
    // The navy band (#1a3049) across the top, with the name in white
    '0.102 0.188 0.286 rg',
    `0 ${HEIGHT - 90} ${WIDTH} 90 re f`,
    '1 1 1 rg',
    lines('F2', 28, 54, HEIGHT - 56, 32, ['Coloma Bible Church']),
    '0 0 0 rg',
    lines('F2', 22, 54, HEIGHT - 140, 26, [heading]),
    lines('F1', 13, 54, HEIGHT - 190, 20, LEFT_COLUMN),
    lines('F2', 15, 330, HEIGHT - 190, 20, [RIGHT_COLUMN[0]]),
    lines('F1', 13, 330, HEIGHT - 214, 20, RIGHT_COLUMN.slice(1)),
    // A rule under the columns
    '0.6 0.6 0.6 RG 1 w',
    `54 ${HEIGHT - 430} m ${WIDTH - 54} ${HEIGHT - 430} l S`,
    ...(image
      ? [
          'q',
          `228 0 0 ${Math.round((228 * image.height) / image.width)} 330 ${HEIGHT - 410} cm`,
          '/Im1 Do',
          'Q',
        ]
      : []),
  ].join('\n')

  const objects: (string | Uint8Array[])[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${WIDTH} ${HEIGHT}] /Contents 6 0 R ` +
      `/Resources << /Font << /F1 4 0 R /F2 5 0 R >>${image ? ' /XObject << /Im1 7 0 R >>' : ''} >> >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Length ${encoder.encode(content).length} >>\nstream\n${content}\nendstream`,
  ]
  if (image) {
    objects.push([
      encoder.encode(
        `<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} ` +
          '/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode ' +
          `/Length ${image.data.length} >>\nstream\n`,
      ),
      image.data,
      encoder.encode('\nendstream'),
    ])
  }

  // Each object's place in the file, for the cross-reference table at the end
  const parts: Uint8Array[] = [encoder.encode('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n')]
  let length = parts[0].length
  const offsets: number[] = []
  const add = (part: Uint8Array) => {
    parts.push(part)
    length += part.length
  }
  objects.forEach((body, i) => {
    offsets.push(length)
    add(encoder.encode(`${i + 1} 0 obj\n`))
    for (const part of typeof body === 'string' ? [encoder.encode(body)] : body) add(part)
    add(encoder.encode('\nendobj\n'))
  })
  const xref = length
  add(
    encoder.encode(
      [
        'xref',
        `0 ${objects.length + 1}`,
        '0000000000 65535 f ',
        ...offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n `),
        'trailer',
        `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
        'startxref',
        String(xref),
        '%%EOF',
        '',
      ].join('\n'),
    ),
  )

  const pdf = new Uint8Array(length)
  let at = 0
  for (const part of parts) {
    pdf.set(part, at)
    at += part.length
  }
  return pdf
}
