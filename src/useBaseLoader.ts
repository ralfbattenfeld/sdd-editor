import { useRef } from 'react'
import type { ChangeEvent } from 'react'
import { useSdd } from './store'
import { importDocument } from './serialization'
import { baseDataModelFromDocument, baseRulesFromDocument } from './base'

/**
 * The "Set base…" / "Re-sync…" flow shared by chapter 2 (base data model) and
 * chapter 6 (base rules): pick another SDD document, embed its chapter 2 /
 * chapter 6 as this document's read-only base layer.
 *
 * The base content must not be empty — embedding nothing would be a no-op the
 * analyst cannot see, so an empty source chapter is reported instead.
 */
export function useBaseLoader(kind: 'dataModel' | 'rules') {
  const fileRef = useRef<HTMLInputElement>(null)
  const setBaseDataModel = useSdd(s => s.setBaseDataModel)
  const setBaseRules = useSdd(s => s.setBaseRules)

  const open = (): void => fileRef.current?.click()

  const onFile = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      const source = importDocument(await file.text(), file.name)
      if (!source) throw new Error('not an SDD document')

      const empty = kind === 'dataModel'
        ? source.datamodel.entities.length === 0 && source.datamodel.relationships.length === 0
        : source.rules.length === 0
      if (empty) {
        window.alert(`The chosen document has no ${kind === 'dataModel' ? 'data model' : 'functional rules'} to embed as a base.`)
        return
      }

      if (kind === 'dataModel') setBaseDataModel(baseDataModelFromDocument(source, file.name))
      else setBaseRules(baseRulesFromDocument(source, file.name))
    } catch {
      window.alert('Could not load the base — expected an SDD document exported from this tool (.json).')
    } finally {
      event.target.value = ''
    }
  }

  return { fileRef, open, onFile }
}