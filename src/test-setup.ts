/**
 * jsdom has no layout engine: stub the geometry APIs that ProseMirror's view
 * (via TipTap) touches whenever a transaction moves the selection.
 *
 * jsdom detects as "Gecko" (its UA contains "KHTML, like Gecko"), so
 * ProseMirror queries caret geometry through a Range — and jsdom implements
 * neither `Range.getClientRects` nor `Range.getBoundingClientRect`.
 *
 * Real browsers implement all of these — this is purely a test-environment
 * shim, it never ships to the app.
 */
const fakeRect = {
  x: 0,
  y: 0,
  width: 0,
  height: 0,
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  toJSON: () => ({}),
} as DOMRect

const emptyRectList = () =>
  Object.assign([], { item: () => null }) as unknown as DOMRectList

// Loose record casts: TS narrows the prototypes to `never` inside the
// negative `in` branches, because lib.dom declares these properties.
const elementProto = Element.prototype as unknown as Record<string, unknown>
if (!('getClientRects' in elementProto)) {
  elementProto.getClientRects = function (): DOMRectList {
    return Object.assign([fakeRect], {
      item: (index: number) => (index === 0 ? fakeRect : null),
    }) as unknown as DOMRectList
  }
}

const rangeProto = Range.prototype as unknown as Record<string, unknown>
if (!('getClientRects' in rangeProto)) {
  rangeProto.getClientRects = emptyRectList
}
if (!('getBoundingClientRect' in rangeProto)) {
  rangeProto.getBoundingClientRect = function (): DOMRect {
    return fakeRect
  }
}

// React Flow measures viewport and nodes with ResizeObserver — jsdom has no
// such API, and the coupling-map smoke test mounts a real ReactFlow graph.
if (!('ResizeObserver' in globalThis)) {
  globalThis.ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  } as unknown as typeof ResizeObserver
}