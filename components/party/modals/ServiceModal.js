'use client'

import { useState, useCallback, useMemo } from 'react'
import Modal from '@components/Modal'
import Input from '@components/Input'
import Select from '@components/Select'
import PartySelectWithAdd from '@components/party/inputs/PartySelectWithAdd'
import { useAtomValue, useSetAtom } from 'jotai'
import serviceGroupsAtom from '@state/atoms/serviceGroupsAtom'
import { apiJson } from '@helpers/apiClient'
import useUnsavedChanges from '@helpers/useUnsavedChanges'
import { normalizePartyServiceConfiguration } from '@helpers/partyServiceConfiguration'
import PartyServiceBookingSettings from '@components/party/services/PartyServiceBookingSettings'
import PartyServiceConfigurationEditor from '@components/party/services/PartyServiceConfigurationEditor'
import partyTheme from '@components/party/PartyCompanyTheme.module.css'

const specializationOptions = [
  { value: 'animator', label: 'Аниматор' },
  { value: 'magician', label: 'Фокусник' },
  { value: 'host', label: 'Ведущий' },
  { value: 'photographer', label: 'Фотограф' },
  { value: 'workshop', label: 'Мастер-класс' },
  { value: 'other', label: 'Другое' },
]

export function ServiceCreateModal({
  open,
  title = 'Новая услуга',
  serviceDraft,
  setServiceDraft,
  onClose,
  onSubmit,
  saving,
  activeCompanyId,
  serviceGroups: controlledServiceGroups,
  setServiceGroups: setControlledServiceGroups,
}) {
  const sharedServiceGroups = useAtomValue(serviceGroupsAtom)
  const setSharedServiceGroups = useSetAtom(serviceGroupsAtom)
  const serviceGroups = controlledServiceGroups ?? sharedServiceGroups
  const setServiceGroups = setControlledServiceGroups ?? setSharedServiceGroups
  const isPricedPerParticipant = serviceDraft.configuration?.fields?.some(({ type }) => type === 'participantPricing')
  const [groupModalOpen, setGroupModalOpen] = useState(false)
  const [parameterModalOpen, setParameterModalOpen] = useState(false)
  const [groupDraft, setGroupDraft] = useState({ title: '', order: 0 })
  const [groupSaving, setGroupSaving] = useState(false)
  const [groupError, setGroupError] = useState('')
  const [submitError, setSubmitError] = useState('')
  const hasUnsavedChanges = useUnsavedChanges(serviceDraft, open)
  const hasUnsavedGroupChanges = useUnsavedChanges(groupDraft, groupModalOpen)

  const requestHeaders = useMemo(
    () =>
      activeCompanyId
        ? {
            'Content-Type': 'application/json',
            'x-partycrm-company-id': activeCompanyId,
          }
        : { 'Content-Type': 'application/json' },
    [activeCompanyId]
  )

  const handleChange = (field) => (val) => {
    setServiceDraft((prev) => ({ ...prev, [field]: val }))
  }

  const groupOptions = [
    { value: '', label: 'Без группы' },
    ...[...serviceGroups]
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map((g) => ({ value: g._id, label: g.title })),
  ]

  const handleGroupCreate = useCallback(async () => {
    setGroupError('')
    setGroupSaving(true)
    try {
      const response = await apiJson('/api/party/service-groups', {
        method: 'POST',
        headers: requestHeaders,
        body: JSON.stringify({ title: groupDraft.title }),
      })
      if (response.data) {
        setServiceGroups((prev) => [...prev, response.data])
        setServiceDraft((prev) => ({ ...prev, groupId: response.data._id }))
      }
      setGroupModalOpen(false)
      setGroupDraft({ title: '' })
    } catch (err) {
      setGroupError(err.message || 'Не удалось создать группу')
    } finally {
      setGroupSaving(false)
    }
  }, [groupDraft.title, requestHeaders, setServiceGroups, setServiceDraft])

  const handleSubmit = async () => {
    setSubmitError('')
    if (!serviceDraft.title?.trim()) {
      setSubmitError('Укажите название услуги')
      return
    }
    try {
      normalizePartyServiceConfiguration(serviceDraft.configuration)
      await onSubmit()
    } catch (error) {
      setSubmitError(error.message || 'Не удалось сохранить услугу')
    }
  }

  const footerContent = ({ requestClose }) => (
    <div className="flex flex-col w-full gap-1">
      {submitError && (
        <div role="alert" className="px-3 py-2 text-sm text-red-600 rounded bg-red-50">
          {submitError}
        </div>
      )}
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          className="px-4 py-2 text-sm font-semibold text-gray-700 transition border border-gray-300 rounded cursor-pointer hover:bg-gray-50"
          onClick={requestClose}
        >
          Отмена
        </button>
        <button
          type="button"
          className={`${partyTheme.buttonPrimary} min-h-11 rounded px-4 py-2 text-sm font-semibold`}
          disabled={saving}
          onClick={handleSubmit}
        >
          {saving ? 'Сохранение...' : 'Сохранить'}
        </button>
      </div>
    </div>
  )

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        inactive={parameterModalOpen || groupModalOpen}
        hasUnsavedChanges={hasUnsavedChanges}
        title={title}
        tone="party"
        size="full"
        footer={footerContent}
      >
        <div className="flex flex-col gap-2">
          <Input
            label="Название услуги"
            value={serviceDraft.title || ''}
            onChange={handleChange('title')}
            placeholder="Название услуги"
            fullWidth
            tone="party"
            required
          />
          <PartySelectWithAdd
            label="Группа"
            addLabel="Создать группу"
            value={serviceDraft.groupId || ''}
            disabled={saving}
            onChange={(event) => handleChange('groupId')(event.target.value)}
            onAdd={() => {
              setGroupDraft({ title: '', order: 0 })
              setGroupError('')
              setGroupModalOpen(true)
            }}
          >
            {groupOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </PartySelectWithAdd>
          <Select
            label="Специализация"
            value={serviceDraft.specialization || 'other'}
            onChange={handleChange('specialization')}
            options={specializationOptions}
            fullWidth
            tone="party"
          />
          <Input
            label={serviceDraft.configuration ? 'Базовая длительность, мин' : 'Длительность, мин'}
            type="number"
            value={serviceDraft.duration || ''}
            onChange={handleChange('duration')}
            step={5}
            fullWidth
            tone="party"
          />
          {!isPricedPerParticipant && (
            <Input
              label={serviceDraft.configuration ? 'Базовая цена, ₽' : 'Цена, ₽'}
              type="number"
              value={serviceDraft.price || ''}
              onChange={handleChange('price')}
              step={1000}
              fullWidth
              tone="party"
            />
          )}
          <PartyServiceConfigurationEditor
            value={serviceDraft.configuration}
            onChange={handleChange('configuration')}
            disabled={saving}
            onDialogOpenChange={setParameterModalOpen}
          />
          <PartyServiceBookingSettings companyId={activeCompanyId} value={serviceDraft} onChange={setServiceDraft} disabled={saving} />
        </div>
      </Modal>

      {/* Group creation modal */}
      <Modal
        open={groupModalOpen}
        onClose={() => { if (!groupSaving) setGroupModalOpen(false) }}
        disableBackdropClick={groupSaving}
        hasUnsavedChanges={hasUnsavedGroupChanges}
        title="Новая группа услуг"
        tone="party"
        size="sm"
        footer={({ requestClose }) => (
          <div className="flex gap-2">
            <button
              type="button"
              className="px-4 py-2 text-sm font-semibold text-gray-700 transition border border-gray-300 rounded cursor-pointer hover:bg-gray-50"
              onClick={requestClose}
              disabled={groupSaving}
            >
              Отмена
            </button>
            <button
              type="button"
              className={`${partyTheme.buttonPrimary} min-h-11 rounded px-4 py-2 text-sm font-semibold`}
              disabled={groupSaving || !groupDraft.title.trim()}
              onClick={handleGroupCreate}
            >
              {groupSaving ? 'Сохранение...' : 'Создать'}
            </button>
          </div>
        )}
      >
        <div className="flex flex-col gap-2">
          {groupError && <p role="alert" className="text-sm text-red-800">{groupError}</p>}
          <Input
            label="Название группы"
            value={groupDraft.title}
            onChange={(val) =>
              setGroupDraft((prev) => ({ ...prev, title: val }))
            }
            placeholder="Название группы"
            fullWidth
            tone="party"
            required
          />
        </div>
      </Modal>
    </>
  )
}

export default ServiceCreateModal
