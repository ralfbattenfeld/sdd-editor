import { describe, expect, it } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import App from './App'
import { useSdd } from './store'
import { migrateDocument } from './migrate'

// The old v1 sample document, exactly as the previous app version persisted it.
const V1_DOC = {
  title: 'Functional Specification: Order Lifecycle',
  chapters: {
    intro: '<h2>Overview</h2><p>A customer can place an order…</p>',
    usecases: `
<h2>Use Cases</h2>
<h3>UC-01 · Place order</h3>
<p><strong>Actor:</strong> Customer · <strong>Trigger:</strong> customer checks out</p>
<p><strong>Main flow:</strong> the customer reviews the cart and checks out</p>
<p><strong>Extensions:</strong> 3a. payment declined → cancelled</p>
<h3>UC-02 · Cancel order</h3>
<p><strong>Actor:</strong> Customer · <strong>Trigger:</strong> customer cancels</p>
`,
    rules: `
<h2>Functional Rules</h2>
<ul>
  <li><strong>BR-01</strong> — An order is only created if all items are in stock. <em>(Source: stakeholder decision 2026-11-04)</em></li>
</ul>
<h2>Non-functional Requirements</h2>
<ul>
  <li>Payment confirmation must be processed within 15 minutes.</li>
</ul>
`,
  },
  machine: {
    name: 'Order lifecycle',
    states: [
      { id: 'st-created', name: 'Created', description: '', initial: true, final: false, position: { x: 80, y: 220 } },
      { id: 'st-paid', name: 'Paid', description: '', initial: false, final: false, position: { x: 420, y: 220 } },
    ],
    transitions: [
      { id: 't-01', source: '__start__', target: 'st-created', trigger: 'Order placed', guard: '', action: '', useCase: 'UC-01', testRef: 'TC-01' },
      { id: 't-02', source: 'st-created', target: 'st-paid', trigger: 'Payment confirmed', guard: '', action: '', useCase: 'UC-01', testRef: 'TC-02' },
    ],
  },
}

describe('App smoke with a v1 document in localStorage', () => {
  it('migrates and renders', () => {
    // the store initializes at import time, so feed the migrated v1 doc the
    // same way the store's loadInitialDoc() would
    const migrated = migrateDocument(V1_DOC)
    expect(migrated).not.toBeNull()
    useSdd.getState().loadDoc(migrated!)

    const { container } = render(<App />)
    expect(container.textContent).toContain('SDD chapters')

    // chapter 2 must show the migrated use case
    const buttons = Array.from(container.querySelectorAll('button'))
    const usecasesButton = buttons.find(b => b.textContent?.includes('2 · Use Cases'))
    expect(usecasesButton).toBeDefined()
    fireEvent.click(usecasesButton as HTMLButtonElement)
    // the UC fields are <input>s — their values are not textContent
    const refInputs = Array.from(container.querySelectorAll<HTMLInputElement>('input.uc-ref'))
    const titles = Array.from(container.querySelectorAll<HTMLInputElement>('input.uc-title'))
    expect(refInputs.map(i => i.value)).toEqual(['UC-01', 'UC-02'])
    expect(titles.map(i => i.value)).toEqual(['Place order', 'Cancel order'])

    // chapter 5 must show the migrated rule
    const rulesButton = buttons.find(b => b.textContent?.includes('5 · Functional Rules'))
    fireEvent.click(rulesButton as HTMLButtonElement)
    const ruleRef = container.querySelector<HTMLInputElement>('input.rule-ref')
    expect(ruleRef?.value).toBe('BR-01')
    expect(container.textContent).toContain('An order is only created if all items are in stock.')
  })
})
