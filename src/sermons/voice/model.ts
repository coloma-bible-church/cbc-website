import { createHash } from 'crypto'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import os from 'os'
import path from 'path'

import type { InferenceSession } from 'onnxruntime-node'

/**
 * The speaker-recognition model: SpeechBrain's ECAPA exported by scripts/voice/export-model.py and
 * stored by the Voice model workflow in the audio account's private voice-models container, named
 * by its SHA-256. It takes exactly SECONDS of 16 kHz audio and gives a 192-number voiceprint.
 * Changing it: build the new one with the workflow and put its SHA-256 here, then, once that's
 * deployed, run scripts/voiceprints.ts: the old model's voiceprints aren't compared with the new.
 */
export const VOICE_MODEL = {
  sha256: '9cb6e1d9bfe5b9822489dfc1c12b1f814380e6364a10e54cd5daded89a53030d',
  seconds: 10,
  dimensions: 192,
} as const

export const MODEL_FILE = `ecapa-${VOICE_MODEL.sha256}.onnx`
const CONTAINER = 'voice-models'
// Let go of the model after this long unused: it holds a few hundred MB
const IDLE_MS = 15 * 60_000

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

/**
 * The model's bytes: VOICE_MODEL_PATH's file as it is (for development and tests), or the pinned
 * file, kept after its first download in VOICE_MODEL_CACHE (the temporary folder by default) and
 * checked against its SHA-256
 */
async function modelBytes(): Promise<Uint8Array> {
  const local = process.env.VOICE_MODEL_PATH
  if (local) return readFileSync(local)
  const cached = path.join(process.env.VOICE_MODEL_CACHE || os.tmpdir(), MODEL_FILE)
  if (existsSync(cached)) {
    const bytes = readFileSync(cached)
    if (sha256(bytes) === VOICE_MODEL.sha256) return bytes
  }
  const connection = process.env.AZURE_AUDIO_CONNECTION_STRING
  if (!connection)
    throw new Error('No voice model: set VOICE_MODEL_PATH or AZURE_AUDIO_CONNECTION_STRING')
  const { BlobServiceClient } = await import('@azure/storage-blob')
  const blob = BlobServiceClient.fromConnectionString(connection)
    .getContainerClient(CONTAINER)
    .getBlobClient(MODEL_FILE)
  const bytes = await blob.downloadToBuffer()
  if (sha256(bytes) !== VOICE_MODEL.sha256) {
    throw new Error(`${CONTAINER}/${MODEL_FILE} isn't the file its name says`)
  }
  writeFileSync(cached, bytes)
  return bytes
}

let session: Promise<InferenceSession> | undefined
let idle: ReturnType<typeof setTimeout> | undefined
// Runs one at a time: the model already uses every core, and two at once would double its memory
let queue: Promise<unknown> = Promise.resolve()

function loaded(): Promise<InferenceSession> {
  session ??= (async () => {
    const ort = await import('onnxruntime-node')
    return ort.InferenceSession.create(await modelBytes())
  })().catch((err) => {
    session = undefined
    throw err
  })
  return session
}

/** Lets go of the model now; the next voiceprint loads it again, from where it's set to come from */
export async function releaseVoiceModel() {
  if (idle) clearTimeout(idle)
  const done = session
  session = undefined
  await (await done?.catch(() => undefined))?.release()
}

function releaseLater() {
  if (idle) clearTimeout(idle)
  idle = setTimeout(releaseVoiceModel, IDLE_MS)
  idle.unref?.()
}

/** The voiceprint of exactly VOICE_MODEL.seconds of 16 kHz audio, at length 1 */
export function embed(audio: Float32Array): Promise<Float32Array> {
  const run = queue.then(async () => {
    const model = await loaded()
    const ort = await import('onnxruntime-node')
    const { voiceprint } = await model.run({
      audio: new ort.Tensor('float32', audio, [1, audio.length]),
    })
    releaseLater()
    const v = voiceprint.data as Float32Array
    let length = 0
    for (const x of v) length += x * x
    length = Math.sqrt(length)
    // Silence gives nothing to compare
    return length > 0 ? v.map((x) => x / length) : v
  })
  queue = run.catch(() => undefined)
  return run
}
