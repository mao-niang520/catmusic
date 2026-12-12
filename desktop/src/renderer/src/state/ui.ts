import { create } from 'zustand'
import type { IconName } from '../components/Icon'

export interface MenuItem {
  label?: string
  icon?: IconName
  onSelect?: () => void
  danger?: boolean
  checked?: boolean
  disabled?: boolean
  separator?: boolean
  heading?: boolean
}

export interface PromptConfig {
  title: string
  label?: string
  placeholder?: string
  initial?: string
  confirmLabel?: string
  multiline?: boolean
  onSubmit: (value: string) => void
}

export interface ConfirmConfig {
  title: string
  message: string
  confirmLabel?: string
  danger?: boolean
  onConfirm: () => void
}

interface UIState {
  menu: { x: number; y: number; items: MenuItem[] } | null
  prompt: PromptConfig | null
  confirm: ConfirmConfig | null
  openMenu: (x: number, y: number, items: MenuItem[]) => void
  closeMenu: () => void
  openPrompt: (config: PromptConfig) => void
  closePrompt: () => void
  openConfirm: (config: ConfirmConfig) => void
  closeConfirm: () => void
}

export const useUI = create<UIState>((set) => ({
  menu: null,
  prompt: null,
  confirm: null,
  openMenu: (x, y, items) => set({ menu: { x, y, items } }),
  closeMenu: () => set({ menu: null }),
  openPrompt: (prompt) => set({ prompt }),
  closePrompt: () => set({ prompt: null }),
  openConfirm: (confirm) => set({ confirm }),
  closeConfirm: () => set({ confirm: null })
}))
