import { useEffect } from 'react'
import { coverUrl } from '../lib/media'
import { useLibrary } from '../state/library'
import { usePlayer } from '../state/player'

/**
 * Streams the current playback state to the desktop-lyrics window.
 * Lives in the main window; the overlay never mounts the library.
 */
export function LyricsSync(): null {
  const currentId = usePlayer((s) => s.currentId)
  const playing = usePlayer((s) => s.playing)
  const track = useLibrary((s) =>
    currentId ? (s.tracks.find((t) => t.id === currentId) ?? s.online[currentId] ?? null) : null
  )
  const accent = useLibrary((s) => s.settings.accent)
  const translation = useLibrary((s) => s.settings.lyricsTranslation)
  const style = useLibrary((s) => s.settings.desktopLyricStyle)
  const color = useLibrary((s) => s.settings.desktopLyricColor)
  const fontSize = useLibrary((s) => s.settings.desktopLyricSize)
  const offsetMs = useLibrary((s) => s.settings.lyricsOffsetMs)

  useEffect(() => {
    const push = (): void => {
      void window.catmusic.syncLyrics({
        active: Boolean(currentId),
        trackId: currentId ?? '',
        title: track?.title ?? '',
        artist: track?.artist ?? '',
        playing: Boolean(currentId && playing),
        position: usePlayer.getState().position,
        duration: usePlayer.getState().duration,
        accent,
        cover: track?.cover ? coverUrl(track.cover) : null,
        translation,
        style,
        color,
        fontSize,
        offsetMs
      })
    }
    push()
    const timer = window.setInterval(push, 250)
    return () => window.clearInterval(timer)
  }, [currentId, track, accent, translation, playing, style, color, fontSize, offsetMs])

  return null
}
