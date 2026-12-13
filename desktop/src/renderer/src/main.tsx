import React from 'react'
import ReactDOM from 'react-dom/client'
import { App } from './App'
import { DesktopLyrics } from './player/DesktopLyrics'
import './styles/global.css'
import './styles/layout.css'
import './styles/library.css'
import './styles/player.css'
import './styles/stats.css'
import './styles/lyrics.css'
import './styles/background.css'
import './styles/online.css'
import './styles/home-stage.css'
import './styles/motion.css'

const isLyricsWindow = window.location.hash.startsWith('#/desktop-lyrics')
if (isLyricsWindow) document.documentElement.classList.add('is-lyrics-window')

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>{isLyricsWindow ? <DesktopLyrics /> : <App />}</React.StrictMode>
)
