/**
 * Appearance themes: Light, Dark, and the Darcula pair (the JetBrains IDE
 * palette, in its dark and a light reading variant).
 *
 * The palette itself lives in styles.css as CSS custom properties keyed off
 * `[data-theme]` on <html>; this module only owns the choice — which theme is
 * active, how it is persisted, and how it reaches the DOM. The choice is
 * separate from the document (its own localStorage key): it is browser chrome,
 * not content, and travels with the browser profile like the document does.
 */

export type ThemeId = 'light' | 'dark' | 'darcula-light' | 'darcula-dark'

/** The four palettes, in the order the top-bar picker lists them. */
export const THEMES: { id: ThemeId; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'darcula-light', label: 'Darcula Light' },
  { id: 'darcula-dark', label: 'Darcula Dark' },
]

const THEME_KEY = 'sdd-editor-prototype:theme'

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && THEMES.some(t => t.id === value)
}

/** The stored theme, or Light when nothing valid is stored (first run). */
export function loadTheme(): ThemeId {
  try {
    const stored = localStorage.getItem(THEME_KEY)
    if (isThemeId(stored)) return stored
  } catch {
    // storage blocked — fall through to the default
  }
  return 'light'
}

export function saveTheme(id: ThemeId): void {
  try {
    localStorage.setItem(THEME_KEY, id)
  } catch {
    // storage full or blocked — the theme still applies for this session
  }
}

/** Put the theme on <html>; the CSS tokens in styles.css hang off it. */
export function applyTheme(id: ThemeId): void {
  document.documentElement.dataset.theme = id
}

/** Apply the stored theme once at startup, before the first paint. */
export function initTheme(): ThemeId {
  const id = loadTheme()
  applyTheme(id)
  return id
}
