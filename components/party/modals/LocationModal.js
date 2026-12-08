'use client'

import { useId, useMemo, useState } from 'react'
import Modal from '@components/Modal'
import Input from '@components/Input'
import TownPicker from '@components/TownPicker'
import Textarea from '@components/Textarea'
import { apiJson } from '@helpers/apiClient'
import {
  normalizeAddressPoolString,
  normalizeTownList,
} from '@helpers/addressPool'
import useUnsavedChanges from '@helpers/useUnsavedChanges'
import FieldHelp from '@components/FieldHelp'
import PartyWorkingScheduleEditor from '@components/party/locations/PartyWorkingScheduleEditor'
import PartyServiceConfigurationEditor from '@components/party/services/PartyServiceConfigurationEditor'
import partyTheme from '@components/party/PartyCompanyTheme.module.css'

export default function LocationModal({
  open,
  title = 'Новая точка',
  locationDraft,
  setLocationDraft,
  saving,
  onClose,
  onSubmit,
  isEdit = false,
  companySettings,
  activeCompanyId,
  onCompanySettingsChange,
}) {
  const hasUnsavedChanges = useUnsavedChanges(locationDraft, open)
  const [rentalDialogOpen, setRentalDialogOpen] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const venueFieldsId = useId()
  const handleChange = (field) => (value) => {
    if (field.includes('.')) {
      const [parent, child] = field.split('.')
      setLocationDraft((prev) => ({
        ...prev,
        [parent]: { ...prev[parent], [child]: value },
      }))
    } else {
      setLocationDraft((prev) => ({ ...prev, [field]: value }))
    }
  }

  const townOptions = useMemo(
    () => (Array.isArray(companySettings?.towns) ? companySettings.towns : []),
    [companySettings?.towns]
  )

  const handleCreateTown = async (townName) => {
    const normalizedTown = normalizeAddressPoolString(townName)
    if (!normalizedTown) return

    const nextTowns = normalizeTownList([...townOptions, normalizedTown])

    try {
      const response = await apiJson('/api/party/company-settings', {
        method: 'PATCH',
        headers: activeCompanyId
          ? { 'x-partycrm-company-id': activeCompanyId }
          : undefined,
        body: JSON.stringify({ towns: nextTowns }),
      })
      onCompanySettingsChange?.(response.data?.settings ?? response.data ?? {})
    } catch {
      // ignore
    }
  }

  const submit = async () => {
    setSubmitError('')
    if (!locationDraft.title?.trim()) {
      setSubmitError('Укажите название помещения.')
      return
    }
    try {
      await onSubmit()
    } catch (error) {
      setSubmitError(error.message || 'Не удалось сохранить помещение.')
    }
  }

  const footerContent = ({ requestClose }) => (
    <div className="grid gap-2">
      {submitError && <p role="alert" className="text-sm text-red-800">{submitError}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          className="cursor-pointer rounded border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50"
          onClick={requestClose}
          disabled={saving}
        >
          Отмена
        </button>
        <button
          type="button"
          className={`${partyTheme.buttonPrimary} min-h-11 rounded px-4 py-2 text-sm font-semibold`}
          onClick={submit}
          disabled={saving}
        >
          {saving ? 'Сохранение…' : isEdit ? 'Сохранить' : 'Добавить помещение'}
        </button>
      </div>
    </div>
  )

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!saving) {
          setSubmitError('')
          onClose()
        }
      }}
      disableBackdropClick={saving}
      hasUnsavedChanges={hasUnsavedChanges}
      inactive={rentalDialogOpen}
      title={title}
      tone="party"
      size="full"
      footer={footerContent}
    >
      <div className="flex flex-col gap-2 pt-1">
        <Input
          label="Название"
          value={locationDraft.title}
          onChange={handleChange('title')}
          placeholder="Зал на Мира"
          fullWidth
          tone="party"
        />

        <TownPicker
          value={locationDraft.address?.town || ''}
          onChange={(town) => handleChange('address.town')(town ?? '')}
          townOptions={townOptions}
          onCreateTown={handleCreateTown}
          tone="party"
          noMargin
        />

        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            label="Улица"
            value={locationDraft.address?.street || ''}
            onChange={handleChange('address.street')}
            fullWidth
            tone="party"
          />
          <Input
            label="Дом"
            value={locationDraft.address?.house || ''}
            onChange={handleChange('address.house')}
            fullWidth
            tone="party"
          />
        </div>

        <Input
          label="Зал/комната"
          value={locationDraft.address?.room || ''}
          onChange={handleChange('address.room')}
          fullWidth
          tone="party"
        />

        <Textarea
          label="Комментарий"
          value={locationDraft.address?.comment || ''}
          onChange={handleChange('address.comment')}
          fullWidth
          tone="party"
          rows={2}
          placeholder="Например: вход со двора, домофон 12, парковка у шлагбаума"
        />
        <fieldset
          className="mt-3 space-y-3 rounded-xl border border-sky-100 p-3"
          disabled={saving}
        >
          <legend className="px-1 text-sm font-semibold text-slate-800">
            Занятость площадки
          </legend>
          <label className="block text-sm text-slate-700">Стоимость аренды за час, ₽<input className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2" type="number" min={0} step="0.01" value={locationDraft.hourlyRentalRate ?? 0} onChange={(event) => handleChange('hourlyRentalRate')(event.target.value)} /></label>
          <details className="rounded-lg border border-slate-200 px-3">
            <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">Гибкий расчёт аренды</summary>
            <div className="pb-3">
              <p className="text-sm text-slate-600">Ставка применяется за каждый оплачиваемый час. Разовые доплаты начисляются один раз за место.</p>
              <PartyServiceConfigurationEditor title="Параметры почасовой ставки" priceOnly disabled={saving}
                value={locationDraft.rentalConfiguration?.hourlyRate} onChange={handleChange('rentalConfiguration.hourlyRate')} onDialogOpenChange={setRentalDialogOpen} />
              <PartyServiceConfigurationEditor title="Параметры разовых доплат" priceOnly disabled={saving}
                value={locationDraft.rentalConfiguration?.extras} onChange={handleChange('rentalConfiguration.extras')} onDialogOpenChange={setRentalDialogOpen} />
            </div>
          </details>
          <details><summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">Рабочий график помещения</summary><PartyWorkingScheduleEditor value={locationDraft.workingSchedule || null} onChange={handleChange('workingSchedule')} disabled={saving} /></details>
          <label className="block text-sm text-slate-700">
            Режим использования
            <select
              className="mt-1 min-h-11 w-full cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-2"
              value={locationDraft.usageMode || 'exclusive'}
              onChange={(event) =>
                handleChange('usageMode')(event.target.value)
              }
            >
              <option value="exclusive">Одно мероприятие одновременно</option>
              <option value="shared">Совместные билетные сеансы</option>
            </select>
          </label>
          <p className="text-xs text-slate-500">
            Частный заказ занимает площадку целиком. Для совместных сеансов
            суммарная вместимость не может превышать вместимость площадки.
          </p>
          <div>
            <div className="flex items-center gap-1 text-sm text-slate-700">
              <label htmlFor={`${venueFieldsId}-capacity`}>
                Вместимость площадки
              </label>
              <FieldHelp
                label="Вместимость площадки"
                text="Если вместимость не указана, нельзя планировать одновременные билетные сеансы. Для совместных сеансов укажите общую вместимость площадки."
              />
            </div>
            <input
              id={`${venueFieldsId}-capacity`}
              className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2"
              type="number"
              min={0}
              step={1}
              value={locationDraft.capacity ?? ''}
              onChange={(event) => handleChange('capacity')(event.target.value)}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm text-slate-700">
              Подготовка до начала, минут
              <input
                className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2"
                type="number"
                min={0}
                max={1440}
                step={1}
                value={locationDraft.preparationMinutes ?? 0}
                onChange={(event) =>
                  handleChange('preparationMinutes')(event.target.value)
                }
              />
            </label>
            <label className="block text-sm text-slate-700">
              Уборка после окончания, минут
              <input
                className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2"
                type="number"
                min={0}
                max={1440}
                step={1}
                value={locationDraft.cleanupMinutes ?? 0}
                onChange={(event) =>
                  handleChange('cleanupMinutes')(event.target.value)
                }
              />
            </label>
          </div>
          <p className="text-xs text-slate-500">
            Время подготовки и уборки также учитывается при проверке
            пересечений.
          </p>
        </fieldset>
      </div>
    </Modal>
  )
}
