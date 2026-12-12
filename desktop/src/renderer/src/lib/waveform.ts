const cache = new Map<string, Float32Array>()

/**
 * Decode the track at 8 kHz mono and reduce it to 360 peak buckets.
 * Decoding at a low sample rate keeps memory bounded even for long lossless files.
 */
export async function loadWaveform(id: string, url: string): Promise<Float32Array | null> {
  const hit = cache.get(id)
  if (hit) return hit
  try {
    const response = await fetch(url)
    if (!response.ok) return null
    const bytes = await response.arrayBuffer()
    if (bytes.byteLength > 160 * 1024 * 1024) return null
    const OfflineCtx = window.OfflineAudioContext || (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext
    if (!OfflineCtx) return null
    const ctx = new OfflineCtx(1, 1, 8000)
    const buffer = await ctx.decodeAudioData(bytes)
    const channel = buffer.getChannelData(0)
    const buckets = 360
    const peaks = new Float32Array(buckets)
    const step = Math.max(1, Math.floor(channel.length / buckets))
    let max = 0.0001
    for (let i = 0; i < buckets; i++) {
      const start = i * step
      const end = Math.min(channel.length, start + step)
      let peak = 0
      for (let j = start; j < end; j += 4) {
        const v = Math.abs(channel[j])
        if (v > peak) peak = v
      }
      peaks[i] = peak
      if (peak > max) max = peak
    }
    for (let i = 0; i < buckets; i++) peaks[i] = Math.pow(peaks[i] / max, 0.72)
    cache.set(id, peaks)
    return peaks
  } catch {
    return null
  }
}

export function waveformCacheSize(): number {
  return cache.size
}
