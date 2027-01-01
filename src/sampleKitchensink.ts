import { derivePetriFromMachine, stablePetriIds } from './petri'
import type { DocumentModel } from './types'

/**
 * Sample document seeded from the WildFly `kitchensink` quickstart
 * (wildfly-42.0.1.Final-quickstarts) — the second built-in demo, picked from
 * the top-bar sample selector. Where the order lifecycle shows a rich ER model
 * and a long lifecycle, kitchensink shows the other half of a spec: the same
 * member record reached through **two doors** (JSF web form + REST API), the
 * Bean-Validation constraints as business rules, and a registration machine
 * whose rejection paths carry the quickstart's own error handling (400 field
 * map, 409 "Email taken", root-cause message).
 *
 * Everything traces back to the code: the entity from `@Entity Member`, the
 * rules from the constraint annotations + `MemberResourceRESTService`, the
 * transitions from the control flow of `MemberController` / the REST service.
 * The machine models the *registration attempt* — `Member` itself has no
 * status column, and the chapter says so.
 *
 * Test references: TC-01/TC-02 are the integration tests the quickstart ships
 * (`BasicRuntimeIT`, `MemberRegistrationIT`); TC-03/TC-04 name the negative
 * tests the specification calls for but the quickstart does not ship.
 */
export function kitchensinkDocument(): DocumentModel {
  const doc: Omit<DocumentModel, 'petri'> = {
    title: 'Functional Specification: Kitchensink Member Registry',
    intro: `
<h2>Overview</h2>
<p>The kitchensink member registry lets a <strong>Visitor</strong> register from the
web form and an <strong>API client</strong> register, list and look up members over
REST. Both doors funnel into the same stateless EJB service, which persists the
member (JPA / Hibernate) and fires a CDI event that refreshes the member list.</p>
<h2>Scope</h2>
<h3>In scope</h3>
<ul>
  <li>Member registration from the browser form and from the REST API.</li>
  <li>Listing members (ordered by name) and looking a member up by id.</li>
  <li>The Bean-Validation constraints on the member record (chapter 6).</li>
</ul>
<h3>Out of scope</h3>
<ul>
  <li>Authentication and authorization, updating or deleting members, pagination — the quickstart has none of these.</li>
</ul>
<h2>Actors</h2>
<ul>
  <li><strong>Visitor</strong> — registers and lists members from the web form</li>
  <li><strong>API client</strong> — registers, lists and looks up members over REST</li>
</ul>
<h2>Technology</h2>
<p>Jakarta Faces + CDI · EJB (stateless, container-managed transactions) · JPA /
Hibernate on an in-memory H2 (<code>hbm2ddl.auto=create-drop</code> — a development
setup only: the schema is regenerated from the entity on every boot) · Bean
Validation · JAX-RS + JSON · localized messages (English, Spanish, French).</p>
<h2>Test references</h2>
<p><strong>TC-01</strong> and <strong>TC-02</strong> are the integration tests the
quickstart ships (<code>BasicRuntimeIT</code> — the page serves;
<code>MemberRegistrationIT</code> — a valid member registers with 200).
<strong>TC-03</strong> and <strong>TC-04</strong> name the negative tests this
specification calls for — invalid field and taken email — which the quickstart
does not ship yet.</p>
`.trim(),
    datamodel: {
      name: 'Member registry (data)',
      entities: [
        {
          id: 'ent-01',
          name: 'member',
          note: 'The registered member — one row per registration',
          position: { x: 60, y: 60 },
          attributes: [
            { id: 'attr-01', name: 'id', type: 'bigint', pk: true, notNull: false, unique: false, increment: true, default: '', note: 'Generated identifier (@Id @GeneratedValue)' },
            { id: 'attr-02', name: 'name', type: 'varchar(25)', pk: false, notNull: true, unique: false, increment: false, default: '', note: 'Letters and spaces only — no digits (BR-01)' },
            { id: 'attr-03', name: 'email', type: 'varchar(255)', pk: false, notNull: true, unique: true, increment: false, default: '', note: 'Valid email address (BR-02); one member per email (BR-03)' },
            { id: 'attr-04', name: 'phone_number', type: 'varchar(12)', pk: false, notNull: true, unique: false, increment: false, default: '', note: '10–12 digits, digits only (BR-04)' },
          ],
        },
      ],
      relationships: [],
    },
    useCases: [
      {
        id: 'uc-01',
        ref: 'UC-01',
        title: 'Register member (web form)',
        primaryActor: 'Visitor',
        secondaryActors: '',
        trigger: 'Visitor submits the registration form',
        goal: 'The visitor becomes a registered member from the browser.',
        preconditions: [
          'The application is deployed and the registration form is displayed (TC-01 verifies the page serves).',
        ],
        mainFlow: [
          { id: 'uc-01-f1', actor: 'Visitor', action: 'Enters name, email and phone number', systemResponse: 'The form accepts the values' },
          { id: 'uc-01-f2', actor: 'Visitor', action: 'Clicks Register', systemResponse: 'The member is validated against BR-01…BR-04 and persisted (T-04)' },
          { id: 'uc-01-f3', actor: 'System', action: '—', systemResponse: 'The MemberRegistered event fires and the member list refreshes' },
          { id: 'uc-01-f4', actor: 'System', action: '—', systemResponse: '"Registered! — Successfully registered!" is shown and the form is reset' },
        ],
        postcondition: 'The member is stored with a generated id and appears in the name-ordered list.',
        extensions: [
          { id: 'uc-01-x1', step: '1a', condition: '[a field constraint is violated]', behavior: 'The field error is shown below the input (BR-01…BR-04, localized — e.g. "must contain only letters and spaces"); the member is not submitted.', backTo: '1' },
          { id: 'uc-01-x2', step: '2a', condition: '[persistence fails — e.g. the email is taken]', behavior: '"Registration failed:" plus the root-cause message is shown; the form keeps its values.', backTo: '2' },
        ],
        ruleRefs: ['BR-01', 'BR-02', 'BR-03', 'BR-04', 'NFR-01'],
        includes: [],
        extends: '',
      },
      {
        id: 'uc-02',
        ref: 'UC-02',
        title: 'Register member (REST API)',
        primaryActor: 'API client',
        secondaryActors: '',
        trigger: 'POST /kitchensink/rest/members with a member JSON body',
        goal: 'The client creates a member record programmatically.',
        preconditions: [
          'The application is deployed.',
          'The JSON body carries name, email and phoneNumber.',
        ],
        mainFlow: [
          { id: 'uc-02-f1', actor: 'API client', action: 'Posts the member JSON to /rest/members', systemResponse: 'The REST service receives the member' },
          { id: 'uc-02-f2', actor: 'System', action: '—', systemResponse: 'Bean Validation checks the constraints (BR-01…BR-04) — T-02' },
          { id: 'uc-02-f3', actor: 'System', action: '—', systemResponse: 'The email uniqueness is checked against the repository (BR-03)' },
          { id: 'uc-02-f4', actor: 'System', action: '—', systemResponse: 'The registration service persists the member (T-04) and fires the MemberRegistered event' },
          { id: 'uc-02-f5', actor: 'System', action: '—', systemResponse: '200 OK is returned' },
        ],
        postcondition: 'The member is stored; web viewers see the refreshed list.',
        extensions: [
          { id: 'uc-02-x1', step: '2a', condition: '[a constraint is violated]', behavior: '400 Bad Request with a {field: message} map (T-03).', backTo: '— (end)' },
          { id: 'uc-02-x2', step: '3a', condition: '[the email is already registered]', behavior: '409 Conflict {"email": "Email taken"} (T-03 / T-05).', backTo: '— (end)' },
          { id: 'uc-02-x3', step: '4a', condition: '[any other error]', behavior: '400 Bad Request {"error": message}.', backTo: '— (end)' },
        ],
        ruleRefs: ['BR-01', 'BR-02', 'BR-03', 'BR-04', 'BR-07', 'NFR-02'],
        includes: [],
        extends: '',
      },
      {
        id: 'uc-03',
        ref: 'UC-03',
        title: 'List members',
        primaryActor: 'Visitor',
        secondaryActors: 'API client',
        trigger: 'The registration page is opened, or GET /kitchensink/rest/members is called',
        goal: 'See all registered members, ordered by name.',
        preconditions: ['The application is deployed.'],
        mainFlow: [
          { id: 'uc-03-f1', actor: 'Visitor', action: 'Opens the registration page', systemResponse: 'The list producer loads all members ordered by name (BR-05)' },
          { id: 'uc-03-f2', actor: 'System', action: '—', systemResponse: 'The table shows ID, Name, Email, Phone and the REST URL of each member' },
          { id: 'uc-03-f3', actor: 'API client', action: 'GETs /rest/members', systemResponse: 'The same list is returned as a JSON array' },
        ],
        postcondition: 'The member list is displayed; nothing is changed.',
        extensions: [
          { id: 'uc-03-x1', step: '1a', condition: '[no members are registered]', behavior: 'The table shows "No registered members." / the JSON array is empty.', backTo: '— (end)' },
        ],
        ruleRefs: ['BR-05', 'NFR-02'],
        includes: [],
        extends: '',
      },
      {
        id: 'uc-04',
        ref: 'UC-04',
        title: 'Look up member by ID',
        primaryActor: 'API client',
        secondaryActors: '',
        trigger: 'GET /kitchensink/rest/members/{id}',
        goal: 'Fetch a single member record as JSON.',
        preconditions: [
          'The application is deployed.',
          'The client knows the member id.',
        ],
        mainFlow: [
          { id: 'uc-04-f1', actor: 'API client', action: 'Requests /rest/members/{id}', systemResponse: 'The REST service receives the id' },
          { id: 'uc-04-f2', actor: 'System', action: '—', systemResponse: 'The repository finds the member by id' },
          { id: 'uc-04-f3', actor: 'System', action: '—', systemResponse: '200 OK with the member JSON is returned' },
        ],
        postcondition: 'The member is returned; nothing is changed.',
        extensions: [
          { id: 'uc-04-x1', step: '2a', condition: '[no member has this id]', behavior: '404 Not Found (BR-06).', backTo: '— (end)' },
        ],
        ruleRefs: ['BR-06', 'NFR-02'],
        includes: [],
        extends: '',
      },
    ],
    diagrams: [
      {
        id: 'seq-01',
        title: 'Register member — web form',
        useCase: 'UC-01',
        participants: [
          { id: 'seq-01-p1', name: 'Visitor', kind: 'actor' },
          { id: 'seq-01-p2', name: 'Registration form', kind: 'boundary' },
          { id: 'seq-01-p3', name: 'MemberController', kind: 'control' },
          { id: 'seq-01-p4', name: 'MemberRegistration', kind: 'control' },
          { id: 'seq-01-p5', name: 'H2 database', kind: 'database' },
          { id: 'seq-01-p6', name: 'Member event', kind: 'queue' },
          { id: 'seq-01-p7', name: 'Member list', kind: 'collections' },
        ],
        messages: [
          { id: 'seq-01-m1', from: 'seq-01-p1', to: 'seq-01-p2', kind: 'sync', label: 'Enters name, email, phone' },
          { id: 'seq-01-m2', from: 'seq-01-p2', to: 'seq-01-p3', kind: 'sync', label: 'register()' },
          { id: 'seq-01-m3', from: 'seq-01-p3', to: 'seq-01-p4', kind: 'sync', label: 'register(member)' },
          { id: 'seq-01-m4', from: 'seq-01-p4', to: 'seq-01-p5', kind: 'sync', label: 'persist(member)' },
          { id: 'seq-01-m5', from: 'seq-01-p4', to: 'seq-01-p6', kind: 'async', label: 'fire MemberRegistered' },
          { id: 'seq-01-m6', from: 'seq-01-p6', to: 'seq-01-p7', kind: 'sync', label: 'onMemberListChanged' },
          { id: 'seq-01-m7', from: 'seq-01-p7', to: 'seq-01-p5', kind: 'sync', label: 'findAllOrderedByName()' },
          { id: 'seq-01-m8', from: 'seq-01-p3', to: 'seq-01-p2', kind: 'return', label: 'FacesMessage "Registered!"' },
        ],
        fragments: [],
      },
      {
        id: 'seq-02',
        title: 'Register member — REST API',
        useCase: 'UC-02',
        participants: [
          { id: 'seq-02-p1', name: 'API client', kind: 'actor' },
          { id: 'seq-02-p2', name: 'Members REST service', kind: 'boundary' },
          { id: 'seq-02-p3', name: 'Validator', kind: 'control' },
          { id: 'seq-02-p4', name: 'MemberRepository', kind: 'control' },
          { id: 'seq-02-p5', name: 'MemberRegistration', kind: 'control' },
          { id: 'seq-02-p6', name: 'H2 database', kind: 'database' },
        ],
        messages: [
          { id: 'seq-02-m1', from: 'seq-02-p1', to: 'seq-02-p2', kind: 'sync', label: 'POST /rest/members (JSON)' },
          { id: 'seq-02-m2', from: 'seq-02-p2', to: 'seq-02-p3', kind: 'sync', label: 'validate(member)' },
          { id: 'seq-02-m3', from: 'seq-02-p3', to: 'seq-02-p2', kind: 'return', label: 'no violations' },
          { id: 'seq-02-m4', from: 'seq-02-p2', to: 'seq-02-p4', kind: 'sync', label: 'findByEmail(email)' },
          { id: 'seq-02-m5', from: 'seq-02-p4', to: 'seq-02-p2', kind: 'return', label: 'no member with this email' },
          { id: 'seq-02-m6', from: 'seq-02-p2', to: 'seq-02-p5', kind: 'sync', label: 'register(member)' },
          { id: 'seq-02-m7', from: 'seq-02-p5', to: 'seq-02-p6', kind: 'sync', label: 'persist(member)' },
          { id: 'seq-02-m8', from: 'seq-02-p2', to: 'seq-02-p1', kind: 'return', label: '200 OK' },
        ],
        fragments: [],
      },
      {
        id: 'seq-03',
        title: 'List members',
        useCase: 'UC-03',
        participants: [
          { id: 'seq-03-p1', name: 'Visitor', kind: 'actor' },
          { id: 'seq-03-p2', name: 'Members table', kind: 'boundary' },
          { id: 'seq-03-p3', name: 'MemberListProducer', kind: 'collections' },
          { id: 'seq-03-p4', name: 'MemberRepository', kind: 'control' },
          { id: 'seq-03-p5', name: 'H2 database', kind: 'database' },
        ],
        messages: [
          { id: 'seq-03-m1', from: 'seq-03-p1', to: 'seq-03-p2', kind: 'sync', label: 'Opens the registration page' },
          { id: 'seq-03-m2', from: 'seq-03-p2', to: 'seq-03-p3', kind: 'sync', label: 'getMembers()' },
          { id: 'seq-03-m3', from: 'seq-03-p3', to: 'seq-03-p4', kind: 'sync', label: 'findAllOrderedByName()' },
          { id: 'seq-03-m4', from: 'seq-03-p4', to: 'seq-03-p5', kind: 'sync', label: 'SELECT members ORDER BY name' },
          { id: 'seq-03-m5', from: 'seq-03-p5', to: 'seq-03-p4', kind: 'return', label: 'member rows' },
          { id: 'seq-03-m6', from: 'seq-03-p4', to: 'seq-03-p3', kind: 'return', label: 'List of members (BR-05)' },
          { id: 'seq-03-m7', from: 'seq-03-p3', to: 'seq-03-p2', kind: 'return', label: 'members' },
          { id: 'seq-03-m8', from: 'seq-03-p2', to: 'seq-03-p1', kind: 'return', label: 'Renders the rows — or "No registered members."' },
        ],
        fragments: [],
      },
      {
        id: 'seq-04',
        title: 'Look up member by ID',
        useCase: 'UC-04',
        participants: [
          { id: 'seq-04-p1', name: 'API client', kind: 'actor' },
          { id: 'seq-04-p2', name: 'Members REST service', kind: 'boundary' },
          { id: 'seq-04-p3', name: 'MemberRepository', kind: 'control' },
          { id: 'seq-04-p4', name: 'H2 database', kind: 'database' },
        ],
        messages: [
          { id: 'seq-04-m1', from: 'seq-04-p1', to: 'seq-04-p2', kind: 'sync', label: 'GET /rest/members/{id}' },
          { id: 'seq-04-m2', from: 'seq-04-p2', to: 'seq-04-p3', kind: 'sync', label: 'findById(id)' },
          { id: 'seq-04-m3', from: 'seq-04-p3', to: 'seq-04-p4', kind: 'sync', label: 'SELECT member WHERE id = ?' },
          { id: 'seq-04-m4', from: 'seq-04-p4', to: 'seq-04-p3', kind: 'return', label: 'member row' },
          { id: 'seq-04-m5', from: 'seq-04-p3', to: 'seq-04-p2', kind: 'return', label: 'Member or null' },
          { id: 'seq-04-m6', from: 'seq-04-p2', to: 'seq-04-p1', kind: 'return', label: '200 member JSON — or 404 Not Found' },
        ],
        fragments: [],
      },
    ],
    rules: [
      { id: 'rule-01', ref: 'BR-01', description: 'The member name is required, 1–25 characters and may contain only letters and spaces (no digits).', source: 'Member.java — @NotNull @Size(min=1, max=25) @Pattern("[^0-9]*"); message key name_validation_message' },
      { id: 'rule-02', ref: 'BR-02', description: 'The email address is required and must be a valid email format.', source: 'Member.java — @NotNull @NotEmpty @Email' },
      { id: 'rule-03', ref: 'BR-03', description: 'An email address belongs to at most one member — a second registration with the same email is rejected.', source: 'Member.java — @UniqueConstraint(columnNames="email"); MemberResourceRESTService.emailAlreadyExists → 409' },
      { id: 'rule-04', ref: 'BR-04', description: 'The phone number is required, 10–12 digits and digits only.', source: 'Member.java — @Size(min=10, max=12) @Digits(integer=12, fraction=0); column phone_number' },
      { id: 'rule-05', ref: 'BR-05', description: 'Members are always listed ordered by name.', source: 'MemberRepository.findAllOrderedByName — Criteria API, orderBy asc name' },
      { id: 'rule-06', ref: 'BR-06', description: 'Looking up an unknown member id returns 404 Not Found.', source: 'MemberResourceRESTService.lookupMemberById' },
      { id: 'rule-07', ref: 'BR-07', description: 'Registration is atomic — the member row and the list refresh happen in one transaction; on failure the root cause is shown.', source: 'MemberRegistration — @Stateless (container-managed transactions); MemberController.getRootErrorMessage' },
      { id: 'rule-08', ref: 'NFR-01', description: 'All UI labels, validation messages and registration feedback are localized (English, Spanish, French).', source: 'Resources_en/es/fr.properties, ValidationMessages_en/es/fr.properties, KitchensinkMessages (@MessageBundle)' },
      { id: 'rule-09', ref: 'NFR-02', description: 'The REST API consumes and produces JSON.', source: 'MemberResourceRESTService — @Consumes/@Produces APPLICATION_JSON' },
    ],
    machine: {
      // Member has no status column — the machine models the registration
      // attempt (the control flow of UC-01/UC-02), not a record lifecycle.
      name: 'Registration attempt',
      states: [
        { id: 'st-entered', name: 'Entered', description: 'Member data captured — web form or REST JSON', initial: true, final: false, position: { x: 80, y: 220 } },
        { id: 'st-checked', name: 'Checked', description: 'Field constraints satisfied, ready to persist', initial: false, final: false, position: { x: 420, y: 220 } },
        { id: 'st-registered', name: 'Registered', description: 'Member row written, list refreshed', initial: false, final: true, position: { x: 760, y: 140 } },
        { id: 'st-rejected', name: 'Rejected', description: 'Turned away — validation failed or email taken', initial: false, final: true, position: { x: 420, y: 460 } },
      ],
      transitions: [
        { id: 't-01', source: '__start__', target: 'st-entered', trigger: 'Registration requested', guard: '', action: 'Capture name, email and phone (web form or REST JSON)', useCase: 'UC-01', testRef: 'TC-01' },
        { id: 't-02', source: 'st-entered', target: 'st-checked', trigger: 'Validation passed', guard: 'field constraints satisfied', action: 'Accept the member draft', useCase: 'UC-02', testRef: 'TC-02' },
        { id: 't-03', source: 'st-entered', target: 'st-rejected', trigger: 'Validation failed', guard: 'a constraint violated or the email already registered', action: 'Show the field errors (web) or the 400 / 409 response (REST)', useCase: 'UC-02', testRef: 'TC-03' },
        { id: 't-04', source: 'st-checked', target: 'st-registered', trigger: 'Persist', guard: 'email still unused', action: 'Write the member row, fire MemberRegistered, refresh the list', useCase: 'UC-01', testRef: 'TC-02' },
        { id: 't-05', source: 'st-checked', target: 'st-rejected', trigger: 'Email taken', guard: 'email registered between check and write', action: 'The unique constraint rejects the row — 409', useCase: 'UC-02', testRef: 'TC-04' },
      ],
    },
  }
  // Chapter 7: the standard embedding of the registration machine — four
  // places (one token on Entered), four bars; the rejection paths make the
  // choice points visible that a single-token state walk hides.
  return { ...doc, petri: stablePetriIds(derivePetriFromMachine(doc.machine)) }
}