'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
import { canPartyAccess } from '@helpers/partyRolePermissions'
import { isPartyTicketingEnabled } from '@helpers/partyTicketing'
import { faMagnifyingGlass } from '@fortawesome/free-solid-svg-icons/faMagnifyingGlass'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { apiJson } from '@helpers/apiClient'
import { normalizeCompanyDictionary } from '@helpers/companySettings'
import { formatAddressPoolShort } from '@helpers/addressPool'
import partyTheme from '@components/party/PartyCompanyTheme.module.css'
import getPersonFullName from '@helpers/getPersonFullName'
import {
  formatPartyClientFullName,
  getPartyClientNameError,
  PARTY_CLIENT_NAME_PLACEHOLDER,
  resolvePartyClientNameParts,
} from '@helpers/partyClientFullName'
import DateInput from '@components/DateInput'
import PhoneInput from '@components/PhoneInput'
import Input from '@components/Input'
import Select from '@components/Select'
import Textarea from '@components/Textarea'
import CheckBox from '@components/CheckBox'
import Modal from '@components/Modal'
import ContactsIconsButtons from '@components/ContactsIconsButtons'
import PartyAddressBlock from '@components/party/inputs/PartyAddressBlock'
import PartyDictionaryPicker from '@components/party/inputs/PartyDictionaryPicker'
import PartyAvitoConversationsPanel from '@components/party/integrations/PartyAvitoConversationsPanel'
import PartyTelegramConversationsPanel from '@components/party/integrations/PartyTelegramConversationsPanel'
import PartyVkConversationsPanel from '@components/party/integrations/PartyVkConversationsPanel'
import useUnsavedChanges from '@helpers/useUnsavedChanges'

const ClientTicketHistory = dynamic(
  () => import('@components/party/ticketing/ClientTicketHistory')
)

const similarReasonLabels = {
  phone: 'телефон',
  whatsapp: 'WhatsApp',
  viber: 'Viber',
  email: 'email',
  telegram: 'Telegram',
  max: 'MAX',
  vk: 'VK',
  instagram: 'Instagram',
}

const createSignificantDate = () => ({
  title: '',
  date: null,
  comment: '',
})

const normalizeSignificantDates = (items) =>
  (Array.isArray(items) ? items : [])
    .map((item) => ({
      title: String(item?.title ?? '').trim(),
      date: item?.date || null,
      comment: String(item?.comment ?? '').trim(),
    }))
    .filter((item) => item.title || item.date || item.comment)

const formatDate = (value) => {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
}

const ClientViewSection = ({ title, children }) => (
  <section className="rounded-lg border border-sky-100 bg-white p-3">
    <div className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">
      {title}
    </div>
    {children}
  </section>
)

const ClientViewLine = ({ label, children }) => (
  <div className="grid gap-1 text-sm sm:grid-cols-[10rem_1fr]">
    <div className="font-semibold text-slate-500">{label}</div>
    <div className="min-w-0 break-words text-slate-900">{children || '-'}</div>
  </div>
)

export function ClientViewModal({
  open,
  client,
  onClose,
  canManage = false,
  onEdit,
  companyId = '',
  ticketContext = null,
}) {
  const significantDates = Array.isArray(client?.significantDates)
    ? client.significantDates
    : []
  const address = formatAddressPoolShort({ ...client?.address, town: client?.town })
  const hasLegalRequisites = Boolean(
    client?.legalName ||
    client?.legalAddress ||
    client?.inn ||
    client?.kpp ||
    client?.ogrn ||
    client?.bankName ||
    client?.bik ||
    client?.checkingAccount ||
    client?.correspondentAccount
  )

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Просмотр клиента"
      tone="party"
      size="full"
      footer={
        <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            className="cursor-pointer rounded border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50"
            onClick={onClose}
          >
            Закрыть
          </button>
          {canManage ? (
            <button
              type="button"
              className={`${partyTheme.buttonPrimary} min-h-11 rounded px-4 py-2 text-sm font-semibold`}
              onClick={() => onEdit?.(client)}
            >
              Редактировать
            </button>
          ) : null}
        </div>
      }
    >
      <div className="grid gap-3">
        <ClientViewSection title="Клиент">
          <div className="grid gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-sky-100 bg-sky-50 text-base font-bold text-sky-700">
                {getPersonFullName(client, 'К').slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="text-lg font-semibold break-words text-slate-950">
                  {getPersonFullName(client, 'Без имени')}
                </div>
                {client?.leadSource ? (
                  <div className="text-sm text-slate-500">
                    Откуда узнал о компании: {client.leadSource}
                  </div>
                ) : null}
              </div>
            </div>
            <ContactsIconsButtons
              user={client}
              showChat
              className="my-0 flex-wrap"
            />
          </div>
        </ClientViewSection>

        {open &&
        companyId &&
        client?._id &&
        canPartyAccess(ticketContext, { resource: 'tickets' }) &&
        canPartyAccess(ticketContext, { resource: 'tickets.contacts' }) ? (
          <ClientTicketHistory
            key={String(client._id)}
            companyId={companyId}
            clientId={String(client._id)}
            enabled={isPartyTicketingEnabled(ticketContext?.company)}
            canFinance={canPartyAccess(ticketContext, {
              resource: 'tickets.finance',
            })}
          />
        ) : null}

        <ClientViewSection title="Контакты">
          <div className="grid gap-2">
            <ClientViewLine label="Телефон">
              {client?.phone ? `+${client.phone}` : ''}
            </ClientViewLine>
            <ClientViewLine label="WhatsApp">
              {client?.whatsapp ? `+${client.whatsapp}` : ''}
            </ClientViewLine>
            <ClientViewLine label="Viber">
              {client?.viber ? `+${client.viber}` : ''}
            </ClientViewLine>
            <ClientViewLine label="Telegram">
              {client?.telegram ? `@${client.telegram}` : ''}
            </ClientViewLine>
            <ClientViewLine label="MAX">{client?.max}</ClientViewLine>
            <ClientViewLine label="Instagram">
              {client?.instagram ? `@${client.instagram}` : ''}
            </ClientViewLine>
            <ClientViewLine label="VK">
              {client?.vk ? `@${client.vk}` : ''}
            </ClientViewLine>
            <ClientViewLine label="Email">{client?.email}</ClientViewLine>
            <ClientViewLine label="Предпочтительный канал">
              {client?.preferredContactChannelOther ||
                client?.preferredContactChannel}
            </ClientViewLine>
          </div>
        </ClientViewSection>

        {address ? (
          <ClientViewSection title="Адрес">
            <p className="text-sm text-slate-700">{address}</p>
          </ClientViewSection>
        ) : null}

        {client?.comment ? (
          <ClientViewSection title="Комментарий">
            <div className="text-sm whitespace-pre-wrap text-slate-700">
              {client.comment}
            </div>
          </ClientViewSection>
        ) : null}

        {significantDates.length > 0 ? (
          <ClientViewSection title="Значимые даты">
            <div className="grid gap-2">
              {significantDates.map((item, index) => (
                <div
                  key={`${item.title || 'date'}-${index}`}
                  className="rounded border border-slate-100 bg-slate-50 p-2 text-sm"
                >
                  <div className="font-semibold text-slate-900">
                    {item.title || 'Дата'}
                  </div>
                  <div className="text-slate-600">{formatDate(item.date)}</div>
                  {item.comment ? (
                    <div className="mt-1 whitespace-pre-wrap text-slate-700">
                      {item.comment}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </ClientViewSection>
        ) : null}

        {hasLegalRequisites ? (
          <ClientViewSection title="Реквизиты">
            <div className="grid gap-2">
              <ClientViewLine label="Юр. название">
                {client?.legalName}
              </ClientViewLine>
              <ClientViewLine label="Юр. адрес">
                {client?.legalAddress}
              </ClientViewLine>
              <ClientViewLine label="ИНН">{client?.inn}</ClientViewLine>
              <ClientViewLine label="КПП">{client?.kpp}</ClientViewLine>
              <ClientViewLine label="ОГРН">{client?.ogrn}</ClientViewLine>
              <ClientViewLine label="Банк">{client?.bankName}</ClientViewLine>
              <ClientViewLine label="БИК">{client?.bik}</ClientViewLine>
              <ClientViewLine label="Р/с">
                {client?.checkingAccount}
              </ClientViewLine>
              <ClientViewLine label="К/с">
                {client?.correspondentAccount}
              </ClientViewLine>
            </div>
          </ClientViewSection>
        ) : null}
      </div>
    </Modal>
  )
}

export function ClientSelectModal({
  open,
  clients,
  onClose,
  onSelect,
  onAddNew,
}) {
  const [search, setSearch] = useState('')

  const filtered = clients.filter((c) => {
    const name = getPersonFullName(c, '').toLowerCase()
    const fullName = formatPartyClientFullName(c).toLowerCase()
    const phone = String(c.phone || '')
    const q = search.trim().toLowerCase()
    return name.includes(q) || fullName.includes(q) || phone.includes(q)
  })

  const footerContent = (
    <div className="flex gap-2">
      <button
        type="button"
        className="cursor-pointer rounded border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50"
        onClick={onClose}
      >
        Отмена
      </button>
      <button
        type="button"
        className={`${partyTheme.buttonPrimary} min-h-11 rounded px-4 py-2 text-sm font-semibold`}
        onClick={() => {
          onAddNew()
        }}
      >
        + Новый клиент
      </button>
    </div>
  )

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Выбрать клиента"
      tone="party"
      size="full"
      footer={footerContent}
    >
      <div className="flex flex-col gap-2">
        <Input
          placeholder="Поиск по имени или телефону..."
          value={search}
          onChange={setSearch}
          fullWidth
          size="sm"
          tone="party"
          prefix={
            <FontAwesomeIcon
              icon={faMagnifyingGlass}
              className="h-4 w-4 text-gray-400"
            />
          }
        />
        <div className="max-h-72 overflow-auto">
          {filtered.length === 0 && (
            <p className="p-2 text-center text-sm text-gray-500">
              Клиенты не найдены
            </p>
          )}
          {filtered.map((client) => (
            <div
              key={client._id}
              className="cursor-pointer border-b border-gray-200 p-2 hover:bg-sky-50"
              onClick={() => {
                onSelect(client)
                onClose()
              }}
            >
              <p className="text-base font-medium">
                {getPersonFullName(client, 'Без имени')}
              </p>
              <p className="text-sm text-gray-500">
                {client.phone ? `+${client.phone}` : 'Телефон не указан'}
              </p>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  )
}

export function ClientFormModal({
  open,
  title = 'Новый клиент',
  clientDraft,
  setClientDraft,
  onClose,
  onSubmit,
  saving,
  activeCompanyId = '',
  companySettings,
  onCompanySettingsChange,
  canManage = false,
  onSimilarClientSelect,
  onMergeSimilarClient,
  initialFullName,
  onDraftChange,
  onDraftDirtyChange,
  saveLabel = 'Сохранить',
}) {
  const nameKey = JSON.stringify([
    clientDraft._id,
    clientDraft.firstName,
    clientDraft.secondName,
    clientDraft.thirdName,
  ])
  const [nameEdit, setNameEdit] = useState(() => typeof initialFullName === 'string' ? { key: nameKey, value: initialFullName } : null)
  const [foundSimilarClients, setFoundSimilarClients] = useState(null)
  const [submitError, setSubmitError] = useState('')
  const currentNameEdit = open && nameEdit?.key === nameKey ? nameEdit : null
  if (nameEdit && !currentNameEdit) setNameEdit(null)
  const fullName = currentNameEdit?.value ?? formatPartyClientFullName(clientDraft)
  const nameParts = currentNameEdit ? resolvePartyClientNameParts(fullName, clientDraft) : null
  const nameError = nameParts ? getPartyClientNameError(nameParts) : ''
  const hasUnsavedChanges = useUnsavedChanges(
    nameParts ? { ...clientDraft, ...nameParts } : clientDraft,
    open,
    clientDraft._id
  )
  useEffect(() => {
    onDraftChange?.({ open, draft: clientDraft, fullName })
  }, [open, clientDraft, fullName, onDraftChange])
  useEffect(() => {
    onDraftDirtyChange?.(hasUnsavedChanges)
    return () => onDraftDirtyChange?.(false)
  }, [hasUnsavedChanges, onDraftDirtyChange])

  const duplicateInput = JSON.stringify({
    phone: clientDraft.phone, whatsapp: clientDraft.whatsapp, viber: clientDraft.viber,
    email: clientDraft.email, telegram: clientDraft.telegram, max: clientDraft.max,
    vk: clientDraft.vk, instagram: clientDraft.instagram, excludeClientId: clientDraft._id,
  })
  const lookupDuplicates = Boolean(onSimilarClientSelect)
  useEffect(() => {
    if (!open || !lookupDuplicates || !canManage || !activeCompanyId) return
    const { excludeClientId, ...contacts } = JSON.parse(duplicateInput)
    if (!Object.values(contacts).some((value) => String(value ?? '').trim())) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const { data } = await apiJson('/api/party/clients/similar', {
          method: 'POST',
          headers: { 'x-partycrm-company-id': activeCompanyId },
          body: JSON.stringify({ ...contacts, excludeClientId }),
          signal: controller.signal,
        })
        if (!controller.signal.aborted) setFoundSimilarClients({ input: duplicateInput, clients: data })
      } catch {
        if (!controller.signal.aborted) setFoundSimilarClients(null)
      }
    }, 350)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [open, lookupDuplicates, canManage, activeCompanyId, duplicateInput])
  const suggestions = foundSimilarClients?.input === duplicateInput ? foundSimilarClients.clients : []
  const preferredChannelOptions = [
    { value: '', label: 'Не выбран' },
    { value: 'phone', label: 'Телефон' },
    { value: 'telegram', label: 'Telegram' },
    { value: 'whatsapp', label: 'WhatsApp' },
    { value: 'max', label: 'MAX' },
    { value: 'vk', label: 'VK' },
    { value: 'other', label: 'Другое' },
  ]

  const compactFieldProps = {
    fullWidth: true,
    tone: 'party',
    noMargin: true,
  }

  const compactPhoneProps = {
    tone: 'party',
    noMargin: true,
    className: 'w-full',
  }

  const hasLegalRequisites = Boolean(
    clientDraft.legalName ||
    clientDraft.legalAddress ||
    clientDraft.inn ||
    clientDraft.kpp ||
    clientDraft.ogrn ||
    clientDraft.bankName ||
    clientDraft.bik ||
    clientDraft.checkingAccount ||
    clientDraft.correspondentAccount
  )
  const isLegalEntity = clientDraft.isLegalEntity ?? hasLegalRequisites

  const handleChange = (field) => (value) => {
    setClientDraft((prev) => ({ ...prev, [field]: value }))
  }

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

  const handleLeadSourceCreate = useCallback(
    async (leadSource) => {
      if (!activeCompanyId) return

      const normalizedLeadSource = String(leadSource ?? '').trim()
      if (!normalizedLeadSource) return

      const nextLeadSources = normalizeCompanyDictionary([
        ...(Array.isArray(companySettings?.leadSources)
          ? companySettings.leadSources
          : []),
        normalizedLeadSource,
      ])

      const response = await apiJson('/api/party/company-settings', {
        method: 'PATCH',
        headers: requestHeaders,
        body: JSON.stringify({ leadSources: nextLeadSources }),
      })
      onCompanySettingsChange?.(response.data?.settings ?? response.data ?? {})
    },
    [
      activeCompanyId,
      companySettings?.leadSources,
      onCompanySettingsChange,
      requestHeaders,
    ]
  )

  const updateSignificantDate = (index, patch) => {
    setClientDraft((prev) => ({
      ...prev,
      significantDates: (prev.significantDates || []).map((item, itemIndex) =>
        itemIndex === index ? { ...item, ...patch } : item
      ),
    }))
  }

  const addSignificantDate = () => {
    setClientDraft((prev) => ({
      ...prev,
      significantDates: [
        ...(prev.significantDates || []),
        createSignificantDate(),
      ],
    }))
  }

  const removeSignificantDate = (index) => {
    setClientDraft((prev) => ({
      ...prev,
      significantDates: (prev.significantDates || []).filter(
        (_, itemIndex) => itemIndex !== index
      ),
    }))
  }

  const getNormalizedDraft = () => {
    const normalized = {
      ...clientDraft,
      ...nameParts,
      isLegalEntity: Boolean(isLegalEntity),
      significantDates: normalizeSignificantDates(clientDraft.significantDates),
    }
    if (clientDraft._id && !clientDraft.firstName && !normalized.firstName) delete normalized.firstName

    if (!normalized.isLegalEntity) {
      return {
        ...normalized,
        legalName: '',
        legalAddress: '',
        inn: '',
        kpp: '',
        ogrn: '',
        bankName: '',
        bik: '',
        checkingAccount: '',
        correspondentAccount: '',
      }
    }

    return normalized
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (saving || nameError) return
    setSubmitError('')
    try {
      await onSubmit(getNormalizedDraft())
    } catch (error) {
      setSubmitError(error.message || 'Не удалось сохранить клиента.')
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
          disabled={saving}
          onClick={handleSubmit}
        >
          {saving ? 'Сохранение…' : saveLabel}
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
      title={title}
      tone="party"
      size="full"
      footer={footerContent}
    >
      <div className="flex flex-col gap-3">
        <form
          id="client-form"
          onSubmit={handleSubmit}
          className="flex flex-col gap-2.5"
        >
          {suggestions.length > 0 && (
            <div className="grid gap-2 rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
              <p className="font-semibold">Похожий клиент уже есть</p>
              <div className="grid gap-2">
                {suggestions.map((item) => {
                  const similarClient = item.client || item
                  const reasons = (item.reasons || [])
                    .map((reason) => similarReasonLabels[reason] || reason)
                    .join(', ')
                  return (
                    <div
                      key={similarClient._id}
                      className="rounded border border-amber-200 bg-white px-3 py-2"
                    >
                      <button
                        type="button"
                        disabled={saving}
                        className="block w-full cursor-pointer text-left font-semibold transition hover:text-amber-700"
                        onClick={() =>
                          onSimilarClientSelect &&
                          onSimilarClientSelect(similarClient)
                        }
                      >
                        {getPersonFullName(similarClient, 'Без имени')}
                      </button>
                      <span className="block text-xs text-amber-800">
                        Совпадение: {reasons || 'контакты'}
                      </span>
                      {clientDraft._id && onMergeSimilarClient ? (
                        <button
                          type="button"
                          className="mt-2 cursor-pointer rounded border border-amber-300 px-3 py-1.5 text-xs font-semibold text-amber-800 transition hover:bg-amber-100"
                          onClick={() => onMergeSimilarClient(similarClient)}
                        >
                          Объединить
                        </button>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            </div>
          )}
          <Input
            label="ФИО"
            help={PARTY_CLIENT_NAME_PLACEHOLDER}
            value={fullName}
            onChange={(value) => setNameEdit({ key: nameKey, value })}
            error={Boolean(nameError)}
            {...compactFieldProps}
          />
          {nameError && <p role="alert" className="text-sm text-red-800">{nameError}</p>}
          <PhoneInput
            value={clientDraft.phone}
            onChange={(value) =>
              setClientDraft((prev) => ({ ...prev, phone: value }))
            }
            {...compactPhoneProps}
          />
          <PhoneInput
            label="WhatsApp"
            value={clientDraft.whatsapp}
            onChange={(value) =>
              setClientDraft((prev) => ({ ...prev, whatsapp: value }))
            }
            {...compactPhoneProps}
          />
          <PhoneInput
            label="Viber"
            value={clientDraft.viber}
            onChange={(value) =>
              setClientDraft((prev) => ({ ...prev, viber: value }))
            }
            {...compactPhoneProps}
          />
          <Input
            label="Telegram"
            value={clientDraft.telegram}
            onChange={handleChange('telegram')}
            {...compactFieldProps}
          />
          <Input
            label="MAX — телефон или ссылка max.ru"
            value={clientDraft.max || ''}
            onChange={handleChange('max')}
            {...compactFieldProps}
          />
          <Input
            label="Instagram"
            value={clientDraft.instagram}
            onChange={handleChange('instagram')}
            {...compactFieldProps}
          />
          <Input
            label="VK"
            value={clientDraft.vk}
            onChange={handleChange('vk')}
            {...compactFieldProps}
          />
          <Select
            label="Предпочтительный канал связи"
            value={clientDraft.preferredContactChannel || ''}
            onChange={handleChange('preferredContactChannel')}
            options={preferredChannelOptions}
            {...compactFieldProps}
          />
          {clientDraft.preferredContactChannel === 'other' && (
            <Input
              label="Свой канал связи"
              value={clientDraft.preferredContactChannelOther || ''}
              onChange={handleChange('preferredContactChannelOther')}
              {...compactFieldProps}
            />
          )}
          <Input
            label="Email"
            value={clientDraft.email}
            onChange={handleChange('email')}
            {...compactFieldProps}
          />
          <PartyDictionaryPicker
            label="Откуда узнал о компании"
            value={clientDraft.leadSource || ''}
            onChange={(value) => handleChange('leadSource')(value || '')}
            items={companySettings?.leadSources || []}
            onCreateItem={handleLeadSourceCreate}
            allowCreate={Boolean(activeCompanyId)}
            placeholder="Выберите источник"
            createPrompt="Новый источник заявки"
            addTitle="Добавить источник заявки"
          />
          <div className="space-y-2">
            <PartyAddressBlock
              value={{ ...clientDraft.address, town: clientDraft.town }}
              onChange={(field, value) => {
                if (field === 'town') handleChange('town')(value)
                else setClientDraft((previous) => ({ ...previous, address: { ...previous.address, [field]: value } }))
              }}
              labels={{ room: 'Квартира или офис', comment: 'Комментарий к адресу' }}
              noMargin
            />
          </div>
          <CheckBox
            checked={Boolean(isLegalEntity)}
            onClick={() =>
              setClientDraft((prev) => ({
                ...prev,
                isLegalEntity: !isLegalEntity,
              }))
            }
            label="Юр. лицо"
            labelClassName="text-sm font-semibold text-slate-700"
            wrapperClassName="mt-1.5 pl-0"
            noMargin
            tone="party"
          />
          {isLegalEntity && (
            <div className="relative mt-2 rounded border border-slate-200 p-3 pt-4">
              <div className="absolute -top-2 left-3 bg-white px-1 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                Реквизиты
              </div>
              <div className="flex flex-col gap-2.5">
                <Input
                  label="Юр. название"
                  value={clientDraft.legalName || ''}
                  onChange={handleChange('legalName')}
                  {...compactFieldProps}
                />
                <PartyAddressBlock
                  value={{
                    street: clientDraft.legalAddress || '',
                  }}
                  onChange={(field, nextValue) => {
                    if (field === 'street')
                      handleChange('legalAddress')(nextValue)
                  }}
                  title=""
                  tone="party"
                  styleVariant="plain"
                  labels={{ street: 'Юр. адрес' }}
                  visibleFields={{
                    town: false,
                    street: true,
                    house: false,
                    room: false,
                    comment: false,
                  }}
                  noMargin
                />
                <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                  <Input
                    label="ИНН"
                    value={clientDraft.inn || ''}
                    onChange={handleChange('inn')}
                    {...compactFieldProps}
                  />
                  <Input
                    label="КПП"
                    value={clientDraft.kpp || ''}
                    onChange={handleChange('kpp')}
                    {...compactFieldProps}
                  />
                  <Input
                    label="ОГРН"
                    value={clientDraft.ogrn || ''}
                    onChange={handleChange('ogrn')}
                    {...compactFieldProps}
                  />
                </div>
                <Input
                  label="Банк"
                  value={clientDraft.bankName || ''}
                  onChange={handleChange('bankName')}
                  {...compactFieldProps}
                />
                <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                  <Input
                    label="БИК"
                    value={clientDraft.bik || ''}
                    onChange={handleChange('bik')}
                    {...compactFieldProps}
                  />
                  <Input
                    label="Р/с"
                    value={clientDraft.checkingAccount || ''}
                    onChange={handleChange('checkingAccount')}
                    {...compactFieldProps}
                  />
                  <Input
                    label="К/с"
                    value={clientDraft.correspondentAccount || ''}
                    onChange={handleChange('correspondentAccount')}
                    {...compactFieldProps}
                  />
                </div>
              </div>
            </div>
          )}
          <Textarea
            label="Комментарий"
            value={clientDraft.comment}
            onChange={handleChange('comment')}
            {...compactFieldProps}
            rows={3}
          />
          <div className="grid gap-3 rounded border border-slate-200 p-3">
            <div className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Значимые даты
            </div>
            {(clientDraft.significantDates || []).map((item, index) => (
              <div
                key={`significant-date-${index}`}
                className="grid gap-2 rounded border border-gray-200 bg-white p-3"
              >
                <div className="grid grid-cols-1 gap-2 md:grid-cols-[1fr_auto]">
                  <Input
                    label="Название"
                    value={item.title || ''}
                    onChange={(value) =>
                      updateSignificantDate(index, {
                        title: value.slice(0, 100),
                      })
                    }
                    fullWidth
                    tone="party"
                  />
                  <DateInput
                    label="Дата"
                    value={item.date || null}
                    onChange={(value) =>
                      updateSignificantDate(index, { date: value })
                    }
                    tone="party"
                    className="w-full md:w-48"
                  />
                </div>
                <Textarea
                  label="Комментарий"
                  value={item.comment || ''}
                  onChange={(value) =>
                    updateSignificantDate(index, {
                      comment: value.slice(0, 500),
                    })
                  }
                  fullWidth
                  tone="party"
                  rows={2}
                />
                <button
                  type="button"
                  className="w-fit cursor-pointer rounded border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50"
                  onClick={() => removeSignificantDate(index)}
                >
                  Удалить дату
                </button>
              </div>
            ))}
            <button
              type="button"
              className="w-fit cursor-pointer rounded border border-sky-300 bg-white px-3 py-2 text-sm font-semibold text-sky-700 transition hover:bg-sky-50"
              onClick={addSignificantDate}
            >
              Добавить дату
            </button>
          </div>
        </form>

        {clientDraft._id && activeCompanyId ? (
          <div className="grid gap-4 border-t border-gray-200 pt-4">
            <div className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Переписки
            </div>
            <PartyVkConversationsPanel
              clientId={clientDraft._id || ''}
              companyId={activeCompanyId}
              canReply={canManage}
            />
            <PartyAvitoConversationsPanel
              clientId={clientDraft._id || ''}
              companyId={activeCompanyId}
              canReply={canManage}
            />
            <PartyTelegramConversationsPanel
              clientId={clientDraft._id || ''}
              companyId={activeCompanyId}
              canReply={canManage}
            />
          </div>
        ) : null}
      </div>
    </Modal>
  )
}
