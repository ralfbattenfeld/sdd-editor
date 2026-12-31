# Functional Specification: Kitchensink Member Registry

## 1. Introduction

### Overview

The kitchensink member registry lets a **Visitor** register from the web form and an **API client** register, list and look up members over REST. Both doors funnel into the same stateless EJB service, which persists the member (JPA / Hibernate) and fires a CDI event that refreshes the member list.

### Scope

#### In scope

- Member registration from the browser form and from the REST API.
- Listing members (ordered by name) and looking a member up by id.
- The Bean-Validation constraints on the member record (chapter 6).

#### Out of scope

- Authentication and authorization, updating or deleting members, pagination — the quickstart has none of these.

### Actors

- **Visitor** — registers and lists members from the web form
- **API client** — registers, lists and looks up members over REST

### Technology

Jakarta Faces + CDI · EJB (stateless, container-managed transactions) · JPA / Hibernate on an in-memory H2 (`hbm2ddl.auto=create-drop` — a development setup only: the schema is regenerated from the entity on every boot) · Bean Validation · JAX-RS + JSON · localized messages (English, Spanish, French).

### Test references

**TC-01** and **TC-02** are the integration tests the quickstart ships (`BasicRuntimeIT` — the page serves; `MemberRegistrationIT` — a valid member registers with 200). **TC-03** and **TC-04** name the negative tests this specification calls for — invalid field and taken email — which the quickstart does not ship yet.

## 2. Data Model

Model: Member registry (data)

```dbml
Table member {
  id bigint [pk, increment, note: 'Generated identifier (@Id @GeneratedValue)']
  name varchar(25) [not null, note: 'Letters and spaces only — no digits (BR-01)']
  email varchar(255) [not null, unique, note: 'Valid email address (BR-02); one member per email (BR-03)']
  phone_number varchar(12) [not null, note: '10–12 digits, digits only (BR-04)']
  note: 'The registered member — one row per registration'
}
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

actor "Visitor" as A1
actor "API client" as A2

rectangle "Registration attempt" {
  usecase "UC-01 Register member (web form)" as U1
  usecase "UC-02 Register member (REST API)" as U2
  usecase "UC-03 List members" as U3
  usecase "UC-04 Look up member by ID" as U4
}

A1 --> U1
A2 --> U2
A1 --> U3
A2 --> U3
A2 --> U4

@enduml
```

### UC-01 · Register member (web form)

| Field | Value |
|-------|-------|
| UC ID | UC-01 |
| Primary actor | Visitor |
| Secondary actors | none |
| Trigger | Visitor submits the registration form |

**Goal:** The visitor becomes a registered member from the browser.

**Preconditions:**

- P-1: The application is deployed and the registration form is displayed (TC-01 verifies the page serves).

**Main flow:**

| Step | Actor | Action | System response |
|------|-------|--------|-----------------|
| 1 | Visitor | Enters name, email and phone number | The form accepts the values |
| 2 | Visitor | Clicks Register | The member is validated against BR-01…BR-04 and persisted (T-04) |
| 3 | System | — | The MemberRegistered event fires and the member list refreshes |
| 4 | System | — | "Registered! — Successfully registered!" is shown and the form is reset |

**Postcondition:** The member is stored with a generated id and appears in the name-ordered list.

**Extensions:**

| Step | Condition (guard) | Behavior | Back to step |
|------|-------------------|----------|--------------|
| 1a | [a field constraint is violated] | The field error is shown below the input (BR-01…BR-04, localized — e.g. "must contain only letters and spaces"); the member is not submitted. | 1 |
| 2a | [persistence fails — e.g. the email is taken] | "Registration failed:" plus the root-cause message is shown; the form keeps its values. | 2 |

**Business rules exercised:** BR-01, BR-02, BR-03, BR-04, NFR-01


### UC-02 · Register member (REST API)

| Field | Value |
|-------|-------|
| UC ID | UC-02 |
| Primary actor | API client |
| Secondary actors | none |
| Trigger | POST /kitchensink/rest/members with a member JSON body |

**Goal:** The client creates a member record programmatically.

**Preconditions:**

- P-1: The application is deployed.
- P-2: The JSON body carries name, email and phoneNumber.

**Main flow:**

| Step | Actor | Action | System response |
|------|-------|--------|-----------------|
| 1 | API client | Posts the member JSON to /rest/members | The REST service receives the member |
| 2 | System | — | Bean Validation checks the constraints (BR-01…BR-04) — T-02 |
| 3 | System | — | The email uniqueness is checked against the repository (BR-03) |
| 4 | System | — | The registration service persists the member (T-04) and fires the MemberRegistered event |
| 5 | System | — | 200 OK is returned |

**Postcondition:** The member is stored; web viewers see the refreshed list.

**Extensions:**

| Step | Condition (guard) | Behavior | Back to step |
|------|-------------------|----------|--------------|
| 2a | [a constraint is violated] | 400 Bad Request with a {field: message} map (T-03). | — (end) |
| 3a | [the email is already registered] | 409 Conflict {"email": "Email taken"} (T-03 / T-05). | — (end) |
| 4a | [any other error] | 400 Bad Request {"error": message}. | — (end) |

**Business rules exercised:** BR-01, BR-02, BR-03, BR-04, BR-07, NFR-02


### UC-03 · List members

| Field | Value |
|-------|-------|
| UC ID | UC-03 |
| Primary actor | Visitor |
| Secondary actors | API client |
| Trigger | The registration page is opened, or GET /kitchensink/rest/members is called |

**Goal:** See all registered members, ordered by name.

**Preconditions:**

- P-1: The application is deployed.

**Main flow:**

| Step | Actor | Action | System response |
|------|-------|--------|-----------------|
| 1 | Visitor | Opens the registration page | The list producer loads all members ordered by name (BR-05) |
| 2 | System | — | The table shows ID, Name, Email, Phone and the REST URL of each member |
| 3 | API client | GETs /rest/members | The same list is returned as a JSON array |

**Postcondition:** The member list is displayed; nothing is changed.

**Extensions:**

| Step | Condition (guard) | Behavior | Back to step |
|------|-------------------|----------|--------------|
| 1a | [no members are registered] | The table shows "No registered members." / the JSON array is empty. | — (end) |

**Business rules exercised:** BR-05, NFR-02


### UC-04 · Look up member by ID

| Field | Value |
|-------|-------|
| UC ID | UC-04 |
| Primary actor | API client |
| Secondary actors | none |
| Trigger | GET /kitchensink/rest/members/{id} |

**Goal:** Fetch a single member record as JSON.

**Preconditions:**

- P-1: The application is deployed.
- P-2: The client knows the member id.

**Main flow:**

| Step | Actor | Action | System response |
|------|-------|--------|-----------------|
| 1 | API client | Requests /rest/members/{id} | The REST service receives the id |
| 2 | System | — | The repository finds the member by id |
| 3 | System | — | 200 OK with the member JSON is returned |

**Postcondition:** The member is returned; nothing is changed.

**Extensions:**

| Step | Condition (guard) | Behavior | Back to step |
|------|-------------------|----------|--------------|
| 2a | [no member has this id] | 404 Not Found (BR-06). | — (end) |

**Business rules exercised:** BR-06, NFR-02


## 4. Sequence Diagrams

### Register member — web form

**Use case:** UC-01

```plantuml
@startuml
title Register member — web form
actor "Visitor" as P1
boundary "Registration form" as P2
control "MemberController" as P3
control "MemberRegistration" as P4
database "H2 database" as P5
queue "Member event" as P6
collections "Member list" as P7

P1 -> P2 : Enters name, email, phone
P2 -> P3 : register()
P3 -> P4 : register(member)
P4 -> P5 : persist(member)
P4 ->> P6 : fire MemberRegistered
P6 -> P7 : onMemberListChanged
P7 -> P5 : findAllOrderedByName()
P3 --> P2 : FacesMessage 'Registered!'
@enduml
```

| Name | Kind |
|------|------|
| Visitor | actor |
| Registration form | boundary |
| MemberController | control |
| MemberRegistration | control |
| H2 database | database |
| Member event | queue |
| Member list | collections |

| # | From | To | Type | Message |
|---|------|----|------|---------|
| 1 | Visitor | Registration form | sync | Enters name, email, phone |
| 2 | Registration form | MemberController | sync | register() |
| 3 | MemberController | MemberRegistration | sync | register(member) |
| 4 | MemberRegistration | H2 database | sync | persist(member) |
| 5 | MemberRegistration | Member event | async | fire MemberRegistered |
| 6 | Member event | Member list | sync | onMemberListChanged |
| 7 | Member list | H2 database | sync | findAllOrderedByName() |
| 8 | MemberController | Registration form | return | FacesMessage "Registered!" |

### Register member — REST API

**Use case:** UC-02

```plantuml
@startuml
title Register member — REST API
actor "API client" as P1
boundary "Members REST service" as P2
control "Validator" as P3
control "MemberRepository" as P4
control "MemberRegistration" as P5
database "H2 database" as P6

P1 -> P2 : POST /rest/members (JSON)
P2 -> P3 : validate(member)
P3 --> P2 : no violations
P2 -> P4 : findByEmail(email)
P4 --> P2 : no member with this email
P2 -> P5 : register(member)
P5 -> P6 : persist(member)
P2 --> P1 : 200 OK
@enduml
```

| Name | Kind |
|------|------|
| API client | actor |
| Members REST service | boundary |
| Validator | control |
| MemberRepository | control |
| MemberRegistration | control |
| H2 database | database |

| # | From | To | Type | Message |
|---|------|----|------|---------|
| 1 | API client | Members REST service | sync | POST /rest/members (JSON) |
| 2 | Members REST service | Validator | sync | validate(member) |
| 3 | Validator | Members REST service | return | no violations |
| 4 | Members REST service | MemberRepository | sync | findByEmail(email) |
| 5 | MemberRepository | Members REST service | return | no member with this email |
| 6 | Members REST service | MemberRegistration | sync | register(member) |
| 7 | MemberRegistration | H2 database | sync | persist(member) |
| 8 | Members REST service | API client | return | 200 OK |

### List members

**Use case:** UC-03

```plantuml
@startuml
title List members
actor "Visitor" as P1
boundary "Members table" as P2
collections "MemberListProducer" as P3
control "MemberRepository" as P4
database "H2 database" as P5

P1 -> P2 : Opens the registration page
P2 -> P3 : getMembers()
P3 -> P4 : findAllOrderedByName()
P4 -> P5 : SELECT members ORDER BY name
P5 --> P4 : member rows
P4 --> P3 : List of members (BR-05)
P3 --> P2 : members
P2 --> P1 : Renders the rows — or 'No registered members.'
@enduml
```

| Name | Kind |
|------|------|
| Visitor | actor |
| Members table | boundary |
| MemberListProducer | collections |
| MemberRepository | control |
| H2 database | database |

| # | From | To | Type | Message |
|---|------|----|------|---------|
| 1 | Visitor | Members table | sync | Opens the registration page |
| 2 | Members table | MemberListProducer | sync | getMembers() |
| 3 | MemberListProducer | MemberRepository | sync | findAllOrderedByName() |
| 4 | MemberRepository | H2 database | sync | SELECT members ORDER BY name |
| 5 | H2 database | MemberRepository | return | member rows |
| 6 | MemberRepository | MemberListProducer | return | List of members (BR-05) |
| 7 | MemberListProducer | Members table | return | members |
| 8 | Members table | Visitor | return | Renders the rows — or "No registered members." |

### Look up member by ID

**Use case:** UC-04

```plantuml
@startuml
title Look up member by ID
actor "API client" as P1
boundary "Members REST service" as P2
control "MemberRepository" as P3
database "H2 database" as P4

P1 -> P2 : GET /rest/members/{id}
P2 -> P3 : findById(id)
P3 -> P4 : SELECT member WHERE id = ?
P4 --> P3 : member row
P3 --> P2 : Member or null
P2 --> P1 : 200 member JSON — or 404 Not Found
@enduml
```

| Name | Kind |
|------|------|
| API client | actor |
| Members REST service | boundary |
| MemberRepository | control |
| H2 database | database |

| # | From | To | Type | Message |
|---|------|----|------|---------|
| 1 | API client | Members REST service | sync | GET /rest/members/{id} |
| 2 | Members REST service | MemberRepository | sync | findById(id) |
| 3 | MemberRepository | H2 database | sync | SELECT member WHERE id = ? |
| 4 | H2 database | MemberRepository | return | member row |
| 5 | MemberRepository | Members REST service | return | Member or null |
| 6 | Members REST service | API client | return | 200 member JSON — or 404 Not Found |

## 5. State Machine

Entity: Registration attempt

```plantuml
@startuml Registration attempt
hide empty description
skinparam state {
  BackgroundColor<<initial>> #E8F5E9
  BorderColor<<initial>> #2E7D32
  BackgroundColor<<final>> #FFEBEE
  BorderColor<<final>> #C62828
}

state "Entered" as st_entered <<initial>>
state "Checked" as st_checked
state "Registered" as st_registered <<final>>
state "Rejected" as st_rejected <<final>>
note right of st_entered : Member data captured — web form or REST JSON
note right of st_checked : Field constraints satisfied, ready to persist
note right of st_registered : Member row written, list refreshed
note right of st_rejected : Turned away — validation failed or email taken

[*] --> st_entered : Registration requested / Capture name, email and phone (web form or REST JSON)
st_entered --> st_checked : Validation passed [field constraints satisfied] / Accept the member draft
st_entered --> st_rejected : Validation failed [a constraint violated or the email already registered] / Show the field errors (web) or the 400 / 409 response (REST)
st_checked --> st_registered : Persist [email still unused] / Write the member row, fire MemberRegistered, refresh the list
st_checked --> st_rejected : Email taken [email registered between check and write] / The unique constraint rejects the row — 409
st_registered --> [*]
st_rejected --> [*]
@enduml
```

| # | Source state | Trigger | Guard | Action | Target state | Use case | Test ref |
|---|--------------|---------|-------|--------|--------------|----------|----------|
| T-01 | [*] | Registration requested |  | Capture name, email and phone (web form or REST JSON) | Entered | UC-01 | TC-01 |
| T-02 | Entered | Validation passed | field constraints satisfied | Accept the member draft | Checked | UC-02 | TC-02 |
| T-03 | Entered | Validation failed | a constraint violated or the email already registered | Show the field errors (web) or the 400 / 409 response (REST) | Rejected | UC-02 | TC-03 |
| T-04 | Checked | Persist | email still unused | Write the member row, fire MemberRegistered, refresh the list | Registered | UC-01 | TC-02 |
| T-05 | Checked | Email taken | email registered between check and write | The unique constraint rejects the row — 409 | Rejected | UC-02 | TC-04 |

## 6. Functional Rules

| Rule ID | Description | Source |
|---------|-------------|--------|
| BR-01 | The member name is required, 1–25 characters and may contain only letters and spaces (no digits). | Member.java — @NotNull @Size(min=1, max=25) @Pattern("[^0-9]*"); message key name_validation_message |
| BR-02 | The email address is required and must be a valid email format. | Member.java — @NotNull @NotEmpty @Email |
| BR-03 | An email address belongs to at most one member — a second registration with the same email is rejected. | Member.java — @UniqueConstraint(columnNames="email"); MemberResourceRESTService.emailAlreadyExists → 409 |
| BR-04 | The phone number is required, 10–12 digits and digits only. | Member.java — @Size(min=10, max=12) @Digits(integer=12, fraction=0); column phone_number |
| BR-05 | Members are always listed ordered by name. | MemberRepository.findAllOrderedByName — Criteria API, orderBy asc name |
| BR-06 | Looking up an unknown member id returns 404 Not Found. | MemberResourceRESTService.lookupMemberById |
| BR-07 | Registration is atomic — the member row and the list refresh happen in one transaction; on failure the root cause is shown. | MemberRegistration — @Stateless (container-managed transactions); MemberController.getRootErrorMessage |
| NFR-01 | All UI labels, validation messages and registration feedback are localized (English, Spanish, French). | Resources_en/es/fr.properties, ValidationMessages_en/es/fr.properties, KitchensinkMessages (@MessageBundle) |
| NFR-02 | The REST API consumes and produces JSON. | MemberResourceRESTService — @Consumes/@Produces APPLICATION_JSON |

## 7. Petri Model

Net: Registration attempt (petri)

| Place | Initial tokens | Final | Description |
|-------|----------------|-------|-------------|
| Entered | 1 | no | Member data captured — web form or REST JSON |
| Checked | 0 | no | Field constraints satisfied, ready to persist |
| Registered | 0 | yes | Member row written, list refreshed |
| Rejected | 0 | yes | Turned away — validation failed or email taken |

| # | Transition | Input places | Output places | Use case | Test ref |
|---|------------|--------------|---------------|----------|----------|
| PT-01 | Validation passed | Entered | Checked | UC-02 | TC-02 |
| PT-02 | Validation failed | Entered | Rejected | UC-02 | TC-03 |
| PT-03 | Persist | Checked | Registered | UC-01 | TC-02 |
| PT-04 | Email taken | Checked | Rejected | UC-02 | TC-04 |
