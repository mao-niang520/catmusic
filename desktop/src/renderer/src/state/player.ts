import { create } from 'zustand'
import { coverUrl, trackUrl } from '../lib/media'
import { getTrack, useLibrary } from './library'

export type RepeatMode = 'off' | 'all' | 'one'

export interface PlayerState {
  queue: string[]
  index: number
  currentId: string | null
  playing: boolean
  position: number
  duration: number
  shuffle: boolean
  repeat: RepeatMode
  volume: number
  muted: boolean
  buffering: boolean
  error: string | null
  sleepEndsAt: number | null
  sleepRemaining: number
  sleepMinutes: number

  hydrate: () => void
  playQueue: (ids: string[], startIndex?: number) => void
  playTrack: (id: string, context?: string[]) => void
  toggle: () => void
  pause: () => void
  next: (auto?: boolean) => void
  prev: () => void
  seek: (seconds: number) => void
  setVolume: (value: number) => void
  toggleMute: () => void
  toggleShuffle: () => void
  cycleRepeat: () => void
  setSleepTimer: (minutes: number) => void
  clearSleepTimer: () => void
  clear: () => void
}

const audio = new Audio()
audio.preload = 'auto'
audio.crossOrigin = 'anonymous'

let ctx: AudioContext | null = null
let analyser: AnalyserNode | null = null
let gain: GainNode | null = null
let source: MediaElementAudioSourceNode | null = null
let freq: Uint8Array<ArrayBuffer> = new Uint8Array(1024)
let wave: Uint8Array<ArrayBuffer> = new Uint8Array(2048)
let volumeValue = 0.72
let pendingListenMs = 0
let lastPosition = 0
let listenFlushAt = 0
let volumePersistTimer: NodeJS.Timeout | null = null
let lastEnergy = { bass: 0, mid: 0, treble: 0, level: 0 }
let energyAt = 0
let fadeTimer: number | null = null
let fadeOutPending = false
let sleepTimer: number | null = null
let sleepDeadline = 0
let beginToken = 0

function ensureGraph(): void {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: 'playback' })
    source = ctx.createMediaElementSource(audio)
    analyser = ctx.createAnalyser()
    analyser.fftSize = 2048
    analyser.smoothingTimeConstant = 0.8
    gain = ctx.createGain()
    gain.gain.value = volumeValue
    source.connect(analyser)
    analyser.connect(gain)
    gain.connect(ctx.destination)
    freq = new Uint8Array(analyser.frequencyBinCount)
    wave = new Uint8Array(analyser.fftSize)
  }
  if (ctx.state === 'suspended') void ctx.resume()
}

function applyVolume(): void {
  const state = usePlayer.getState()
  const level = state.muted ? 0 : state.volume
  volumeValue = state.volume
  audio.volume = 1
  if (gain && ctx) {
    gain.gain.cancelScheduledValues(ctx.currentTime)
    gain.gain.setTargetAtTime(level, ctx.currentTime, 0.02)
  } else {
    audio.volume = level
  }
}

function targetLevel(): number {
  const state = usePlayer.getState()
  return state.muted ? 0 : state.volume
}

function fadeIn(ms: number): void {
  ensureGraph()
  if (fadeTimer != null) {
    window.clearTimeout(fadeTimer)
    fadeTimer = null
  }
  fadeOutPending = false
  const level = targetLevel()
  if (!gain || !ctx || ms <= 0) {
    if (gain) gain.gain.setValueAtTime(level, ctx?.currentTime ?? 0)
    return
  }
  gain.gain.cancelScheduledValues(ctx.currentTime)
  gain.gain.setValueAtTime(0.0001, ctx.currentTime)
  gain.gain.linearRampToValueAtTime(Math.max(0.0001, level), ctx.currentTime + ms / 1000)
}

function fadeOutThen(ms: number, done: () => void): void {
  if (fadeTimer != null) window.clearTimeout(fadeTimer)
  if (!gain || !ctx || ms <= 0) {
    done()
    return
  }
  gain.gain.cancelScheduledValues(ctx.currentTime)
  gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), ctx.currentTime)
  gain.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + ms / 1000)
  fadeTimer = window.setTimeout(() => {
    fadeTimer = null
    done()
  }, ms)
}

function pauseWithFade(): void {
  if (audio.paused) return
  if (fadeOutPending) return
  const ms = useLibrary.getState().settings.fadeOutMs
  fadeOutPending = true
  fadeOutThen(ms, () => {
    fadeOutPending = false
    audio.pause()
  })
}

function stopSleepTimer(): void {
  if (sleepTimer != null) {
    window.clearInterval(sleepTimer)
    sleepTimer = null
  }
  sleepDeadline = 0
}

function finishSleep(): void {
  stopSleepTimer()
  usePlayer.setState({ sleepEndsAt: null, sleepRemaining: 0 })
  useLibrary.getState().showToast('定时暂停 · 已暂停播放', 'info')
  if (!audio.paused) pauseWithFade()
}

function flushListening(force = false): void {
  const now = Date.now()
  if (pendingListenMs < 500) return
  if (!force && now - listenFlushAt < 10000) return
  const id = usePlayer.getState().currentId
  if (!id) return
  const amount = Math.floor(pendingListenMs)
  pendingListenMs -= amount
  listenFlushAt = now
  useLibrary.getState().addListening(id, amount)
}

function updateMediaSession(): void {
  if (!('mediaSession' in navigator)) return
  const state = usePlayer.getState()
  const track = getTrack(state.currentId)
  if (!track) {
    navigator.mediaSession.metadata = null
    return
  }
  const cover = coverUrl(track.cover)
  navigator.mediaSession.metadata = new MediaMetadata({
    title: track.title,
    artist: track.artist,
    album: track.album,
    artwork: cover ? [{ src: cover, sizes: '512x512', type: 'image/jpeg' }] : []
  })
  navigator.mediaSession.playbackState = state.playing ? 'playing' : 'paused'
}

function startSource(id: string, autoplay: boolean): void {
  const track = getTrack(id)
  audio.src = trackUrl(id)
  audio.load()
  if (track) useLibrary.getState().recordPlay(id)
  updateMediaSession()
  if (autoplay) {
    ensureGraph()
    fadeIn(useLibrary.getState().settings.fadeInMs)
    void audio
      .play()
      .then(() => {
        usePlayer.setState({ playing: true })
        updateMediaSession()
      })
      .catch((err: Error) => {
        usePlayer.setState({ playing: false, error: err.message })
      })
  }
}

function beginTrack(id: string, autoplay: boolean): void {
  const track = getTrack(id)
  const state = usePlayer.getState()
  const index = state.queue.indexOf(id)
  const token = ++beginToken
  usePlayer.setState({
    currentId: id,
    index: index >= 0 ? index : 0,
    position: 0,
    duration: track?.duration ?? 0,
    buffering: Boolean(track?.online && !track.path),
    error: null
  })
  lastPosition = 0
  pendingListenMs = 0
  if (track?.online && !track.path) {
    const source = track.online
    void window.catmusic
      .onlineResolve(source)
      .then(async (resolved) => {
        if (token !== beginToken) return
        if (resolved.lrc) await window.catmusic.saveOnlineLyrics(id, resolved.lrc)
        if (token !== beginToken) return
        useLibrary.getState().registerOnlineTrack({
          ...track,
          path: resolved.url,
          hasLyrics: Boolean(resolved.lrc),
          codec: resolved.ext.toUpperCase(),
          online: source
        })
        startSource(id, autoplay)
      })
      .catch((err: unknown) => {
        if (token !== beginToken) return
        const raw = err instanceof Error ? err.message : '在线歌曲解析失败'
        const message = raw
          .replace(/^Error invoking remote method '[^']+':\s*/i, '')
          .replace(/^Error:\s*/i, '')
        usePlayer.setState({ buffering: false, playing: false, error: message })
      })
    return
  }
  startSource(id, autoplay)
}

audio.addEventListener('playing', () => {
  usePlayer.setState({ playing: true, buffering: false })
  updateMediaSession()
})
audio.addEventListener('pause', () => {
  usePlayer.setState({ playing: false })
  updateMediaSession()
  flushListening(true)
})
audio.addEventListener('waiting', () => usePlayer.setState({ buffering: true }))
audio.addEventListener('canplay', () => usePlayer.setState({ buffering: false }))
audio.addEventListener('error', () => {
  const track = getTrack(usePlayer.getState().currentId)
  usePlayer.setState({
    playing: false,
    buffering: false,
    error: track ? `无法播放：${track.title}` : '播放失败'
  })
})
audio.addEventListener('loadedmetadata', () => {
  if (Number.isFinite(audio.duration)) usePlayer.setState({ duration: audio.duration })
})
audio.addEventListener('timeupdate', () => {
  if (sleepDeadline && Date.now() >= sleepDeadline) finishSleep()
  const position = audio.currentTime
  const state = usePlayer.getState()
  if (state.playing && position > lastPosition) {
    const delta = position - lastPosition
    if (delta < 2.5) pendingListenMs += delta * 1000
    flushListening()
  }
  lastPosition = position
  usePlayer.setState({ position, duration: Number.isFinite(audio.duration) ? audio.duration : state.duration })
})
audio.addEventListener('ended', () => {
  flushListening(true)
  const state = usePlayer.getState()
  if (state.repeat === 'one') {
    audio.currentTime = 0
    void audio.play()
  } else {
    state.next(true)
  }
})

export function audioEnergy(): { bass: number; mid: number; treble: number; level: number } {
  const now = performance.now()
  if (now - energyAt < 24) return lastEnergy
  energyAt = now
  if (!analyser) return lastEnergy
  analyser.getByteFrequencyData(freq)
  analyser.getByteTimeDomainData(wave)
  const nyquist = (ctx?.sampleRate ?? 44100) / 2
  const binHz = nyquist / freq.length
  const range = (from: number, to: number): number => {
    const start = Math.max(0, Math.floor(from / binHz))
    const end = Math.min(freq.length - 1, Math.ceil(to / binHz))
    let sum = 0
    for (let i = start; i <= end; i++) sum += freq[i]
    return sum / Math.max(1, end - start + 1) / 255
  }
  let sumSq = 0
  for (let i = 0; i < wave.length; i++) {
    const v = (wave[i] - 128) / 128
    sumSq += v * v
  }
  const level = Math.min(1, Math.sqrt(sumSq / wave.length) * 3.2)
  lastEnergy = {
    bass: range(24, 160),
    mid: range(160, 2000),
    treble: range(2000, 11000),
    level
  }
  return lastEnergy
}

export function audioTime(): number {
  return audio.currentTime
}

export function audioDuration(): number {
  return Number.isFinite(audio.duration) ? audio.duration : 0
}

export const usePlayer = create<PlayerState>((set, get) => ({
  queue: [],
  index: 0,
  currentId: null,
  playing: false,
  position: 0,
  duration: 0,
  shuffle: false,
  repeat: 'off',
  volume: volumeValue,
  muted: false,
  buffering: false,
  error: null,
  sleepEndsAt: null,
  sleepRemaining: 0,
  sleepMinutes: 30,

  hydrate: () => {
    const settings = useLibrary.getState().settings
    set({ volume: settings.volume, muted: settings.muted })
    applyVolume()
    if ('mediaSession' in navigator) {
      navigator.mediaSession.setActionHandler('play', () => get().toggle())
      navigator.mediaSession.setActionHandler('pause', () => get().pause())
      navigator.mediaSession.setActionHandler('previoustrack', () => get().prev())
      navigator.mediaSession.setActionHandler('nexttrack', () => get().next())
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') get().seek(details.seekTime)
      })
    }
  },

  playQueue: (ids, startIndex = 0) => {
    const clean = ids.filter(Boolean)
    if (clean.length === 0) return
    const index = Math.max(0, Math.min(clean.length - 1, startIndex))
    set({ queue: clean, index, shuffle: get().shuffle })
    beginTrack(clean[index], true)
  },

  playTrack: (id, context) => {
    if (context && context.length > 0) {
      const index = Math.max(0, context.indexOf(id))
      get().playQueue(context, index)
      return
    }
    const queue = get().queue.includes(id) ? get().queue : [...get().queue, id]
    const index = queue.indexOf(id)
    set({ queue, index })
    beginTrack(id, true)
  },

  toggle: () => {
    if (!get().currentId) return
    if (audio.paused) {
      ensureGraph()
      fadeIn(useLibrary.getState().settings.fadeInMs)
      void audio.play().then(() => set({ playing: true }))
    } else {
      pauseWithFade()
    }
  },

  pause: () => {
    pauseWithFade()
  },

  next: (auto = false) => {
    const state = get()
    if (state.queue.length === 0) return
    if (auto && state.repeat === 'one') {
      audio.currentTime = 0
      void audio.play()
      return
    }
    let nextIndex: number
    if (state.shuffle && state.queue.length > 1) {
      do {
        nextIndex = Math.floor(Math.random() * state.queue.length)
      } while (nextIndex === state.index)
    } else {
      nextIndex = state.index + 1
      if (nextIndex >= state.queue.length) {
        if (state.repeat === 'all' || !auto) nextIndex = 0
        else {
          set({ playing: false })
          audio.pause()
          audio.currentTime = 0
          return
        }
      }
    }
    set({ index: nextIndex })
    beginTrack(state.queue[nextIndex], true)
  },

  prev: () => {
    const state = get()
    if (state.queue.length === 0) return
    if (audio.currentTime > 3.5) {
      get().seek(0)
      return
    }
    let prevIndex = state.index - 1
    if (prevIndex < 0) prevIndex = state.repeat === 'all' ? state.queue.length - 1 : 0
    set({ index: prevIndex })
    beginTrack(state.queue[prevIndex], true)
  },

  seek: (seconds) => {
    const duration = audioDuration() || get().duration
    const target = Math.max(0, Math.min(seconds, duration - 0.05))
    if (Number.isFinite(target)) {
      audio.currentTime = target
      lastPosition = target
      set({ position: target })
    }
  },

  setVolume: (value) => {
    const clamped = Math.max(0, Math.min(1, value))
    set({ volume: clamped, muted: false })
    applyVolume()
    if (volumePersistTimer) clearTimeout(volumePersistTimer)
    volumePersistTimer = setTimeout(() => {
      useLibrary.getState().updateSettings({ volume: clamped, muted: false })
    }, 350)
  },

  toggleMute: () => {
    const muted = !get().muted
    set({ muted })
    applyVolume()
    useLibrary.getState().updateSettings({ muted })
  },

  toggleShuffle: () => set({ shuffle: !get().shuffle }),

  cycleRepeat: () => {
    const order: RepeatMode[] = ['off', 'all', 'one']
    const next = order[(order.indexOf(get().repeat) + 1) % order.length]
    set({ repeat: next })
  },

  setSleepTimer: (minutes) => {
    stopSleepTimer()
    if (!Number.isFinite(minutes) || minutes <= 0) {
      set({ sleepEndsAt: null, sleepRemaining: 0 })
      return
    }
    const deadline = Date.now() + minutes * 60_000
    sleepDeadline = deadline
    set({
      sleepEndsAt: deadline,
      sleepRemaining: minutes * 60_000,
      sleepMinutes: minutes
    })
    sleepTimer = window.setInterval(() => {
      const remaining = sleepDeadline - Date.now()
      if (remaining <= 0) {
        finishSleep()
        return
      }
      set({ sleepRemaining: remaining })
    }, 500)
    useLibrary.getState().showToast(`定时暂停 · ${minutes} 分钟后`, 'success')
  },

  clearSleepTimer: () => {
    stopSleepTimer()
    set({ sleepEndsAt: null, sleepRemaining: 0 })
  },

  clear: () => {
    audio.pause()
    audio.removeAttribute('src')
    set({ currentId: null, playing: false, queue: [], position: 0, duration: 0 })
  }
}))

export { audio as audioElement }
