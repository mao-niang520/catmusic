export type View =
  | 'home'
  | 'songs'
  | 'albums'
  | 'artists'
  | 'album'
  | 'artist'
  | 'favorites'
  | 'recent'
  | 'playlist'
  | 'settings'
  | 'search'
  | 'stats'
  | 'online'
  | 'player'

export interface Route {
  view: View
  id?: string
}

export function parseHash(hash = window.location.hash): Route {
  const raw = hash.replace(/^#\/?/, '')
  if (!raw) return { view: 'home' }
  const [head, ...rest] = raw.split('/')
  const id = rest.length > 0 ? decodeURIComponent(rest.join('/')) : undefined
  const views: View[] = [
    'home',
    'songs',
    'albums',
    'artists',
    'album',
    'artist',
    'favorites',
    'recent',
    'playlist',
    'settings',
    'search',
    'stats',
    'online',
    'player'
  ]
  if (views.includes(head as View)) return { view: head as View, id }
  return { view: 'home' }
}

export function navigate(view: View, id?: string): void {
  window.location.hash = id ? `#/${view}/${encodeURIComponent(id)}` : `#/${view}`
}

export function isMainView(view: View): boolean {
  return view !== 'player'
}
