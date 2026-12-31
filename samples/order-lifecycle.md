# Functional Specification: Order Lifecycle

## 1. Introduction

### Overview

A customer can place an order in the webshop; the order then moves through a defined lifecycle until it is delivered or cancelled. This specification describes the permitted states, the events that may move an order between them, and who may trigger each event.

### Scope

#### In scope

- Order lifecycle from creation to delivery / cancellation.
- Cancellation rules and stock checks.

#### Out of scope

- Payment processing internals, shipping logistics, returns after delivery.

### Actors

- **Customer** — places and cancels orders
- **Warehouse clerk** — picks and ships orders
- **Payment Service** (system) — confirms or declines payment

## 2. Data Model

Model: Order lifecycle (data)

```dbml
Table customer {
  id integer [pk, increment]
  name varchar(120) [not null]
  email varchar(255) [not null, unique]
  note: 'The buyer of the webshop'
}

Table order {
  id integer [pk, increment]
  customer_id integer [not null]
  status varchar(20) [not null, default: 'created']
  placed_at timestamp
  note: 'The order header — one row per checkout'
}

Table order_item {
  id integer [pk, increment]
  order_id integer [not null]
  product_id integer [not null]
  quantity integer [not null, default: 1]
  unit_price decimal(10,2) [not null]
  note: 'One ordered product line'
}

Table product {
  id integer [pk, increment]
  name varchar(160) [not null]
  sku varchar(40) [not null, unique]
  stock integer [not null, default: 0]
  note: 'The webshop catalogue'
}

Ref: order.customer_id > customer.id
Ref: order_item.order_id > order.id
Ref: order_item.product_id > product.id
```

## 3. Use Cases

```plantuml
@startuml
title Use Case Diagram
left to right direction
skinparam usecase {
  BackgroundColor #EAF4EA
  BorderColor #2E7D32
}
skinparam actor {
  BackgroundColor #E0EDFF
  BorderColor #1D4ED8
}

actor "Customer" as A1
actor "Payment Service" as A2
actor "Support clerk" as A3
actor "Warehouse clerk" as A4

rectangle "Order lifecycle" {
  usecase "UC-01 Place order" as U1
  usecase "UC-02 Cancel order" as U2
  usecase "UC-03 Ship order" as U3
}

A1 --> U1
A2 --> U1
A1 --> U2
A3 --> U2
A4 --> U3
A1 --> U3

@enduml
```

### UC-01 · Place order

| Field | Value |
|-------|-------|
| UC ID | UC-01 |
| Primary actor | Customer |
| Secondary actors | Payment Service |
| Trigger | Customer checks out |

**Goal:** The customer buys the items in the cart and the order is paid for.

**Preconditions:**

- P-1: The cart contains at least one item.
- P-2: All items are in stock (BR-01).

**Main flow:**

| Step | Actor | Action | System response |
|------|-------|--------|-----------------|
| 1 | Customer | Reviews the cart and checks out | Order created (T-01), stock reserved |
| 2 | Payment Service | Confirms the payment | Order moves to Paid (T-02), receipt recorded |

**Postcondition:** The order is in state Paid.

**Extensions:**

| Step | Condition (guard) | Behavior | Back to step |
|------|-------------------|----------|--------------|
| 2a | [payment declined] | The order is cancelled (T-03) and the stock reservation is released. | — (end) |
| 1a | [stock not available] | The order cannot be created (BR-01). | — (end) |

**Business rules exercised:** BR-01


### UC-02 · Cancel order

| Field | Value |
|-------|-------|
| UC ID | UC-02 |
| Primary actor | Customer |
| Secondary actors | Support clerk |
| Trigger | Customer cancels before shipping |

**Goal:** The customer withdraws the order before it ships.

**Preconditions:**

- P-1: The order exists and has not been shipped.

**Main flow:**

| Step | Actor | Action | System response |
|------|-------|--------|-----------------|
| 1 | Customer | Requests cancellation | Stock reservation released (T-04), order moves to Cancelled |

**Postcondition:** The order is in state Cancelled.

**Extensions:**

| Step | Condition (guard) | Behavior | Back to step |
|------|-------------------|----------|--------------|
| 1a | [order already paid] | Cancellation is rejected (BR-02, T-07); the request goes to support. | — (end) |

**Business rules exercised:** BR-02


### UC-03 · Ship order

| Field | Value |
|-------|-------|
| UC ID | UC-03 |
| Primary actor | Warehouse clerk |
| Secondary actors | Customer |
| Trigger | Goods packed at the warehouse |

**Goal:** The packed order leaves the warehouse and reaches the customer.

**Preconditions:**

- P-1: The order is in state Paid.

**Main flow:**

| Step | Actor | Action | System response |
|------|-------|--------|-----------------|
| 1 | Warehouse clerk | Ships the order | Tracking info updated, customer notified (T-05), order moves to Shipped |
| 2 | System | — | Delivery confirmed (T-06), order moves to Delivered |

**Postcondition:** The order is in state Delivered.


## 4. Sequence Diagrams

### Place order — main flow

**Use case:** UC-01

```plantuml
@startuml
title Place order — main flow
actor "Customer" as P1
boundary "Webshop" as P2
participant "Payment Service" as P3
database "Orders DB" as P4

P1 -> P2 : Checkout cart
P2 -> P4 : Insert order (Created)
P2 -> P3 : Request payment
P3 --> P2 : Payment confirmed
P2 -> P4 : Mark order Paid
P2 --> P1 : Order confirmation
@enduml
```

| Name | Kind |
|------|------|
| Customer | actor |
| Webshop | boundary |
| Payment Service | participant |
| Orders DB | database |

| # | From | To | Type | Message |
|---|------|----|------|---------|
| 1 | Customer | Webshop | sync | Checkout cart |
| 2 | Webshop | Orders DB | sync | Insert order (Created) |
| 3 | Webshop | Payment Service | sync | Request payment |
| 4 | Payment Service | Webshop | return | Payment confirmed |
| 5 | Webshop | Orders DB | sync | Mark order Paid |
| 6 | Webshop | Customer | return | Order confirmation |

### Cancel order — after payment rejected (BR-02)

**Use case:** UC-02

```plantuml
@startuml
title Cancel order — after payment rejected (BR-02)
actor "Customer" as P1
boundary "Webshop" as P2
actor "Support clerk" as P3

P1 -> P2 : Request cancellation
P2 --> P1 : Rejected — order already paid (BR-02)
P2 ->> P3 : Forward to support (T-07)
P3 --> P1 : Resolution follows the support process
@enduml
```

| Name | Kind |
|------|------|
| Customer | actor |
| Webshop | boundary |
| Support clerk | actor |

| # | From | To | Type | Message |
|---|------|----|------|---------|
| 1 | Customer | Webshop | sync | Request cancellation |
| 2 | Webshop | Customer | return | Rejected — order already paid (BR-02) |
| 3 | Webshop | Support clerk | async | Forward to support (T-07) |
| 4 | Support clerk | Customer | return | Resolution follows the support process |

## 5. State Machine

Entity: Order lifecycle

```plantuml
@startuml Order lifecycle
hide empty description
skinparam state {
  BackgroundColor<<initial>> #E8F5E9
  BorderColor<<initial>> #2E7D32
  BackgroundColor<<final>> #FFEBEE
  BorderColor<<final>> #C62828
}

state "Created" as st_created <<initial>>
state "Paid" as st_paid
state "Shipped" as st_shipped
state "Delivered" as st_delivered <<final>>
state "Cancelled" as st_cancelled <<final>>
note right of st_created : Order recorded, payment pending
note right of st_paid : Payment confirmed, awaiting fulfillment
note right of st_shipped : Goods left the warehouse
note right of st_delivered : Customer received the goods
note right of st_cancelled : Order terminated, no further processing

[*] --> st_created : Order placed [stock available] / Reserve stock
st_created --> st_paid : Payment confirmed / Record payment receipt
st_created --> st_cancelled : Payment declined / Release stock reservation, notify customer
st_created --> st_cancelled : Order cancelled [not yet shipped] / Release stock reservation
st_paid --> st_shipped : Order shipped / Update tracking info, notify customer
st_shipped --> st_delivered : Delivery confirmed / Close order
st_paid --> st_paid : Order cancelled / Rejected — after payment, cancellation goes to support
st_delivered --> [*]
st_cancelled --> [*]
@enduml
```

| # | Source state | Trigger | Guard | Action | Target state | Use case | Test ref |
|---|--------------|---------|-------|--------|--------------|----------|----------|
| T-01 | [*] | Order placed | stock available | Reserve stock | Created | UC-01 | TC-01 |
| T-02 | Created | Payment confirmed |  | Record payment receipt | Paid | UC-01 | TC-02 |
| T-03 | Created | Payment declined |  | Release stock reservation, notify customer | Cancelled | UC-01 | TC-03 |
| T-04 | Created | Order cancelled | not yet shipped | Release stock reservation | Cancelled | UC-02 | TC-04 |
| T-05 | Paid | Order shipped |  | Update tracking info, notify customer | Shipped | UC-03 | TC-05 |
| T-06 | Shipped | Delivery confirmed |  | Close order | Delivered | UC-03 | TC-06 |
| T-07 | Paid | Order cancelled |  | Rejected — after payment, cancellation goes to support | Paid | UC-02 | TC-07 |

## 6. Functional Rules

| Rule ID | Description | Source |
|---------|-------------|--------|
| BR-01 | An order is only created if all items are in stock. | Stakeholder decision 2026-11-04 |
| BR-02 | After payment, an order cannot be cancelled by the customer. | Support process |
| NFR-01 | Payment confirmation must be processed within 15 minutes. | Payment Service SLA |
| NFR-02 | Every state change must be audit-logged with timestamp and actor. | Compliance |

## 7. Petri Model

Net: Order lifecycle (petri)

| Place | Initial tokens | Final | Description |
|-------|----------------|-------|-------------|
| Created | 1 | no | Order recorded, payment pending |
| Paid | 0 | no | Payment confirmed, awaiting fulfillment |
| Shipped | 0 | no | Goods left the warehouse |
| Delivered | 0 | yes | Customer received the goods |
| Cancelled | 0 | yes | Order terminated, no further processing |

| # | Transition | Input places | Output places | Use case | Test ref |
|---|------------|--------------|---------------|----------|----------|
| PT-01 | Payment confirmed | Created | Paid | UC-01 | TC-02 |
| PT-02 | Payment declined | Created | Cancelled | UC-01 | TC-03 |
| PT-03 | Order cancelled | Created | Cancelled | UC-02 | TC-04 |
| PT-04 | Order shipped | Paid | Shipped | UC-03 | TC-05 |
| PT-05 | Delivery confirmed | Shipped | Delivered | UC-03 | TC-06 |
| PT-06 | Order cancelled | Paid | Paid | UC-02 | TC-07 |
