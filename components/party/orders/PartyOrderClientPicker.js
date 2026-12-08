'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faChevronDown } from '@fortawesome/free-solid-svg-icons/faChevronDown'
import { faPaste } from '@fortawesome/free-solid-svg-icons/faPaste'
import { faPencilAlt } from '@fortawesome/free-solid-svg-icons/faPencilAlt'
import Modal from '@components/Modal'
import { ClientFormModal } from '@components/party/modals/ClientModal'
import { apiJson } from '@helpers/apiClient'
import { formatPhoneNumber, normalizePhoneNumber } from '@helpers/phoneInput'
import { canPartyAccess, isPartyRestrictedManagementContext } from '@helpers/partyRolePermissions'
import { EMPTY_PARTY_CLIENT } from '@helpers/partyHelpers'
import partyTheme from '@components/party/PartyCompanyTheme.module.css'
import PartyRoleNewClient from './PartyRoleNewClient'

const focusStyle = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700'
const buttonStyle = `min-h-11 cursor-pointer rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 ${focusStyle}`
const nameOf = (client) => client?.name || 'Клиент без имени'
const phoneOf = (client) => formatPhoneNumber(client?.phone) || String(client?.phone || '')
const canManageClientDirectory = (context) => ['owner', 'admin'].includes(context.role) && !isPartyRestrictedManagementContext(context)
const canCreateClient = (context) =>
  canPartyAccess(context, { resource: 'orders', action: 'create' }) &&
  canPartyAccess(context, { resource: 'clients.create', action: 'edit' }) &&
  ['name', 'phone', 'email'].some((field) =>
    canPartyAccess(context, { resource: `orders.client.${field}`, action: 'edit' })
  )
const newClientForm = (mode, phone = null) => ({
  open: true,
  mode,
  draft: mode === 'full' ? { ...EMPTY_PARTY_CLIENT, phone: phone || '' } : { firstName: '', secondName: '', thirdName: '', phone, email: '' },
})

function FullClientEditor({ companyId, companySettings, initialState, onStateChange, onDirtyChange, onChoose, onClose }) {
  const { clientId } = initialState
  const [draft, setDraft] = useState(initialState.draft || null)
  const [settings, setSettings] = useState(companySettings)
  const [saving, setSaving] = useState(false)
  const [loadError, setLoadError] = useState('')
  const pending = useRef(false)
  const reportState = useCallback((state) => onStateChange({ ...state, mode: 'full', clientId }), [clientId, onStateChange])
  const title = clientId ? 'Редактировать клиента' : 'Новый клиент'
  const path = clientId ? `/api/party/clients/${encodeURIComponent(clientId)}` : '/api/party/clients'
  const shouldLoad = Boolean(clientId && !initialState.draft)
  useEffect(() => {
    if (!shouldLoad) return
    const controller = new AbortController()
    apiJson(path, { headers: { 'x-partycrm-company-id': companyId }, cache: 'no-store', signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setDraft({ ...EMPTY_PARTY_CLIENT, ...data })
      })
      .catch((error) => {
        if (!controller.signal.aborted) setLoadError(error.message)
      })
    return () => controller.abort()
  }, [companyId, path, shouldLoad])
  const choose = (client) => onChoose({
    _id: String(client._id),
    name: [client.firstName, client.secondName, client.thirdName].filter(Boolean).join(' '),
    nameParts: { firstName: client.firstName || '', secondName: client.secondName || '', thirdName: client.thirdName || '' },
    phone: client.phone,
    email: client.email,
  })
  const save = async (payload) => {
    if (pending.current) return
    pending.current = true
    setSaving(true)
    try {
      const { data } = await apiJson(path, {
        method: clientId ? 'PATCH' : 'POST',
        headers: { 'x-partycrm-company-id': companyId },
        body: JSON.stringify(payload),
      })
      choose(data)
    } finally {
      pending.current = false
      setSaving(false)
    }
  }
  if (!draft) return <Modal open tone="party" title={title} onClose={onClose}>
    {loadError ? <p role="alert" className="text-sm text-red-800">{loadError}</p> : <p role="status" className="text-sm text-slate-600">Загрузка клиента…</p>}
  </Modal>
  return <ClientFormModal open title={title} clientDraft={draft} setClientDraft={setDraft} initialFullName={initialState.fullName}
    companySettings={settings} onCompanySettingsChange={setSettings} activeCompanyId={companyId} canManage
    saveLabel={clientId ? 'Сохранить' : 'Создать и выбрать'} onDraftChange={reportState} onDraftDirtyChange={onDirtyChange}
    saving={saving} onClose={onClose} onSubmit={save} onSimilarClientSelect={choose} />
}

function ClientLookup({
  companyId, context, selectedId, onChoose, onClose,
  initialForm, onFormStateChange, onDirtyChange, entry, canCreate, canManageDirectory,
}) {
  const [search, setSearch] = useState('')
  const [lookup, setLookup] = useState(null)
  const [retry, setRetry] = useState(0)
  const canCreateFull = canCreate && canManageDirectory
  const createMode = canCreateFull ? 'full' : 'quick'
  const [creating, setCreating] = useState(() => {
    if (initialForm?.open && (initialForm.clientId ? canManageDirectory : canCreate && (initialForm.mode !== 'full' || canCreateFull))) return initialForm
    if (entry === 'edit' && canManageDirectory && selectedId) return { open: true, mode: 'full', clientId: selectedId }
    return entry === 'create' && canCreate ? newClientForm(createMode) : null
  })
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [clipboardMessage, setClipboardMessage] = useState('')
  const searchRef = useRef(null)
  const createButtonRef = useRef(null)
  const createRef = useRef(null)
  const initialFocusRef = useRef(null)
  const openedDirectly = useRef(entry !== 'lookup' || Boolean(initialForm?.clientId))
  const cancelledForm = useRef(null)
  const canReadName = canPartyAccess(context, { resource: 'orders.client.name' })
  const canReadPhone = canPartyAccess(context, { resource: 'orders.client.phone' })
  const canEditPhone = canPartyAccess(context, { resource: 'orders.client.phone', action: 'edit' })
  const canReadEmail = canPartyAccess(context, { resource: 'orders.client.email' })
  const canSearch = canReadName || canReadPhone || canReadEmail
  const query = canSearch ? search.trim() : ''
  const phoneFromQuery = canEditPhone ? normalizePhoneNumber(query) : null
  const searchHint = [canReadName && 'имя', canReadPhone && 'телефон', !canReadName && !canReadPhone && canReadEmail && 'email'].filter(Boolean).join(' или ')

  useEffect(() => {
    if (!query || creating || !canSearch) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: query })
        const result = await apiJson(`/api/party/order-options/clients?${params}`, {
          headers: { 'x-partycrm-company-id': companyId },
          cache: 'no-store',
          signal: controller.signal,
        })
        if (!controller.signal.aborted) setLookup({ query, retry, clients: result.data })
      } catch (error) {
        if (!controller.signal.aborted) setLookup({ query, retry, error: error.message })
      }
    }, 200)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [canSearch, companyId, creating, query, retry])

  useLayoutEffect(() => {
    const createInput = createRef.current?.querySelector('input:not(:disabled), button:not(:disabled)')
    initialFocusRef.current = createInput || searchRef.current
    if (!createInput) return
    const frame = requestAnimationFrame(() => createInput.focus())
    return () => cancelAnimationFrame(frame)
  }, [creating])

  const results = query && lookup?.query === query ? lookup.clients || [] : []
  const loading = Boolean(query && (lookup?.query !== query || lookup.retry !== retry))
  const handleDirtyChange = useCallback((value) => {
    setDirty(value)
    onDirtyChange(value)
  }, [onDirtyChange])
  const select = (client) => {
    onChoose(client)
    onClose()
  }
  const pasteSearch = async () => {
    try {
      const text = await navigator.clipboard.readText()
      setSearch(text.trim().slice(0, 120))
      setClipboardMessage('')
    } catch {
      setClipboardMessage('Вставьте номер вручную в поле поиска.')
    }
    searchRef.current?.focus()
  }
  const startCreating = (mode) => {
    if (cancelledForm.current?.query === query && (cancelledForm.current.form.mode || 'quick') === mode) {
      setCreating(cancelledForm.current.form)
      return
    }
    setCreating(newClientForm(mode, phoneFromQuery ? (mode === 'full' ? `+${phoneFromQuery}` : Number(phoneFromQuery)) : null))
  }
  const returnToLookup = (keepDraft, returnQuery = query) => {
    openedDirectly.current = false
    cancelledForm.current = keepDraft && initialForm?.open ? { query: returnQuery, form: initialForm } : null
    setCreating(null)
    onFormStateChange(null)
    requestAnimationFrame(() => {
      (searchRef.current || createButtonRef.current)?.focus()
    })
  }
  const cancelCreating = (keepDraft) => {
    if (openedDirectly.current) onClose(true)
    else returnToLookup(keepDraft)
  }
  const findExisting = (phone) => {
    returnToLookup(true, phone)
    setSearch(phone)
    setRetry((value) => value + 1)
  }

  const createForm = creating ? (
    <div ref={createRef}>
      <PartyRoleNewClient
        context={context}
        companyId={companyId}
        initialState={creating}
        onStateChange={onFormStateChange}
        onDirtyChange={handleDirtyChange}
        onBusyChange={setBusy}
        onCancel={() => cancelCreating(true)}
        onCreated={select}
        onFindExisting={canReadPhone ? findExisting : undefined}
      />
    </div>
  ) : null
  const createButton = canCreate ? (
    <div className="flex flex-wrap gap-2">
      <button type="button" ref={createButtonRef} className={`${partyTheme.buttonPrimary} min-h-11 rounded-lg px-3 py-2 text-sm font-semibold`} aria-haspopup="dialog" onClick={() => startCreating(createMode)}>
        Новый клиент
      </button>
      {canCreateFull && <button type="button" className={buttonStyle} aria-haspopup="dialog" onClick={() => startCreating('quick')}>
        Быстро создать
      </button>}
    </div>
  ) : null
  const lookupFields = (
        <div className="space-y-3">
          {canSearch && <div className="flex items-end gap-2">
            <label className="min-w-0 flex-1 text-sm font-medium">
              Поиск клиента
              <input
                ref={searchRef}
                type="search"
                inputMode={canReadPhone && !canReadName && !canReadEmail ? 'tel' : undefined}
                value={search}
                maxLength={120}
                placeholder={searchHint}
                className={`mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base placeholder:text-slate-600 aria-invalid:border-red-700 disabled:cursor-not-allowed disabled:opacity-60 ${focusStyle}`}
                onChange={(event) => {
                  setSearch(event.target.value)
                  setClipboardMessage('')
                }}
              />
            </label>
            {canReadPhone && <button type="button" className={buttonStyle} aria-label="Вставить номер из буфера" onClick={pasteSearch}>
              <FontAwesomeIcon icon={faPaste} aria-hidden="true" />
            </button>}
          </div>}
          {clipboardMessage && <p className="text-sm text-slate-600" role="status">{clipboardMessage}</p>}
          {createButton}
          {loading ? <p className="text-sm text-slate-600" role="status">Ищем клиентов…</p> : query && lookup?.error ? (
            <div className="space-y-2 text-sm">
              <p role="alert" className="text-red-800">{lookup.error}</p>
              <button type="button" className={buttonStyle} onClick={() => setRetry((value) => value + 1)}>Повторить поиск</button>
            </div>
          ) : results.length ? (
            <ul className="max-h-[min(22rem,45dvh)] divide-y divide-slate-200 overflow-y-auto overscroll-contain rounded-lg border border-slate-200" aria-label="Клиенты">
              {results.map((client) => {
                const phone = phoneOf(client)
                return (
                  <li key={client._id}>
                    <button type="button" className={`flex min-h-11 w-full cursor-pointer flex-wrap items-baseline justify-between gap-x-3 px-3 py-2 text-left hover:bg-sky-50 ${focusStyle}`} onClick={() => select(client)}>
                      <span className="min-w-0 break-words text-sm font-semibold">{nameOf(client)}</span>
                    {(phone || client.email) && <span className="min-w-0 break-all text-sm text-slate-600 tabular-nums">{phone || client.email}</span>}
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : query ? (
            <p className="text-sm text-slate-600" role="status">
              {canCreate && canReadPhone && phoneFromQuery
                  ? 'Клиент с таким номером не найден. При создании номер подставится автоматически.'
                  : 'Клиенты не найдены. Измените запрос.'}
            </p>
          ) : null}
          {selectedId && <button type="button" className={buttonStyle} onClick={() => select(null)}>Убрать клиента</button>}
        </div>
  )
  if (creating?.mode === 'full') return (
    <FullClientEditor companyId={companyId} companySettings={context.company?.settings} initialState={creating}
      onStateChange={onFormStateChange} onDirtyChange={handleDirtyChange} onChoose={select} onClose={() => cancelCreating(false)} />
  )
  return (
    <Modal
      open
      title={creating ? 'Новый клиент' : 'Выбор клиента'}
      tone="party"
      size="lg"
      initialFocusRef={initialFocusRef}
      disableBackdropClick={busy}
      hasUnsavedChanges={Boolean(creating && dirty && !busy)}
      onClose={() => {
        if (busy) return
        if (creating) cancelCreating(false)
        else onClose()
      }}
    >
      {createForm || lookupFields}
    </Modal>
  )
}

export default function PartyOrderClientPicker({
  companyId, context, clients, selectedId, savedName, canEdit, disabled, open,
  onOpen, onClose, onChoose, initialForm, onFormStateChange, onDirtyChange, fieldError,
  showCreateAction = false,
}) {
  const triggerRef = useRef(null)
  const createButtonRef = useRef(null)
  const editButtonRef = useRef(null)
  const [entry, setEntry] = useState('lookup')
  const canCreate = canCreateClient(context)
  const canManageDirectory = canManageClientDirectory(context)
  const selected = clients.find((client) => String(client._id) === selectedId)
  const selectedName = selected ? nameOf(selected) : selectedId ? savedName || 'Сохранённый клиент' : ''
  const contact = phoneOf(selected) || selected?.email || ''
  const valueLabel = [selectedName || 'выбрать клиента', contact].filter(Boolean).join(' · ')
  return (
    <div className="min-w-0 sm:max-w-sm">
      <p className="mb-1 text-sm font-medium">Основной клиент</p>
      {canEdit ? (
        <div className="flex flex-wrap items-start gap-2">
          <button
            type="button"
            ref={triggerRef}
            aria-label={`Основной клиент: ${valueLabel}`}
            aria-haspopup="dialog"
            aria-expanded={open}
            {...fieldError}
            disabled={disabled}
            className={`flex min-h-11 min-w-0 flex-1 basis-44 cursor-pointer items-center justify-between gap-3 rounded-lg border border-slate-300 bg-white px-3 py-2 text-left text-sm hover:bg-sky-50 aria-invalid:border-red-700 disabled:cursor-not-allowed disabled:opacity-60 ${focusStyle}`}
            onClick={() => {
              setEntry('lookup')
              onOpen()
            }}
          >
            <span className="min-w-0 break-words">
              <span className={selectedName ? 'font-semibold' : 'text-slate-600'}>{selectedName || 'Выбрать клиента'}</span>
              {contact && <span className="block break-all text-slate-600 tabular-nums">{contact}</span>}
            </span>
            <FontAwesomeIcon icon={faChevronDown} className="shrink-0 text-slate-600" aria-hidden="true" />
          </button>
          {selectedId && canManageDirectory && (
            <button type="button" ref={editButtonRef} className={buttonStyle} aria-label="Редактировать клиента" title="Редактировать клиента"
              aria-haspopup="dialog" disabled={disabled} onClick={() => {
                setEntry('edit')
                onOpen()
              }}>
              <FontAwesomeIcon icon={faPencilAlt} aria-hidden="true" />
            </button>
          )}
          {showCreateAction && canCreate && (
            <button
              type="button"
              ref={createButtonRef}
              className={`${buttonStyle} shrink-0 disabled:cursor-not-allowed disabled:opacity-60`}
              aria-haspopup="dialog"
              disabled={disabled}
              onClick={() => {
                setEntry('create')
                onOpen()
              }}
            >
              Новый клиент
            </button>
          )}
        </div>
      ) : <p className="break-words text-sm">{selectedName || 'Клиент не выбран'}{contact ? ` · ${contact}` : ''}</p>}
      {open && canEdit && <ClientLookup
        companyId={companyId} context={context} selectedId={selectedId}
        canCreate={canCreate} canManageDirectory={canManageDirectory} entry={entry}
        onChoose={onChoose} onClose={(restoreEntryFocus = false) => {
          onClose()
          setEntry('lookup')
          const target = restoreEntryFocus && entry === 'create' ? createButtonRef
            : restoreEntryFocus && entry === 'edit' ? editButtonRef : triggerRef
          requestAnimationFrame(() => target.current?.focus())
        }} initialForm={initialForm}
        onFormStateChange={onFormStateChange} onDirtyChange={onDirtyChange}
      />}
    </div>
  )
}
