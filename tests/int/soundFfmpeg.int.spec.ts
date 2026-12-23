// @vitest-environment node
// Cleaning up a few seconds of made-up sound with the real FFmpeg: the one FFMPEG_PATH names, or
// the computer's own. Skipped where there's none.
import { spawnSync } from 'child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs'
import { parseFile } from 'music-metadata'
import os from 'os'
import path from 'path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { FfmpegError, ffmpegPath, runFfmpeg } from '@/sermons/sound/ffmpeg'
import { listenTo, makeCleanedCopy, PlainError } from '@/sermons/sound/make'
import { cleanArgs, parseMeasured, parseWindowLine } from '@/sermons/sound/recipe'

// A few seconds each, but FFmpeg gives way to everything else, the other test files included
vi.setConfig({ testTimeout: 300_000 })

const hasFfmpeg = spawnSync(await ffmpegPath(), ['-version'], { windowsHide: true }).status === 0

describe.skipIf(!hasFfmpeg)('cleaning up with FFmpeg', () => {
  let dir: string
  const at = (name: string) => path.join(dir, name)

  beforeAll(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'cbc-sound-test-'))
  })
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  /**
   * Saves `seconds` of something like speech as `name`: a second and a half of tone, then half a
   * second's pause, over and over, with the room's noise under it all
   */
  const record = async (
    name: string,
    {
      seconds = 20,
      loud = '0.03',
      room = '0.0002*(random(0)*2-1)',
      output = ['-ac', '1', '-c:a', 'libmp3lame', '-b:a', '96k'],
    }: { seconds?: number; loud?: string; room?: string; output?: string[] } = {},
  ) => {
    const speech = `${loud}*sin(2*PI*300*t)*gt(mod(t,2),0.5)`
    const source = `aevalsrc='${speech}+${room}':s=44100:d=${seconds}`
    await runFfmpeg(['-hide_banner', '-nostdin', '-f', 'lavfi', '-i', source, ...output, at(name)])
    return at(name)
  }

  /** How loud a file's loudest moment is from `start` to `end`, in seconds, as dB */
  const loudest = async (file: string, start: number, end: number) => {
    let peak = -Infinity
    const filters =
      `atrim=${start}:${end},astats=metadata=1:measure_perchannel=none:` +
      'measure_overall=Peak_level,ametadata=mode=print:file=-'
    await runFfmpeg(['-hide_banner', '-nostdin', '-i', file, '-af', filters, '-f', 'null', '-'], {
      onLine: (line) => {
        peak = parseWindowLine(line).peak ?? peak
      },
    })
    return peak
  }

  it('raises a quiet recording to -19 LUFS, as an MP3 like it', async () => {
    const from = await record('quiet.mp3')
    const before = readFileSync(from)
    const copy = await makeCleanedCopy(from, at('quiet-copy.mp3'), {})
    expect(copy).toMatchObject({ duration: 20 })
    expect(copy.loudnessBefore).toBeLessThan(-30)
    expect(copy.loudnessAfter).toBeGreaterThan(-20)
    expect(copy.loudnessAfter).toBeLessThan(-18)
    expect(copy.filesize).toBe(statSync(at('quiet-copy.mp3')).size)

    // As anyone else would find it
    const after = await listenTo(at('quiet-copy.mp3'), {})
    expect(Math.abs(after.loudness - -19)).toBeLessThan(1.5)
    const { format } = await parseFile(at('quiet-copy.mp3'), { duration: true })
    expect(format).toMatchObject({
      container: 'MPEG',
      codec: 'MPEG 1 Layer 3',
      numberOfChannels: 1,
      sampleRate: 44100,
      bitrate: 96000,
    })
    // The original stays as it was
    expect(readFileSync(from).equals(before)).toBe(true)
  })

  it('turns the pauses down by 10 dB, and leaves the words alone', async () => {
    // Four seconds' pause in every ten, over a hum as deep as most of a room's noise is
    const from = await record('hum.mp3', {
      loud: '0.3*gt(mod(t,10),4)',
      room: '0.003*sin(2*PI*100*t)',
    })
    const { pausesBelow, settings } = await listenTo(from, {})
    await runFfmpeg(cleanArgs(from, at('turned-down.flac'), {}, pausesBelow, settings))
    await runFfmpeg(cleanArgs(from, at('left.flac'), {}, undefined, settings))
    const change = async (start: number, end: number) =>
      (await loudest(at('turned-down.flac'), start, end)) -
      (await loudest(at('left.flac'), start, end))
    expect(await change(11, 14)).toBeCloseTo(-10, 1)
    expect(await change(14.6, 20)).toBeCloseTo(0, 1)
  })

  it('brings the quiet parts up, however even the recording is', async () => {
    // Forty-five seconds of murmuring, then as long at full voice, 17 dB louder
    const uneven = await record('uneven.mp3', { seconds: 90, loud: 'if(lt(t,45),0.1,0.7)' })
    // Every fifth sentence said 10 dB more softly, which is too little to notice over the whole
    const soft = await record('soft.mp3', {
      seconds: 40,
      loud: 'if(lt(mod(t,10),2),0.01,0.0316)',
    })
    const apart = async (file: string, quiet: [number, number], loud: [number, number]) =>
      (await loudest(file, ...loud)) - (await loudest(file, ...quiet))
    await makeCleanedCopy(uneven, at('uneven-copy.mp3'), {})
    expect(await apart(uneven, [10, 30], [60, 80])).toBeGreaterThan(16)
    expect(await apart(at('uneven-copy.mp3'), [10, 30], [60, 80])).toBeLessThan(6)
    await makeCleanedCopy(soft, at('soft-copy.mp3'), {})
    expect(await apart(soft, [20, 22], [24, 28])).toBeGreaterThan(9)
    expect(await apart(at('soft-copy.mp3'), [20, 22], [24, 28])).toBeLessThan(7)
  })

  it('says how far it is, and has the whole recording’s picture early on', async () => {
    // Half of it silent, which the trim cuts off
    const from = await record('halves.mp3', { seconds: 60, loud: 'gt(t,30)*0.3', room: '0' })
    const said: (number | 'picture')[] = []
    let waveform: number[] = []
    const copy = await makeCleanedCopy(
      from,
      at('halves-copy.mp3'),
      { start: 30 },
      {
        onProgress: (percent) => said.push(percent),
        onWaveform: (picture) => {
          waveform = picture
          said.push('picture')
        },
      },
    )
    expect(copy.duration).toBe(30)

    const early = said.indexOf('picture')
    const percents = said.filter((each) => each !== 'picture')
    expect(percents).toEqual([...percents].sort((a, b) => a - b))
    expect(said.slice(0, early)).toContain(10)
    expect(Math.max(...percents.slice(0, early))).toBe(10)
    // Then each of the longer steps: the cleaning ends at 48, or a little before on one this short
    expect(percents.some((percent) => percent >= 40 && percent <= 48)).toBe(true)
    expect(percents.at(-1)).toBe(100)

    expect(waveform).toHaveLength(600)
    expect(waveform.every((each) => Number.isInteger(each) && each >= 0 && each <= 100)).toBe(true)
    expect(Math.max(...waveform.slice(0, 295))).toBe(0)
    // Its tone is at about -10 dB, but for the pauses
    expect(Math.max(...waveform.slice(305))).toBeGreaterThan(75)
    // What's cut off counts for nothing else: the copy is as loud as the part it keeps
    const kept = await listenTo(from, { start: 30 })
    expect(kept.loudness).toBe(copy.loudnessBefore)
    expect(kept.waveform).toEqual(waveform)
  })

  it('keeps the title and artist, and keeps the cleaned sound only beside the copy', async () => {
    const from = await record('tagged.mp3', {
      output: ['-metadata', 'title=Psalm 1', '-metadata', 'artist=A. Speaker', '-ac', '1'],
    })
    await makeCleanedCopy(from, at('tagged-copy.mp3'), {})
    const { common } = await parseFile(at('tagged-copy.mp3'))
    expect(common).toMatchObject({ title: 'Psalm 1', artist: 'A. Speaker' })
    expect(existsSync(at('tagged-copy.mp3.flac'))).toBe(true)
  })

  /** The highest a file gets between its samples too, in dBTP */
  const truePeak = async (file: string) =>
    parseMeasured(
      await runFfmpeg([
        ...['-hide_banner', '-nostdin', '-i', file],
        ...['-af', 'ebur128=framelog=quiet:peak=true', '-f', 'null', '-'],
      ]),
    ).truePeak

  it('never lets a peak near full volume, however sharp', async () => {
    // A click far above the rest, which the gain would otherwise raise past full volume
    const from = await record('clicks.mp3', { loud: 'if(lt(mod(t,5),0.002),0.9,0.02)' })
    const copy = await makeCleanedCopy(from, at('clicks-copy.mp3'), {})
    expect(copy.loudnessAfter).toBeLessThan(-18)
    expect(await truePeak(at('clicks-copy.mp3'))).toBeLessThanOrEqual(-1)
  })

  it('holds a clap’s peaks between the samples down too', async () => {
    // Ten milliseconds of noise at full volume every five seconds, over something like speech
    const source =
      "aevalsrc='if(lt(mod(t+2.3,5),0.01),random(1)*2-1,0.03*sin(2*PI*300*t)*gt(mod(t,2),0.5))':" +
      's=44100:d=20'
    await runFfmpeg([
      ...['-hide_banner', '-nostdin', '-f', 'lavfi', '-i', source],
      ...['-ac', '1', '-c:a', 'libmp3lame', '-b:a', '128k', at('claps.mp3')],
    ])
    await makeCleanedCopy(at('claps.mp3'), at('claps-copy.mp3'), {})
    expect(await truePeak(at('claps-copy.mp3'))).toBeLessThanOrEqual(-1)
  })

  it('cuts the ends off where an editor says', async () => {
    const from = await record('trimmed.mp3', { seconds: 30 })
    const copy = await makeCleanedCopy(from, at('trimmed-copy.mp3'), { start: 5, end: 17.5 })
    const { format } = await parseFile(at('trimmed-copy.mp3'), { duration: true })
    expect(Math.abs(format.duration! - 12.5)).toBeLessThan(0.1)
    expect(copy.duration).toBe(Math.round(format.duration!))
    expect((await listenTo(from, { start: 5 })).seconds).toBeCloseTo(25, 0)
  })

  it('keeps a stereo recording in stereo, at -16 LUFS', async () => {
    const from = await record('stereo.mp3', {
      output: ['-ac', '2', '-ar', '48000', '-c:a', 'libmp3lame', '-b:a', '160k'],
    })
    const copy = await makeCleanedCopy(from, at('stereo-copy.mp3'), {})
    expect(Math.abs(copy.loudnessAfter - -16)).toBeLessThan(1)
    const { format } = await parseFile(at('stereo-copy.mp3'))
    expect(format).toMatchObject({ numberOfChannels: 2, sampleRate: 48000, bitrate: 160000 })
  })

  it('makes an MP3 of an M4A', async () => {
    const from = await record('phone.m4a', { output: ['-ac', '1', '-c:a', 'aac', '-b:a', '64k'] })
    const copy = await makeCleanedCopy(from, at('phone-copy.mp3'), {})
    expect(copy.duration).toBe(20)
    const { format } = await parseFile(at('phone-copy.mp3'))
    expect(format).toMatchObject({ container: 'MPEG', numberOfChannels: 1, sampleRate: 44100 })
  })

  it('cleans up a 96 kHz M4A, whose rate music-metadata can’t read', async () => {
    const from = await record('studio.m4a', { output: ['-ar', '96000', '-c:a', 'aac'] })
    const copy = await makeCleanedCopy(from, at('studio-copy.mp3'), {})
    expect(copy.duration).toBe(20)
    const { format } = await parseFile(at('studio-copy.mp3'))
    expect(format).toMatchObject({ container: 'MPEG', sampleRate: 48000 })
  })

  it('brings more than two channels to the same loudness as two', async () => {
    const from = await record('surround.m4a', {
      output: ['-af', 'pan=5.1|c0=c0|c1=c0|c2=c0|c3=c0|c4=c0|c5=c0', '-c:a', 'aac'],
    })
    const copy = await makeCleanedCopy(from, at('surround-copy.mp3'), {})
    expect(Math.abs(copy.loudnessAfter - -16)).toBeLessThan(1)
    expect((await parseFile(at('surround-copy.mp3'))).format.numberOfChannels).toBe(2)
  })

  it('says in plain words why it can’t', async () => {
    const failure = (from: string) =>
      makeCleanedCopy(from, at('never.mp3'), {}).then(
        () => 'made',
        (err: unknown) => (err instanceof PlainError ? err.message : err),
      )
    const unreadable = 'The file couldn’t be read as a recording.'
    writeFileSync(at('notes.mp3'), 'Sermon notes, not a sermon. '.repeat(2000))
    expect(await failure(at('notes.mp3'))).toBe(unreadable)
    // A sound file, but of a kind the site doesn't take, so FFmpeg won't open it
    const wav = await record('voice.wav', { output: ['-c:a', 'pcm_s16le'] })
    writeFileSync(at('really-wav.mp3'), readFileSync(wav))
    expect(await failure(at('really-wav.mp3'))).toBe(unreadable)

    const silent = await record('silent.mp3', { loud: '0', room: '0' })
    expect(await failure(silent)).toBe('There’s no sound in it.')

    // Cut off a third of the way through, though it still says how long it was
    const whole = readFileSync(await record('whole.mp3', { seconds: 60 }))
    writeFileSync(at('cut-short.mp3'), whole.subarray(0, Math.round(whole.length / 3)))
    expect(await failure(at('cut-short.mp3'))).toMatch(
      /^Only 0:(19|20) of its 1:00 could be read\.$/,
    )
  })

  it('stops at once when told to', async () => {
    const stop = new AbortController()
    const reason = new Error('Changed meanwhile')
    // An hour of it, which takes far longer than this test may
    const forever = ['-hide_banner', '-nostdin', '-re', '-f', 'lavfi', '-i', 'sine=d=3600']
    const running = runFfmpeg([...forever, '-f', 'null', '-'], { signal: stop.signal })
    setTimeout(() => stop.abort(reason), 300)
    await expect(running).rejects.toBe(reason)
    await expect(runFfmpeg(forever, { signal: stop.signal })).rejects.toBe(reason)
  })

  it('says why FFmpeg failed', async () => {
    const failed = runFfmpeg([
      '-hide_banner',
      '-nostdin',
      '-i',
      at('missing.mp3'),
      '-f',
      'null',
      '-',
    ])
    await expect(failed).rejects.toBeInstanceOf(FfmpegError)
    await expect(failed).rejects.toThrow('No such file')
  })
})
