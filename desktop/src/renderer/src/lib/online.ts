import type { OnlineTrack, Track } from '@shared/types'

export function onlineKey(track: OnlineTrack): string {
  return `${track.source}:${track.id}`
}

export function onlinePlayerId(track: OnlineTrack): string {
  return `online-${track.source}-${track.id}`
}

export function onlinePlaceholder(track: OnlineTrack): Track {
  return {
    id: onlinePlayerId(track),
    path: '',
    title: track.title,
    artist: track.artist,
    album: track.album,
    albumArtist: track.artist,
    duration: track.duration,
    trackNo: null,
    discNo: null,
    year: null,
    genre: [],
    cover: track.cover,
    hasLyrics: false,
    codec: null,
    bitrate: null,
    sampleRate: null,
    size: 0,
    mtime: Date.now(),
    addedAt: Date.now(),
    online: track
  }
}

export function isOnlineTrack(track: Track | undefined | null): boolean {
  return Boolean(track?.online)
}
