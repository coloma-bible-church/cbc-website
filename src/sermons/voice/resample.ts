/**
 * Resampling to the model's 16 kHz with a windowed-sinc filter, which also cuts what 16 kHz can't
 * hold (above 8 kHz) instead of folding it back in. The filter is worked out once per input rate
 * at 512 fractional offsets, so each sample costs only multiplications.
 */

export const MODEL_RATE = 16000

const PHASES = 512
// Taps each side of a sample, per input sample in an output sample's span
const WIDTH = 16

type Filter = { ratio: number; half: number; taps: Float32Array[] }
const filters = new Map<number, Filter>()

function filterFor(inRate: number): Filter {
  const found = filters.get(inRate)
  if (found) return found
  const ratio = inRate / MODEL_RATE
  // The cutoff, as a fraction of the input rate: 8 kHz, or the input's own Nyquist when lower
  const cutoff = Math.min(1, MODEL_RATE / inRate)
  const half = Math.ceil(WIDTH * Math.max(1, ratio))
  const taps: Float32Array[] = []
  for (let phase = 0; phase <= PHASES; phase++) {
    const fraction = phase / PHASES
    const row = new Float32Array(2 * half)
    for (let j = 0; j < 2 * half; j++) {
      // The distance from the output sample to input sample (floor(center) - half + 1 + j)
      const t = j - half + 1 - fraction
      const x = Math.PI * cutoff * t
      const sinc = x === 0 ? 1 : Math.sin(x) / x
      const window = 0.5 + 0.5 * Math.cos((Math.PI * t) / half)
      row[j] = Math.abs(t) < half ? cutoff * sinc * window : 0
    }
    taps.push(row)
  }
  const filter = { ratio, half, taps }
  filters.set(inRate, filter)
  return filter
}

/** Samples at `inRate` as samples at 16 kHz */
export function resampleTo16k(input: Float32Array, inRate: number): Float32Array {
  if (inRate === MODEL_RATE) return input
  const { ratio, half, taps } = filterFor(inRate)
  const output = new Float32Array(Math.floor(input.length / ratio))
  for (let n = 0; n < output.length; n++) {
    const center = n * ratio
    const base = Math.floor(center)
    const row = taps[Math.round((center - base) * PHASES)]
    const first = base - half + 1
    let sum = 0
    for (let j = 0; j < row.length; j++) {
      const k = first + j
      if (k >= 0 && k < input.length) sum += input[k] * row[j]
    }
    output[n] = sum
  }
  return output
}
