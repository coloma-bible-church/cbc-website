// @vitest-environment node
// Cleaning up a few seconds of made-up sound with the real FFmpeg: the one FFMPEG_PATH names, or
// the computer's own. Skipped where there's none.
import { spawnSync } from 'child_process'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs'
import { parseFile } from 'music-metadata'
import os from 'os'
import path from 'path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { FfmpegError, ffmpegPath, runFfmpeg } from '@/sermons/sound/ffmpeg'
import { listenTo, makeCleanedCopy, PlainError } from '@/sermons/sound/make'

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
   * second's pause, over and over, with a hiss under it all
   */
  const record = async (
    name: string,
    {
      seconds = 20,
      loud = '0.03',
      hiss = 0.0002,
      output = ['-ac', '1', '-c:a', 'libmp3lame', '-b:a', '96k'],
    }: { seconds?: number; loud?: string; hiss?: number; output?: string[] } = {},
  ) => {
    const speech = `${loud}*sin(2*PI*300*t)*gt(mod(t,2),0.5)`
    const source = `aevalsrc='${speech}+${hiss}*(random(0)*2-1)':s=44100:d=${seconds}`
    await runFfmpeg(['-hide_banner', '-nostdin', '-f', 'lavfi', '-i', source, ...output, at(name)])
    return at(name)
  }

  it('raises a quiet recording to -19 LUFS, as an MP3 like it', async () => {
    const from = await record('quiet.mp3')
    const before = readFileSync(from)
    const copy = await makeCleanedCopy(from, at('quiet-copy.mp3'), {})
    expect(copy).toMatchObject({ duration: 20, noiseReduced: false, leveled: false })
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

  it('reduces noise only where the pauses are noisy, and levels only what swings widely', async () => {
    const hissy = await listenTo(await record('hissy.mp3', { hiss: 0.004 }), {})
    expect(hissy.noiseFloor).toBeGreaterThan(-55)
    expect(hissy.steps).toEqual({ reduceNoise: true, level: false })

    // Forty-five seconds of murmuring, then as long at full voice
    const uneven = await record('uneven.mp3', {
      seconds: 90,
      loud: 'if(lt(t,45),0.1,0.7)',
      hiss: 0.002,
    })
    const copy = await makeCleanedCopy(uneven, at('uneven-copy.mp3'), {})
    expect(copy).toMatchObject({ duration: 90, noiseReduced: true, leveled: true })
    const [before, after] = [await listenTo(uneven, {}), await listenTo(at('uneven-copy.mp3'), {})]
    expect(before.range).toBeGreaterThan(11)
    expect(after.range).toBeLessThan(before.range - 5)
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

    const silent = await record('silent.mp3', { loud: '0', hiss: 0 })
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
