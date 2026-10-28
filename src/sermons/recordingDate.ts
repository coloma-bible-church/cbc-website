/**
 * The service date in an old-site recording's file name, as YYYY-MM-DD: "8-23-20-p-m.mp3",
 * "1-11-2017-a-m.mp3", "2014-8-3-a-m.mp3", "t006_20190106.mp3". Undefined when the name has none.
 * Used to tell which sermon a recording shared by two sermons really belongs to.
 */
export function recordingDate(fileName: string): string | undefined {
  const iso = (y: number, m: number, d: number) => {
    const year = y < 100 ? 2000 + y : y
    if (m < 1 || m > 12 || d < 1 || d > 31 || year < 2000 || year > 2100) return undefined
    return `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  }
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:\D|$)/.exec(fileName)
  if (m) return iso(+m[1], +m[2], +m[3])
  m = /^(\d{1,2})-(\d{1,2})-(\d{2}|\d{4})(?:\D|$)/.exec(fileName)
  if (m) return iso(+m[3], +m[1], +m[2])
  m = /(?:^|_)(\d{4})(\d{2})(\d{2})(?:\D|$)/.exec(fileName)
  if (m) return iso(+m[1], +m[2], +m[3])
  return undefined
}
