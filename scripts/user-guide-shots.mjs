/**
 * Captures the user guide screenshots (docs/images/) from the live app.
 *
 * Playwright is deliberately kept out of package.json — the repo stays lean;
 * install it ad hoc to regenerate the shots:
 *
 *   npm i --no-save playwright && npx playwright install chromium
 *   npm run dev                                  # in another terminal, if needed
 *   node scripts/user-guide-shots.mjs            # [base-url, default http://localhost:5173]
 *
 * The script loads the kitchensink sample through Load… (the canonical JSON
 * export — deterministic, no confirm dialog) and then walks the chapters
 * exactly the way docs/user-guide.adoc describes them, so the pictures and
 * the text can never contradict each other.
 *
 * If the Playwright CDN is unreachable, point CHROME_PATH at any Chromium
 * build (e.g. a Chrome for Testing zip) and the script drives that instead:
 *
 *   CHROME_PATH=/path/to/chrome node scripts/user-guide-shots.mjs
 */
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const BASE = process.argv[2] ?? 'http://localhost:5173'
const OUT = resolve(process.cwd(), 'docs', 'images')
const SAMPLE = resolve(process.cwd(), 'samples', 'kitchensink-member-registry.json')

mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {})
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 })

const shot = name => page.screenshot({ path: resolve(OUT, `${name}.png`) })
/** Wait until a Kroki-rendered diagram image has real pixels. */
const waitDiagram = () =>
  page
    .waitForFunction(
      () => [...document.querySelectorAll('img.diagram-svg')].some(img => img.naturalWidth > 0),
      null,
      { timeout: 30000 },
    )
    .then(() => page.waitForTimeout(300))
const waitCanvas = (min = 1) =>
  page.waitForFunction(n => document.querySelectorAll('.react-flow__node').length >= n, min, { timeout: 15000 })
const sidebar = label => page.locator('nav.sidebar button', { hasText: label }).first().click()
const tab = name => page.getByRole('tab', { name, exact: true }).click()
const closeModal = () => page.locator('.modal-backdrop [aria-label="Close"]').first().click()

// The kitchensink sample in, via Load… — the hidden file input takes the path.
await page.goto(BASE)
await page.waitForSelector('nav.sidebar')
await page.setInputFiles('input[type="file"]', SAMPLE)
await page.waitForFunction(() => document.querySelector('.title-input')?.value.includes('Kitchensink'), null, {
  timeout: 15000,
})
await page.waitForTimeout(600)

// 1 · the screen at a glance — top bar, sidebar status dots, chapter 1.
await shot('01-overview')

// 2 · the document check — the referee: issues per chapter and the next step.
await page.locator('button.issue-summary').click()
await page.waitForSelector('.modal-backdrop')
await page.waitForTimeout(300)
await shot('02-document-check')
await closeModal()
await page.waitForTimeout(200)

// 3 · use cases — the structured cards, then the rendered use case diagram.
await sidebar('3 · Use Cases')
await page.waitForTimeout(400)
await shot('03-use-cases')
await tab('Diagram')
await waitDiagram()
await shot('04-use-case-diagram')

// 4 · sequence diagrams — the structured tables, then the rendered view.
await sidebar('4 · Sequence Diagrams')
await page.waitForTimeout(400)
await shot('05-sequence-diagrams')
await tab('Rendered')
await waitDiagram()
await shot('06-sequence-rendered')

// 5 · data model — the ER canvas with badges and cardinality edges.
await sidebar('2 · Data Model')
await waitCanvas()
await page.waitForTimeout(500)
await shot('07-data-model')

// 6 · state machine — canvas, transition table, one simulated step.
await sidebar('5 · State Machine')
await waitCanvas()
await page.waitForTimeout(500)
await shot('08-state-machine')
await tab('Table')
await page.waitForTimeout(400)
await shot('09-transition-table')
await tab('Simulate')
await page.waitForTimeout(300)
await page.locator('button.primary', { hasText: 'Start in' }).click()
await page.waitForTimeout(400)
await page.locator('.sim-trigger.handled').first().click()
await page.waitForTimeout(600)
await shot('10-simulation')

// 7 · Petri model — places, bars, arcs and the initial marking.
await sidebar('7 · Petri Model')
await waitCanvas()
await page.waitForTimeout(500)
await shot('11-petri-model')

// 8 · the coupling map — the whole document as one graph.
await page.locator('button', { hasText: '🗺 Coupling map' }).click()
await page.waitForFunction(() => document.querySelectorAll('.cpl-node').length > 5, null, { timeout: 15000 })
await page.waitForTimeout(500)
await shot('12-coupling-map')
await page.keyboard.press('Escape')
await page.waitForTimeout(300)

// 9 · the export dialog — every form the document travels in.
await page.locator('button', { hasText: 'Export…' }).click()
await page.waitForSelector('.modal-backdrop')
await page.waitForTimeout(300)
await shot('13-export')

await browser.close()
console.log('done — docs/images/')
