import { create } from 'zustand'

interface WindowState {
  minimized: boolean
  setMinimized: (minimized: boolean) => void
}

/**
 * Tracks whether the main window is minimized. The main process owns the
 * BrowserWindow state and pushes changes over IPC so the UI can park expensive
 * canvas work while it is not visible.
 */
export const useWindowState = create<WindowState>((set) => ({
  minimized: false,
  setMinimized: (minimized) => set({ minimized })
}))
