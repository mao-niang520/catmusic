import type { CatMusicApi } from './index'

declare global {
  interface Window {
    catmusic: CatMusicApi
  }
}

export {}
