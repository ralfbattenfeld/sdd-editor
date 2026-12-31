import { derivePetriFromMachine } from './petri'
import type { DocumentModel, PetriModel } from './types'

/**
 * Sample document seeded from `my-sdd/examples/order-lifecycle.md` —
 * the worked example of the functional-spec template. Chapter 2 carries the
 * logical data model of the webshop (Customer / Order / OrderItem / Product —
 * the ids follow the sequential scheme the importers assign, so export →
 * import stays deep-equal); chapters 3, 4 and 6 are structured (use cases,
 * sequence diagrams, business rules); the UC/BR references tie them to the
 * state machine's transition columns. Chapter 7's Petri model is derived from
 * the machine (the standard embedding) — it shows the same lifecycle in
 * token-flow notation, conflicts included.
 */
export function sampleDocument(): DocumentModel {
  const doc: Omit<DocumentModel, 'petri'> = {
    title: 'Functional Specification: Order Lifecycle',
    intro: `
<h2>Overview</h2>
<p>A customer can place an order in the webshop; the order then moves through a
defined lifecycle until it is delivered or cancelled. This specification describes
the permitted states, the events that may move an order between them, and who may
trigger each event.</p>
<h2>Scope</h2>
<h3>In scope</h3>
<ul>
  <li>Order lifecycle from creation to delivery / cancellation.</li>
  <li>Cancellation rules and stock checks.</li>
</ul>
<h3>Out of scope</h3>
<ul>
  <li>Payment processing internals, shipping logistics, returns after delivery.</li>
</ul>
<h2>Actors</h2>
<ul>
  <li><strong>Customer</strong> — places and cancels orders</li>
  <li><strong>Warehouse clerk</strong> — picks and ships orders</li>
  <li><strong>Payment Service</strong> (system) — confirms or declines payment</li>
</ul>
`.trim(),
    datamodel: {
      name: 'Order lifecycle (data)',
      entities: [
        {
          id: 'ent-01',
          name: 'customer',
          note: 'The buyer of the webshop',
          position: { x: 60, y: 60 },
          attributes: [
            { id: 'attr-01', name: 'id', type: 'integer', pk: true, notNull: false, unique: false, increment: true, default: '', note: '' },
            { id: 'attr-02', name: 'name', type: 'varchar(120)', pk: false, notNull: true, unique: false, increment: false, default: '', note: '' },
            { id: 'attr-03', name: 'email', type: 'varchar(255)', pk: false, notNull: true, unique: true, increment: false, default: '', note: '' },
          ],
        },
        {
          id: 'ent-02',
          name: 'order',
          note: 'The order header — one row per checkout',
          position: { x: 440, y: 60 },
          attributes: [
            { id: 'attr-04', name: 'id', type: 'integer', pk: true, notNull: false, unique: false, increment: true, default: '', note: '' },
            { id: 'attr-05', name: 'customer_id', type: 'integer', pk: false, notNull: true, unique: false, increment: false, default: '', note: '' },
            { id: 'attr-06', name: 'status', type: 'varchar(20)', pk: false, notNull: true, unique: false, increment: false, default: "'created'", note: '' },
            { id: 'attr-07', name: 'placed_at', type: 'timestamp', pk: false, notNull: false, unique: false, increment: false, default: '', note: '' },
          ],
        },
        {
          id: 'ent-03',
          name: 'order_item',
          note: 'One ordered product line',
          position: { x: 820, y: 60 },
          attributes: [
            { id: 'attr-08', name: 'id', type: 'integer', pk: true, notNull: false, unique: false, increment: true, default: '', note: '' },
            { id: 'attr-09', name: 'order_id', type: 'integer', pk: false, notNull: true, unique: false, increment: false, default: '', note: '' },
            { id: 'attr-10', name: 'product_id', type: 'integer', pk: false, notNull: true, unique: false, increment: false, default: '', note: '' },
            { id: 'attr-11', name: 'quantity', type: 'integer', pk: false, notNull: true, unique: false, increment: false, default: '1', note: '' },
            { id: 'attr-12', name: 'unit_price', type: 'decimal(10,2)', pk: false, notNull: true, unique: false, increment: false, default: '', note: '' },
          ],
        },
        {
          id: 'ent-04',
          name: 'product',
          note: 'The webshop catalogue',
          position: { x: 60, y: 380 },
          attributes: [
            { id: 'attr-13', name: 'id', type: 'integer', pk: true, notNull: false, unique: false, increment: true, default: '', note: '' },
            { id: 'attr-14', name: 'name', type: 'varchar(160)', pk: false, notNull: true, unique: false, increment: false, default: '', note: '' },
            { id: 'attr-15', name: 'sku', type: 'varchar(40)', pk: false, notNull: true, unique: true, increment: false, default: '', note: '' },
            { id: 'attr-16', name: 'stock', type: 'integer', pk: false, notNull: true, unique: false, increment: false, default: '0', note: '' },
          ],
        },
      ],
      relationships: [
        { id: 'rel-01', fromEntity: 'ent-02', fromAttr: 'attr-05', toEntity: 'ent-01', toAttr: 'attr-01', cardinality: 'many-to-one' },
        { id: 'rel-02', fromEntity: 'ent-03', fromAttr: 'attr-09', toEntity: 'ent-02', toAttr: 'attr-04', cardinality: 'many-to-one' },
        { id: 'rel-03', fromEntity: 'ent-03', fromAttr: 'attr-10', toEntity: 'ent-04', toAttr: 'attr-13', cardinality: 'many-to-one' },
      ],
    },
    useCases: [
      {
        id: 'uc-01',
        ref: 'UC-01',
        title: 'Place order',
        primaryActor: 'Customer',
        secondaryActors: 'Payment Service',
        trigger: 'Customer checks out',
        goal: 'The customer buys the items in the cart and the order is paid for.',
        preconditions: [
          'The cart contains at least one item.',
          'All items are in stock (BR-01).',
        ],
        mainFlow: [
          { id: 'uc-01-f1', actor: 'Customer', action: 'Reviews the cart and checks out', systemResponse: 'Order created (T-01), stock reserved' },
          { id: 'uc-01-f2', actor: 'Payment Service', action: 'Confirms the payment', systemResponse: 'Order moves to Paid (T-02), receipt recorded' },
        ],
        postcondition: 'The order is in state Paid.',
        extensions: [
          { id: 'uc-01-x1', step: '2a', condition: '[payment declined]', behavior: 'The order is cancelled (T-03) and the stock reservation is released.', backTo: '— (end)' },
          { id: 'uc-01-x2', step: '1a', condition: '[stock not available]', behavior: 'The order cannot be created (BR-01).', backTo: '— (end)' },
        ],
        ruleRefs: ['BR-01'],
      },
      {
        id: 'uc-02',
        ref: 'UC-02',
        title: 'Cancel order',
        primaryActor: 'Customer',
        secondaryActors: 'Support clerk',
        trigger: 'Customer cancels before shipping',
        goal: 'The customer withdraws the order before it ships.',
        preconditions: ['The order exists and has not been shipped.'],
        mainFlow: [
          { id: 'uc-02-f1', actor: 'Customer', action: 'Requests cancellation', systemResponse: 'Stock reservation released (T-04), order moves to Cancelled' },
        ],
        postcondition: 'The order is in state Cancelled.',
        extensions: [
          { id: 'uc-02-x1', step: '1a', condition: '[order already paid]', behavior: 'Cancellation is rejected (BR-02, T-07); the request goes to support.', backTo: '— (end)' },
        ],
        ruleRefs: ['BR-02'],
      },
      {
        id: 'uc-03',
        ref: 'UC-03',
        title: 'Ship order',
        primaryActor: 'Warehouse clerk',
        secondaryActors: 'Customer',
        trigger: 'Goods packed at the warehouse',
        goal: 'The packed order leaves the warehouse and reaches the customer.',
        preconditions: ['The order is in state Paid.'],
        mainFlow: [
          { id: 'uc-03-f1', actor: 'Warehouse clerk', action: 'Ships the order', systemResponse: 'Tracking info updated, customer notified (T-05), order moves to Shipped' },
          { id: 'uc-03-f2', actor: 'System', action: '—', systemResponse: 'Delivery confirmed (T-06), order moves to Delivered' },
        ],
        postcondition: 'The order is in state Delivered.',
        extensions: [],
        ruleRefs: [],
      },
    ],
    diagrams: [
      {
        id: 'seq-01',
        title: 'Place order — main flow',
        useCase: 'UC-01',
        participants: [
          { id: 'seq-01-p1', name: 'Customer', kind: 'actor' },
          { id: 'seq-01-p2', name: 'Webshop', kind: 'boundary' },
          { id: 'seq-01-p3', name: 'Payment Service', kind: 'participant' },
          { id: 'seq-01-p4', name: 'Orders DB', kind: 'database' },
        ],
        messages: [
          { id: 'seq-01-m1', from: 'seq-01-p1', to: 'seq-01-p2', kind: 'sync', label: 'Checkout cart' },
          { id: 'seq-01-m2', from: 'seq-01-p2', to: 'seq-01-p4', kind: 'sync', label: 'Insert order (Created)' },
          { id: 'seq-01-m3', from: 'seq-01-p2', to: 'seq-01-p3', kind: 'sync', label: 'Request payment' },
          { id: 'seq-01-m4', from: 'seq-01-p3', to: 'seq-01-p2', kind: 'return', label: 'Payment confirmed' },
          { id: 'seq-01-m5', from: 'seq-01-p2', to: 'seq-01-p4', kind: 'sync', label: 'Mark order Paid' },
          { id: 'seq-01-m6', from: 'seq-01-p2', to: 'seq-01-p1', kind: 'return', label: 'Order confirmation' },
        ],
      },
      {
        id: 'seq-02',
        title: 'Cancel order — after payment rejected (BR-02)',
        useCase: 'UC-02',
        participants: [
          { id: 'seq-02-p1', name: 'Customer', kind: 'actor' },
          { id: 'seq-02-p2', name: 'Webshop', kind: 'boundary' },
          { id: 'seq-02-p3', name: 'Support clerk', kind: 'actor' },
        ],
        messages: [
          { id: 'seq-02-m1', from: 'seq-02-p1', to: 'seq-02-p2', kind: 'sync', label: 'Request cancellation' },
          { id: 'seq-02-m2', from: 'seq-02-p2', to: 'seq-02-p1', kind: 'return', label: 'Rejected — order already paid (BR-02)' },
          { id: 'seq-02-m3', from: 'seq-02-p2', to: 'seq-02-p3', kind: 'async', label: 'Forward to support (T-07)' },
          { id: 'seq-02-m4', from: 'seq-02-p3', to: 'seq-02-p1', kind: 'return', label: 'Resolution follows the support process' },
        ],
      },
    ],
    rules: [
      { id: 'rule-01', ref: 'BR-01', description: 'An order is only created if all items are in stock.', source: 'Stakeholder decision 2026-11-04' },
      { id: 'rule-02', ref: 'BR-02', description: 'After payment, an order cannot be cancelled by the customer.', source: 'Support process' },
      { id: 'rule-03', ref: 'NFR-01', description: 'Payment confirmation must be processed within 15 minutes.', source: 'Payment Service SLA' },
      { id: 'rule-04', ref: 'NFR-02', description: 'Every state change must be audit-logged with timestamp and actor.', source: 'Compliance' },
    ],
    machine: {
      name: 'Order lifecycle',
      states: [
        { id: 'st-created', name: 'Created', description: 'Order recorded, payment pending', initial: true, final: false, position: { x: 80, y: 220 } },
        { id: 'st-paid', name: 'Paid', description: 'Payment confirmed, awaiting fulfillment', initial: false, final: false, position: { x: 420, y: 220 } },
        { id: 'st-shipped', name: 'Shipped', description: 'Goods left the warehouse', initial: false, final: false, position: { x: 760, y: 220 } },
        { id: 'st-delivered', name: 'Delivered', description: 'Customer received the goods', initial: false, final: true, position: { x: 1100, y: 140 } },
        { id: 'st-cancelled', name: 'Cancelled', description: 'Order terminated, no further processing', initial: false, final: true, position: { x: 420, y: 460 } },
      ],
      transitions: [
        { id: 't-01', source: '__start__', target: 'st-created', trigger: 'Order placed', guard: 'stock available', action: 'Reserve stock', useCase: 'UC-01', testRef: 'TC-01' },
        { id: 't-02', source: 'st-created', target: 'st-paid', trigger: 'Payment confirmed', guard: '', action: 'Record payment receipt', useCase: 'UC-01', testRef: 'TC-02' },
        { id: 't-03', source: 'st-created', target: 'st-cancelled', trigger: 'Payment declined', guard: '', action: 'Release stock reservation, notify customer', useCase: 'UC-01', testRef: 'TC-03' },
        { id: 't-04', source: 'st-created', target: 'st-cancelled', trigger: 'Order cancelled', guard: 'not yet shipped', action: 'Release stock reservation', useCase: 'UC-02', testRef: 'TC-04' },
        { id: 't-05', source: 'st-paid', target: 'st-shipped', trigger: 'Order shipped', guard: '', action: 'Update tracking info, notify customer', useCase: 'UC-03', testRef: 'TC-05' },
        { id: 't-06', source: 'st-shipped', target: 'st-delivered', trigger: 'Delivery confirmed', guard: '', action: 'Close order', useCase: 'UC-03', testRef: 'TC-06' },
        { id: 't-07', source: 'st-paid', target: 'st-paid', trigger: 'Order cancelled', guard: '', action: 'Rejected — after payment, cancellation goes to support', useCase: 'UC-02', testRef: 'TC-07' },
      ],
    },
  }
  // Chapter 7: derive the Petri model from the machine — the standard
  // FSM → 1-safe-net embedding — with ids remapped to the sequential scheme
  // the file importers assign, so export → import stays deep-equal.
  return { ...doc, petri: stablePetriIds(derivePetriFromMachine(doc.machine)) }
}

/** `pl-<stateId>` / `pt-<transitionId>` → `pl-01…` / `pt-01…` (order-preserving). */
function stablePetriIds(petri: PetriModel): PetriModel {
  const placeIds = new Map(petri.places.map((p, i) => [p.id, `pl-${String(i + 1).padStart(2, '0')}`]))
  const transitionIds = new Map(petri.transitions.map((t, i) => [t.id, `pt-${String(i + 1).padStart(2, '0')}`]))
  return {
    ...petri,
    places: petri.places.map(p => ({ ...p, id: placeIds.get(p.id)! })),
    transitions: petri.transitions.map(t => ({
      ...t,
      id: transitionIds.get(t.id)!,
      input: t.input.map(id => placeIds.get(id) ?? id),
      output: t.output.map(id => placeIds.get(id) ?? id),
    })),
  }
}
