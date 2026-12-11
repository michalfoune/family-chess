export type UiTheme = 'dark' | 'light'

export type BoardThemeId = 'walnut' | 'tournament' | 'slate' | 'obsidian'

export type BoardTheme = {
  id: BoardThemeId
  name: string
  light: string
  dark: string
  lightCoord: string
  darkCoord: string
  lastMove: string
  selected: string
  hintDot: string
  hintRing: string
  dropHighlight: string
}

export const BOARD_THEMES: BoardTheme[] = [
  {
    id: 'walnut',
    name: 'Walnut',
    light: '#ecd9b9',
    dark: '#ae7f56',
    lightCoord: '#8b5e38',
    darkCoord: '#f4e8d3',
    lastMove: 'rgba(234, 179, 8, 0.42)',
    selected: 'rgba(34, 197, 94, 0.48)',
    hintDot: 'rgba(24, 24, 21, 0.24)',
    hintRing: 'rgba(24, 24, 21, 0.28)',
    dropHighlight: 'inset 0 0 0 3px rgba(255, 255, 255, 0.65)',
  },
  {
    id: 'tournament',
    name: 'Tournament',
    light: '#eeeed2',
    dark: '#769656',
    lightCoord: '#5b7a3d',
    darkCoord: '#f4f4df',
    lastMove: 'rgba(246, 246, 105, 0.56)',
    selected: 'rgba(246, 246, 105, 0.68)',
    hintDot: 'rgba(20, 24, 18, 0.22)',
    hintRing: 'rgba(20, 24, 18, 0.26)',
    dropHighlight: 'inset 0 0 0 3px rgba(255, 255, 255, 0.7)',
  },
  {
    id: 'slate',
    name: 'Slate',
    light: '#e2e6ea',
    dark: '#6d8295',
    lightCoord: '#4f6477',
    darkCoord: '#eef2f5',
    lastMove: 'rgba(250, 204, 21, 0.42)',
    selected: 'rgba(56, 189, 248, 0.46)',
    hintDot: 'rgba(15, 23, 42, 0.24)',
    hintRing: 'rgba(15, 23, 42, 0.28)',
    dropHighlight: 'inset 0 0 0 3px rgba(255, 255, 255, 0.7)',
  },
  {
    id: 'obsidian',
    name: 'Obsidian',
    light: '#a8adb7',
    dark: '#4c525f',
    lightCoord: '#343842',
    darkCoord: '#d7dbe2',
    lastMove: 'rgba(234, 179, 8, 0.36)',
    selected: 'rgba(74, 222, 128, 0.42)',
    hintDot: 'rgba(10, 12, 16, 0.34)',
    hintRing: 'rgba(10, 12, 16, 0.38)',
    dropHighlight: 'inset 0 0 0 3px rgba(255, 255, 255, 0.6)',
  },
]

const UI_THEME_KEY = 'fc.ui_theme'
const BOARD_THEME_KEY = 'fc.board_theme'
const SOUND_KEY = 'fc.sound'

export function loadUiTheme(): UiTheme {
  const saved = localStorage.getItem(UI_THEME_KEY)
  if (saved === 'light' || saved === 'dark') return saved
  return 'dark'
}

export function applyUiTheme(theme: UiTheme) {
  document.documentElement.dataset.theme = theme
  localStorage.setItem(UI_THEME_KEY, theme)
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#121210' : '#f6f4ef')
}

export function loadBoardTheme(): BoardThemeId {
  const saved = localStorage.getItem(BOARD_THEME_KEY) as BoardThemeId | null
  return BOARD_THEMES.some((t) => t.id === saved) ? (saved as BoardThemeId) : 'walnut'
}

export function saveBoardTheme(id: BoardThemeId) {
  localStorage.setItem(BOARD_THEME_KEY, id)
}

export function getBoardTheme(id: BoardThemeId): BoardTheme {
  return BOARD_THEMES.find((t) => t.id === id) ?? BOARD_THEMES[0]
}

export function loadSoundEnabled(): boolean {
  return localStorage.getItem(SOUND_KEY) !== 'off'
}

export function saveSoundEnabled(enabled: boolean) {
  localStorage.setItem(SOUND_KEY, enabled ? 'on' : 'off')
}
