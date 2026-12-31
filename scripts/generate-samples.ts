/**
 * Writes the demo documents under `samples/` so they can be opened with
 * Load… without starting the app — run with:
 *
 *     npm run generate:samples
 *
 * The script is TypeScript; esbuild (a vite dependency) bundles it for node
 * first — see the npm script. The samples are generated from the very
 * builders the app seeds from, so the files and the built-in picker can
 * never drift apart.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
// The Markdown export converts the rich-text chapter with DOMParser and the
// DOM Node constants — browser APIs. jsdom is a devDependency (the tests run
// in it), so the generator borrows its globals instead of bundling one (see
// --external:jsdom in the npm script).
import { JSDOM } from 'jsdom'
import { kitchensinkDocument } from '../src/sampleKitchensink'
import { sampleDocument } from '../src/sample'
import { toMarkdown } from '../src/serialization'

const domWindow = new JSDOM('').window
globalThis.DOMParser = domWindow.DOMParser
globalThis.Node = domWindow.Node

mkdirSync('samples', { recursive: true })

const files: [string, ReturnType<typeof sampleDocument>][] = [
  ['kitchensink-member-registry', kitchensinkDocument()],
  ['order-lifecycle', sampleDocument()],
]

for (const [name, doc] of files) {
  writeFileSync(`samples/${name}.json`, JSON.stringify(doc, null, 2) + '\n')
  writeFileSync(`samples/${name}.md`, toMarkdown(doc))
  console.log(`wrote samples/${name}.json and samples/${name}.md`)
}