import type { ReactNode } from 'react'

/**
 * The "start here" card empty chapters show: two or three bullets that say
 * what belongs in the chapter and how it connects to the others, plus the
 * button(s) that start it. Part of the guided workflow for business analysts
 * (README → "Authoring workflow") — the sidebar dots and the document check's
 * next-step suggestion point at the same order.
 */
export function StartHere({ title, bullets, actions }: {
  title: string
  bullets: string[]
  actions?: ReactNode
}) {
  return (
    <div className="start-here">
      <h3>✦ {title}</h3>
      <ul>
        {bullets.map(bullet => <li key={bullet}>{bullet}</li>)}
      </ul>
      {actions && <div className="start-here-actions">{actions}</div>}
    </div>
  )
}