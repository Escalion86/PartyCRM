'use client'

import { useRef, useState } from 'react'
import LocationModal from '@components/party/modals/LocationModal'
import { apiJson } from '@helpers/apiClient'
import { EMPTY_LOCATION } from '@helpers/partyHelpers'

export default function PartyOrderLocationCreateModal({ companyId, companySettings, onCompanySettingsChange, onClose, onCreated }) {
  const [draft, setDraft] = useState(EMPTY_LOCATION)
  const [saving, setSaving] = useState(false)
  const pending = useRef(false)

  const save = async () => {
    if (pending.current) return
    pending.current = true
    setSaving(true)
    try {
      const { data } = await apiJson('/api/party/locations', {
        method: 'POST',
        headers: { 'x-partycrm-company-id': companyId },
        body: JSON.stringify(draft),
      })
      onCreated(data)
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  return <LocationModal open title="Новое помещение" locationDraft={draft} setLocationDraft={setDraft}
    saving={saving} onClose={onClose} onSubmit={save} activeCompanyId={companyId}
    companySettings={companySettings} onCompanySettingsChange={onCompanySettingsChange} />
}
