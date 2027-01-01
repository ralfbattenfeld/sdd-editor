import type { SeqMessage, SeqParticipant, SeqParticipantKind, SequenceDiagram, UseCase } from './types'

/**
 * The em-dash the samples (and analysts) write for "nothing here" — treated
 * as empty so a placeholder does not become a self call or a label.
 */
function meaningful(text: string): string {
  const trimmed = text.trim()
  return trimmed === '—' || trimmed === '-' || trimmed === '--' ? '' : trimmed
}

/**
 * Sequence scaffolding — turn a use case's main flow (chapter 3) into a
 * diagram skeleton (chapter 4), so a business analyst *edits* instead of
 * building from scratch:
 *
 *  - one lifeline per actor the flow names (plus the primary actor even when
 *    no step names it) and one placeholder lifeline **System** (boundary)
 *    standing for everything behind the interface — the analyst renames it
 *    or replaces it with the real participants;
 *  - every actor-driven step becomes a sync arrow actor → System, and its
 *    system response a return arrow System → that actor;
 *  - a system step's response becomes a return arrow System → the primary
 *    actor (or the first actor lifeline when the use case has none);
 *  - a system step with an action becomes a self call on System (internal
 *    processing). No flow text is dropped.
 *
 * Pure function — id generation is injected so tests control the ids.
 */
export function scaffoldDiagramFromUseCase(
  uc: UseCase,
  newId: (prefix: string) => string,
): SequenceDiagram {
  const participants: SeqParticipant[] = []
  const lifeline = (name: string, kind: SeqParticipantKind): SeqParticipant => {
    const existing = participants.find(p => p.name.trim().toLowerCase() === name.trim().toLowerCase())
    if (existing) return existing
    const participant: SeqParticipant = { id: newId('part'), name, kind }
    participants.push(participant)
    return participant
  }

  const primary = uc.primaryActor.trim()
  const primaryLifeline = primary ? lifeline(primary, 'actor') : undefined
  const system = lifeline('System', 'boundary')

  // System responses go back to the primary actor — or to the first actor
  // lifeline when the use case has none (never to System itself).
  const respondTo = (): SeqParticipant | undefined =>
    primaryLifeline ?? participants.find(p => p.id !== system.id)

  const messages: SeqMessage[] = []
  for (const step of uc.mainFlow) {
    const actor = step.actor.trim()
    const action = meaningful(step.action)
    const response = meaningful(step.systemResponse)
    const isActorStep = actor !== '' && actor.toLowerCase() !== 'system'
    const actorLifeline = isActorStep ? lifeline(actor, 'actor') : undefined

    // the request: the actor does something → arrow to the system
    if (actorLifeline && action) {
      messages.push({ id: newId('msg'), from: actorLifeline.id, to: system.id, kind: 'sync', label: action })
    }
    // the response the step records → arrow back to the actor (the step's own
    // actor when it names one, otherwise the primary actor)
    if (response) {
      const to = actorLifeline ?? respondTo()
      if (to && to.id !== system.id) {
        messages.push({ id: newId('msg'), from: system.id, to: to.id, kind: 'return', label: response })
      }
    }
    // internal processing a system step describes → self call on System
    if (!isActorStep && action) {
      messages.push({ id: newId('msg'), from: system.id, to: system.id, kind: 'self', label: action })
    }
  }

  return {
    id: newId('seq'),
    title: uc.title.trim() || uc.ref.trim() || 'Sequence diagram',
    useCase: uc.ref,
    participants,
    messages,
    fragments: [],
  }
}