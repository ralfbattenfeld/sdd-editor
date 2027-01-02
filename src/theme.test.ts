import { afterEach, describe, expect, it } from 'vitest'
import { applyTheme, initTheme, isThemeId, loadTheme, saveTheme, THEMES } from './theme'

// The theme lives on its own localStorage key and on <html data-theme>; both
// are browser chrome, so the tests reset them around every case.
afterEach(() => {
  localStorage.clear()
  delete document.documentElement.dataset.theme
})

describe('theme', () => {
  it('offers the four palettes in picker order', () => {
    expect(THEMES.map(t => t.id)).toEqual(['light', 'dark', 'darcula-light', 'darcula-dark'])
    expect(THEMES.map(t => t.label)).toEqual(['Light', 'Dark', 'Darcula Light', 'Darcula Dark'])
  })

  it('defaults to light when nothing is stored', () => {
    expect(loadTheme()).toBe('light')
  })

  it('round-trips a choice through storage', () => {
    for (const theme of THEMES) {
      saveTheme(theme.id)
      expect(loadTheme()).toBe(theme.id)
    }
  })

  it('ignores a stored value that is not a known theme', () => {
    localStorage.setItem('sdd-editor-prototype:theme', 'solarized')
    expect(loadTheme()).toBe('light')
    expect(isThemeId('solarized')).toBe(false)
    expect(isThemeId('darcula-dark')).toBe(true)
  })

  it('applyTheme puts the palette on <html>', () => {
    applyTheme('darcula-dark')
    expect(document.documentElement.dataset.theme).toBe('darcula-dark')
    applyTheme('light')
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('initTheme applies the stored theme and reports it', () => {
    saveTheme('dark')
    expect(initTheme()).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
  })
})
