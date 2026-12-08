'use client'

import { useId } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faPlus } from '@fortawesome/free-solid-svg-icons/faPlus'
import partyTheme from '@components/party/PartyCompanyTheme.module.css'

export default function PartySelectWithAdd({ label, addLabel, onAdd, disabled, children, ...selectProps }) {
  const id = useId()
  return (
    <div className="min-w-0 space-y-1">
      <label htmlFor={id} className="block text-sm font-medium">{label}</label>
      <div className="flex items-stretch gap-2">
        <select
          id={id}
          disabled={disabled}
          className="min-h-11 w-full min-w-0 cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 aria-invalid:border-red-700 disabled:cursor-not-allowed sm:text-sm"
          {...selectProps}
        >
          {children}
        </select>
        {onAdd && (
          <button type="button" className={`${partyTheme.buttonPrimary} inline-grid size-11 shrink-0 cursor-pointer place-items-center rounded-lg`} aria-label={addLabel} title={addLabel} aria-haspopup="dialog" disabled={disabled} onClick={onAdd}>
            <FontAwesomeIcon icon={faPlus} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  )
}
