// @vitest-environment node
// How a recording is cleaned up: what counts as a pause, FFmpeg's arguments word for word, reading
// what FFmpeg says, and what a copy is made from. None of it runs FFmpeg (soundFfmpeg does).
import { describe, expect, it } from 'vitest'

import { fileInUse, originalKey, soundKey, trimOf } from '@/sermons/sound/inUse'
import {
  checkArgs,
  cleanArgs,
  gainFor,
  isSilent,
  listenArgs,
  makeArgs,
  mp3Settings,
  parseLoudness,
  parseMeasured,
  parseProgressLine,
  parseWindowLine,
  pausesBelow,
  RECIPE,
  waveformOf,
} from '@/sermons/sound/recipe'

const MONO = { channels: 1, rate: 44100, kbps: 96 } as const
const input = (from: string, formats = 'mp3,mov') =>
  `-hide_banner -nostdin -nostats -threads 1 -filter_threads 1 -format_whitelist ${formats} -i ${from}`
const INPUT = input('in.mp3')
// What turns the pauses down, which every recording gets but one that's all digital silence
const PAUSES = (below: number) =>
  'asplit[voice][ear];[ear]highpass=f=300[heard];[voice][heard]' +
  `sidechaingate=threshold=${below}dB:ratio=2:range=-10dB:attack=5:release=200`
const EVENED =
  'dynaudnorm=f=500:g=15:p=0.9:m=8,acompressor=threshold=-32dB:ratio=4:attack=15:release=250:knee=6'
const MIX = 'aformat=channel_layouts=mono|stereo'
const LIMITER = 'aresample=96000,alimiter=limit=0.7943:attack=5:release=50:level=false'
const FLAC = '-c:a flac -compression_level 0 -sample_fmt s16'

// What ebur128 says at the end, after everything else on stderr
const summary = (loudness: string, peak: string) => `Input #0, mp3, from 'in.mp3':
[Parsed_ebur128_0 @ 000001f2] Summary:

  Integrated loudness:
    I:         ${loudness} LUFS
    Threshold: -46.2 LUFS

  Loudness range:
    LRA:         7.0 LU
    Threshold: -56.1 LUFS
    LRA low:   -40.1 LUFS
    LRA high:  -33.1 LUFS

  True peak:
    Peak:      ${peak} dBFS
[out#0/flac @ 000001f3] video:0kB audio:120kB
`

describe('how quiet a pause is', () => {
  /** A hundred windows: ten at full voice, and the rest as loud as the pauses, but for five */
  const recording = (pauses: number, fullVoice: number) => [
    ...Array<number>(10).fill(fullVoice),
    ...Array<number>(85).fill(pauses),
    ...Array<number>(5).fill(-90),
  ]

  it('is 4 dB under the quietest twentieth, to the tenth', () => {
    // June 25, 2023
    expect(pausesBelow(recording(-50.9, -14))).toBe(-54.9)
    expect(pausesBelow(recording(-50.87, -14))).toBe(-54.9)
    expect(pausesBelow(Array.from({ length: 100 }, (_, i) => -i))).toBe(-98)
  })

  it('is at least 39 dB under full voice, for a recording with few pauses', () => {
    expect(pausesBelow(recording(-50, -15))).toBe(-54)
    expect(pausesBelow(recording(-49.9, -15))).toBe(-54)
    expect(pausesBelow(recording(-20, -15))).toBe(-54)
    // July 13, 2025
    expect(pausesBelow(recording(-50.8, -17.8))).toBe(-56.8)
  })

  it('leaves out digital silence, and is nothing if that’s all there is', () => {
    const speech = recording(-50.9, -14)
    const silence = [...Array<number>(500).fill(-Infinity), -100, -120.5]
    expect(pausesBelow([...silence, ...speech])).toBe(-54.9)
    expect(pausesBelow(silence)).toBeUndefined()
    expect(pausesBelow([])).toBeUndefined()
  })

  it('goes by however few windows there are', () => {
    expect(pausesBelow([-20])).toBe(-59)
    expect(pausesBelow([-20, -Infinity, -60])).toBe(-64)
  })
})

describe('the picture of a recording', () => {
  it('is how loud each stretch of it is on average, from 0 to 100', () => {
    // At -60 dB or below there's nothing to see, digital silence included
    expect(waveformOf([0, -15, -30, -45, -60, -80, -Infinity])).toEqual([100, 75, 50, 25, 0, 0, 0])
    // An MP3 can go a hair over full volume
    expect(waveformOf([0.4])).toEqual([100])
    expect(waveformOf([])).toEqual([])
  })

  it('has 600 numbers for a sermon, over its whole length', () => {
    // 45 minutes and 10 seconds of windows: silent, but for the last third
    const peaks = Array.from({ length: 27_100 }, (_, i) => (i < 18_100 ? -Infinity : -12))
    const waveform = waveformOf(peaks)
    expect(waveform).toHaveLength(600)
    expect(waveform.slice(0, 400)).toEqual(Array(400).fill(0))
    expect(waveform.slice(401)).toEqual(Array(199).fill(80))
    // Each window counts once, however they divide
    expect(waveformOf([-30, ...Array<number>(600).fill(0)])).toHaveLength(600)
  })
})

describe('FFmpeg’s arguments', () => {
  it('listen to the recording: the loudness of what’s kept, and the peaks of it all', () => {
    expect(listenArgs('in.mp3', {}, 44100).join(' ')).toBe(
      `${INPUT} -map 0:a:0 -af asplit[kept][whole];[kept]${MIX},ebur128=framelog=quiet,anullsink;` +
        '[whole]highpass=f=70,asetnsamples=n=4410:p=0,' +
        'astats=metadata=1:reset=1:measure_perchannel=none:measure_overall=Peak_level,' +
        'ametadata=mode=print:key=lavfi.astats.Overall.Peak_level:file=- -f null -',
    )
    expect(listenArgs('in.mp3', {}, 48000).join(' ')).toContain('asetnsamples=n=4800:p=0')
  })

  it('clean it, keeping the sound, and measure that', () => {
    expect(cleanArgs('in.mp3', 'kept.flac', {}, -54.9, MONO).join(' ')).toBe(
      `${INPUT} -progress pipe:1 -map 0:a:0 -af ${MIX},highpass=f=70,${PAUSES(-54.9)},${EVENED},` +
        `ebur128=framelog=quiet:peak=true ${FLAC} -ac 1 -ar 44100 -f flac kept.flac`,
    )
  })

  it('turn no pauses down where it’s all digital silence', () => {
    expect(cleanArgs('in.mp3', 'kept.flac', {}, undefined, MONO).join(' ')).toContain(
      ` -af ${MIX},highpass=f=70,${EVENED},ebur128=framelog=quiet:peak=true `,
    )
  })

  it('make the copy from what was kept', () => {
    expect(makeArgs('kept.flac', 'out.mp3', MONO, 16.34).join(' ')).toBe(
      `${input('kept.flac', 'flac')} -progress pipe:1 -map 0:a:0 -map_metadata 0 ` +
        `-af volume=16.34dB,${LIMITER} -c:a libmp3lame -b:a 96k -ac 1 -ar 44100 ` +
        '-id3v2_version 3 -f mp3 out.mp3',
    )
  })

  it('say how loud the finished copy is', () => {
    expect(checkArgs('out.mp3').join(' ')).toBe(
      `${input('out.mp3')} -progress pipe:1 -map 0:a:0 -af ebur128=framelog=quiet -f null -`,
    )
  })

  it('clean it after the trim, in stereo too', () => {
    const trim = { start: 65, end: 2900 }
    const stereo = { channels: 2, rate: 48000, kbps: 128 } as const
    expect(cleanArgs('in.mp3', 'kept.flac', trim, -60, stereo).join(' ')).toContain(
      `-af atrim=start=65:end=2900,asetpts=PTS-STARTPTS,${MIX},highpass=f=70,${PAUSES(-60)},` +
        `${EVENED},ebur128=framelog=quiet:peak=true ${FLAC} -ac 2 -ar 48000 `,
    )
    expect(makeArgs('kept.flac', 'out.mp3', stereo, -2).join(' ')).toContain(
      `-af volume=-2dB,${LIMITER} -c:a libmp3lame -b:a 128k -ac 2 -ar 48000 `,
    )
  })

  it('cut only the end asked for, and nothing from the picture', () => {
    const filter = (trim: Parameters<typeof listenArgs>[1]) =>
      listenArgs('in.mp3', trim, 44100).find((arg) => arg.includes('ebur128'))
    const cut = `asetpts=PTS-STARTPTS,${MIX},ebur128=framelog=quiet,anullsink;[whole]highpass=f=70,`
    expect(filter({ start: 65.5 })).toContain(`[kept]atrim=start=65.5,${cut}`)
    expect(filter({ end: 2900 })).toContain(`[kept]atrim=end=2900,${cut}`)
    expect(filter({})).not.toContain('atrim')
  })
})

describe('what FFmpeg says', () => {
  it('has each window’s time and peak', () => {
    expect(parseWindowLine('frame:12   pts:52920   pts_time:1.2')).toEqual({ at: 1.2 })
    expect(parseWindowLine('lavfi.astats.Overall.Peak_level=-34.518')).toEqual({ peak: -34.518 })
    expect(parseWindowLine('lavfi.astats.Overall.Peak_level=-inf')).toEqual({ peak: -Infinity })
    expect(parseWindowLine('anything else')).toEqual({})
  })

  it('has how many seconds are done, once any are', () => {
    expect(parseProgressLine('out_time_us=1250000')).toBe(1.25)
    // The first of them, before any sound is out
    expect(parseProgressLine('out_time_us=-25057')).toBeUndefined()
    expect(parseProgressLine('out_time_us=N/A')).toBeUndefined()
    expect(parseProgressLine('out_time_ms=1250000')).toBeUndefined()
    expect(parseProgressLine('progress=continue')).toBeUndefined()
  })

  it('has the loudness and the true peak, in its closing summary', () => {
    const said = summary('-35.5', '-17.3')
    expect(parseLoudness(said)).toBe(-35.5)
    expect(parseMeasured(said)).toEqual({ loudness: -35.5, truePeak: -17.3 })
    expect(() => parseLoudness('Conversion failed!')).toThrow('how loud')
    expect(() => parseMeasured(said.replace('Peak:', 'Peek:'))).toThrow('how loud')
  })

  it('has that there was nothing to hear', () => {
    const silent = parseMeasured(summary('-70.0', '-inf'))
    expect(silent).toEqual({ loudness: -70, truePeak: -Infinity })
    expect(isSilent(silent)).toBe(true)
    expect(isSilent({ loudness: -69, truePeak: -40 })).toBe(false)
  })
})

describe('how much louder the copy is made', () => {
  it('is up to -19 LUFS for one channel and -16 for two, and what the last step takes', () => {
    expect(gainFor({ loudness: -35, truePeak: -17.3 }, MONO)).toBe(16.3)
    expect(gainFor({ loudness: -35, truePeak: -17.3 }, { channels: 2 })).toBe(19.3)
    expect(gainFor({ loudness: -12.34, truePeak: 0 }, MONO)).toBe(-6.36)
  })

  it('stops short where the peaks would have to be held back more than 12 dB', () => {
    // A faint recording with one bang: 27 dB would be needed, and 14 is the most
    expect(gainFor({ loudness: -46, truePeak: -4 }, MONO)).toBe(14)
    expect(gainFor({ loudness: -30, truePeak: -4 }, MONO)).toBe(11.3)
  })
})

describe('the MP3’s settings', () => {
  it('keep the source’s channels, rate and at least its bitrate', () => {
    const settings = (numberOfChannels: number, sampleRate: number, bitrate: number) => {
      const { channels, rate, kbps } = mp3Settings({ numberOfChannels, sampleRate, bitrate })
      return [channels, rate, kbps]
    }
    expect(settings(1, 44100, 96000)).toEqual([1, 44100, 96])
    // An average that's a hair over
    expect(settings(1, 44100, 96210.4)).toEqual([1, 44100, 96])
    expect(settings(1, 44100, 32000)).toEqual([1, 44100, 96])
    expect(settings(1, 44100, 100000)).toEqual([1, 44100, 112])
    expect(settings(2, 48000, 64000)).toEqual([2, 48000, 128])
    expect(settings(2, 44100, 256000)).toEqual([2, 44100, 256])
    // More than an MP3 can have
    expect(settings(6, 96000, 1_411_000)).toEqual([2, 48000, 320])
    expect(settings(1, 37800, 96000)).toEqual([1, 44100, 96])
    expect(settings(1, 22050, 192000)).toEqual([1, 22050, 160])
    expect(settings(1, 32000, 192000)).toEqual([1, 32000, 192])
  })
})

describe('the trim', () => {
  const trim = (startAt: number | null, endAt: number | null, duration: number | null = 2710) =>
    trimOf({ startAt, endAt }, duration)

  it('is where an editor says', () => {
    expect(trim(65, 2600)).toEqual({ start: 65, end: 2600 })
    expect(trim(65, null)).toEqual({ start: 65 })
    expect(trim(null, 2600)).toEqual({ end: 2600 })
    // To the thousandth, never as 1e-7
    expect(trim(65.12345, null)).toEqual({ start: 65.123 })
    // With no length to go by
    expect(trim(65, 2600, null)).toEqual({ start: 65, end: 2600 })
  })

  it('leaves out what cuts nothing off, or can’t work', () => {
    expect(trim(null, null)).toEqual({})
    expect(trimOf(undefined, 2710)).toEqual({})
    expect(trim(0, 2710)).toEqual({})
    // Past the end
    expect(trim(3000, null)).toEqual({})
    expect(trim(65, 3000)).toEqual({ start: 65 })
    // The end before the start, or too close to it
    expect(trim(2600, 65)).toEqual({})
    expect(trim(100, 109)).toEqual({})
    expect(trim(2705, null)).toEqual({})
    expect(trim(100, 110)).toEqual({ start: 100, end: 110 })
  })
})

describe('what a copy is made from', () => {
  const audio = {
    prefix: null,
    _objectKey: '6f1c2a40-1b2c-4d5e-8f90-123456789abc',
    filename: 'Sermon #3.mp3',
    filesize: 32_600_000,
    duration: 2710,
  }

  it('is the recipe, the file and the trim', () => {
    expect(originalKey(audio)).toBe('6f1c2a40-1b2c-4d5e-8f90-123456789abc/Sermon #3.mp3')
    expect(originalKey({ prefix: 'a', _objectKey: null, filename: 'b.mp3' })).toBe('a/b.mp3')
    expect(soundKey(audio)).toBe(
      `${RECIPE}|6f1c2a40-1b2c-4d5e-8f90-123456789abc/Sermon #3.mp3|32600000|-`,
    )
    expect(soundKey({ ...audio, sound: { startAt: 65, endAt: 2600 } })).toMatch(/\|65-2600$/)
    expect(soundKey({ ...audio, sound: { startAt: 65 } })).toMatch(/\|65-$/)
  })

  it('is the same for a trim that cuts nothing off, and the switch', () => {
    expect(soundKey({ ...audio, sound: { startAt: 0, endAt: 9999, useOriginal: true } })).toBe(
      soundKey(audio),
    )
  })
})

describe('the file in use', () => {
  const original = {
    url: '/api/sermon-audio/file/sermon.m4a',
    filename: 'sermon.m4a',
    filesize: 1000,
    duration: 60,
    mimeType: 'audio/mp4',
  }
  const cleaned = {
    file: 'cleaned/x.mp3',
    url: '/sermon-audio/cleaned/x.mp3',
    filesize: 900,
    duration: 50,
  }
  const asUploaded = {
    url: original.url,
    filesize: 1000,
    duration: 60,
    mimeType: 'audio/mp4',
    extension: '.m4a',
    cleaned: false,
  }

  it('is the copy once there is one', () => {
    expect(fileInUse(original)).toEqual(asUploaded)
    expect(fileInUse({ ...original, cleaned: { file: null } })).toEqual(asUploaded)
    expect(fileInUse({ ...original, cleaned, sound: { useOriginal: false } })).toEqual({
      url: cleaned.url,
      filesize: 900,
      duration: 50,
      mimeType: 'audio/mpeg',
      extension: '.mp3',
      cleaned: true,
    })
  })

  it('is the original where an editor chose it', () => {
    expect(fileInUse({ ...original, cleaned, sound: { useOriginal: true } })).toEqual(asUploaded)
  })
})
