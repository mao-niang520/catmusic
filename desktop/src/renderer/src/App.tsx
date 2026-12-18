import { useEffect, useRef, useState } from 'react'
import { TitleBar } from './components/TitleBar'
import { Sidebar } from './components/Sidebar'
import { PlayerBar } from './components/PlayerBar'
import { Overlays } from './components/Overlays'
import { Icon } from './components/Icon'
import { useLibrary } from './state/library'
import { usePlayer } from './state/player'
import { useWindowState } from './state/windowState'
import { navigate, parseHash, type Route } from './lib/router'
import { NowPlaying } from './player/NowPlaying'
import { LyricsSync } from './player/LyricsSync'
import { HomeView } from './views/HomeView'
import { SongsView } from './views/SongsView'
import { AlbumsView } from './views/AlbumsView'
import { ArtistsView } from './views/ArtistsView'
import { StatsView } from './views/StatsView'
import { OnlineView } from './views/OnlineView'
import { AlbumDetail } from './views/AlbumDetail'
import { ArtistDetail } from './views/ArtistDetail'
import { FavoritesView } from './views/FavoritesView'
import { RecentView } from './views/RecentView'
import { PlaylistView } from './views/PlaylistView'
import { SettingsView } from './views/SettingsView'
import { SearchView } from './views/SearchView'
import { Onboarding } from './views/Onboarding'

export function App(): JSX.Element {
  const ready = useLibrary((s) => s.ready)
  const tracks = useLibrary((s) => s.tracks)
  const accent = useLibrary((s) => s.settings.accent)
  const background = useLibrary((s) => s.settings.homeBackground)
  const backgroundImage = useLibrary((s) => s.backgroundImage)
  const minimized = useWindowState((s) => s.minimized)
  const [route, setRoute] = useState<Route>(() => parseHash())
  const [search, setSearch] = useState('')
  const contentRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--accent', accent)
    const value = accent.replace('#', '')
    const r = parseInt(value.slice(0, 2), 16)
    const g = parseInt(value.slice(2, 4), 16)
    const b = parseInt(value.slice(4, 6), 16)
    root.style.setProperty('--accent-soft', `rgba(${r}, ${g}, ${b}, 0.14)`)
  }, [accent])

  useEffect(() => {
    void useLibrary.getState().init()
    usePlayer.getState().hydrate()
    void window.catmusic.getBackground().then((image) => {
      if (image) useLibrary.getState().setBackgroundImage(image)
    })
    const onHash = (): void => setRoute(parseHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    return window.catmusic.window.onMinimized((value) => {
      useWindowState.getState().setMinimized(value)
    })
  }, [])

  useEffect(() => {
    if (!minimized) return
    // Give React one frame to unmount the WebGL/canvas layers before asking
    // Chromium to drop cached image tiles and transient renderer memory.
    const timer = window.setTimeout(() => window.catmusic.releaseMemory(), 700)
    return () => window.clearTimeout(timer)
  }, [minimized])

  useEffect(() => {
    if (!ready) return
    const state = useLibrary.getState()
    if (!state.demo || state.debugPlayIndex == null) return
    const ids = state.tracks.map((t) => t.id)
    if (ids.length === 0) return
    usePlayer.getState().playQueue(ids, state.debugPlayIndex)
    if (state.debugSeekSeconds != null) {
      const target = state.debugSeekSeconds
      window.setTimeout(() => usePlayer.getState().seek(target), 2600)
    }
    navigate('player')
  }, [ready])

  useEffect(() => {
    const value = search.trim()
    if (value.length > 0) {
      if (route.view !== 'search') navigate('search')
    } else if (route.view === 'search') {
      navigate('home')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null
      const typing =
        target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
      if (typing) return
      if (e.code === 'Space' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault()
        usePlayer.getState().toggle()
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'ArrowRight') {
        e.preventDefault()
        usePlayer.getState().next()
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'ArrowLeft') {
        e.preventDefault()
        usePlayer.getState().prev()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
        e.preventDefault()
        const id = usePlayer.getState().currentId
        if (id) useLibrary.getState().toggleFavorite(id)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const currentId = usePlayer((s) => s.currentId)
  const currentTitle = currentId ? tracks.find((t) => t.id === currentId)?.title ?? null : null
  useEffect(() => {
    document.title = currentTitle ? `${currentTitle} · Cat Music` : 'Cat Music'
  }, [currentTitle])

  const player = route.view === 'player'
  const showOnboarding = route.view === 'home' && tracks.length === 0
  const stageKey = player ? 'player' : showOnboarding ? 'onboarding' : `${route.view}:${route.id ?? ''}`

  useEffect(() => {
    if (contentRef.current) contentRef.current.scrollTop = 0
  }, [stageKey])

  if (!ready) {
    return (
      <div className="splash">
        <div className="splash-glow" />
        <div className="splash-mark">
          <Icon name="sparkles" size={28} />
        </div>
        <div className="splash-name">CAT MUSIC</div>
        <div className="splash-line" />
      </div>
    )
  }

  return (
    <div className={`app${player ? ' is-player' : ''}${minimized ? ' is-minimized' : ''}`}>
      <div
        className="app-bg"
        data-bg={background}
        style={
          background === 'custom' && backgroundImage
            ? { backgroundImage: `url("${backgroundImage}")` }
            : undefined
        }
      />
      <TitleBar search={search} onSearch={setSearch} />
      <div className="shell">
        {!player && <Sidebar route={route} />}
        <main ref={contentRef} className={`content${player ? ' content-player' : ''}`}>
          <div className={`view-stage${player ? ' is-player' : ''}`} key={stageKey}>
            {player ? (
              <NowPlaying />
            ) : showOnboarding ? (
              <Onboarding />
            ) : (
              <ViewSwitch route={route} search={search} />
            )}
          </div>
        </main>
      </div>
      <LyricsSync />
      {!player && <PlayerBar />}
      <Toast />
      <Overlays />
    </div>
  )
}

function ViewSwitch({ route, search }: { route: Route; search: string }): JSX.Element {
  switch (route.view) {
    case 'home':
      return <HomeView />
    case 'songs':
      return <SongsView />
    case 'albums':
      return <AlbumsView />
    case 'artists':
      return <ArtistsView />
    case 'stats':
      return <StatsView />
    case 'online':
      return <OnlineView />
    case 'album':
      return <AlbumDetail id={route.id ?? ''} />
    case 'artist':
      return <ArtistDetail id={route.id ?? ''} />
    case 'favorites':
      return <FavoritesView />
    case 'recent':
      return <RecentView />
    case 'playlist':
      return <PlaylistView id={route.id ?? ''} />
    case 'settings':
      return <SettingsView />
    case 'search':
      return <SearchView query={search} />
    default:
      return <HomeView />
  }
}

function Toast(): JSX.Element | null {
  const toast = useLibrary((s) => s.toast)
  const dismiss = useLibrary((s) => s.dismissToast)
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(dismiss, 2600)
    return () => window.clearTimeout(timer)
  }, [toast, dismiss])
  if (!toast) return null
  return (
    <div className={`toast ${toast.kind ?? 'info'}`} role="status">
      <span className="toast-dot" />
      {toast.message}
    </div>
  )
}
