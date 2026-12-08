'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import Modal from '@components/Modal'
import partyTheme from '@components/party/PartyCompanyTheme.module.css'
import usePartyUnsavedChanges from '@components/party/navigation/usePartyUnsavedChanges'
import { apiJson } from '@helpers/apiClient'
import PartyBriefFieldsEditor from './PartyBriefFieldsEditor'

const button =
  'min-h-11 cursor-pointer rounded-lg px-3 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 disabled:cursor-not-allowed disabled:opacity-60'
const secondary = `${button} border border-slate-300 text-slate-800 hover:bg-slate-100`
const input =
  'mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700'
const noFields = []

export default function PartyOrderTypeCreateModal({
  companyId,
  orderType = null,
  onClose,
  onCreated,
  onSaved = onCreated,
}) {
  const typeId = String(orderType?._id || '')
  const editing = Boolean(typeId)
  const [details, setDetails] = useState(null)
  const [title, setTitle] = useState('')
  const [invitationId, setInvitationId] = useState('')
  const [fields, setFields] = useState(noFields)
  const [removed, setRemoved] = useState([])
  const [removedFieldPolicy, setRemovedFieldPolicy] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState(0)
  const inputRef = useRef(null)
  const saving = useRef(false)
  const formId = useId()
  const initialFields = details?.brief?.fields || noFields
  const persistedIds = useMemo(
    () => new Set(initialFields.map((field) => field.id)),
    [initialFields]
  )
  const briefChanged = JSON.stringify(fields) !== JSON.stringify(initialFields)
  const invitationChanged =
    invitationId !== String(details?.orderType?.invitationTemplateId || '')
  const titleChanged = title !== (details?.orderType?.title || '')
  const dirty = Boolean(
    details && (titleChanged || invitationChanged || briefChanged)
  )
  const validBrief =
    !briefChanged ||
    (fields.every(
      (field) =>
        field.label.trim() &&
        (field.type !== 'select' ||
          field.options?.some((option) => option.trim()))
    ) &&
      removed.every(({ field }) => removedFieldPolicy[field.id] === 'archive'))

  usePartyUnsavedChanges(dirty, {
    label: editing ? 'тип заказа' : 'новый тип заказа',
    scope: companyId,
    pending: busy,
  })

  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams({ editor: 'true' })
    if (typeId) params.set('id', typeId)
    apiJson(`/api/party/order-types?${params}`, {
      headers: { 'x-partycrm-company-id': companyId },
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(({ data }) => {
        if (controller.signal.aborted) return
        setTitle(data.orderType?.title || '')
        setInvitationId(String(data.orderType?.invitationTemplateId || ''))
        setFields(data.brief?.fields || noFields)
        setDetails(data)
      })
      .catch((cause) => {
        if (!controller.signal.aborted)
          setError(cause.message || 'Не удалось загрузить редактор типа.')
      })
    return () => controller.abort()
  }, [companyId, typeId, retry])

  const save = async (archive = false) => {
    if (saving.current || !details) return
    if (!title.trim()) {
      setError('Введите название типа заказа.')
      inputRef.current?.focus()
      return
    }
    if (!validBrief || (archive && dirty)) return

    saving.current = true
    setBusy(true)
    setError('')
    try {
      const { data } = await apiJson('/api/party/order-types', {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'x-partycrm-company-id': companyId },
        body: JSON.stringify({
          ...(editing
            ? { id: typeId, expectedRevision: details.orderType.revision }
            : {}),
          ...(!editing || titleChanged ? { title: title.trim() } : {}),
          ...(invitationChanged
            ? { invitationTemplateId: invitationId || null }
            : {}),
          ...(archive ? { active: details.orderType.active === false } : {}),
          ...(briefChanged
            ? {
                brief: {
                  title:
                    details.brief?.title ||
                    `Бриф «${title.trim()}»`.slice(0, 180),
                  fields,
                  expectedRevision: details.brief?.revision || 0,
                  removedFieldPolicy,
                },
              }
            : {}),
        }),
      })
      await onSaved(data)
    } catch (cause) {
      setError(cause.message || 'Не удалось сохранить тип заказа.')
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      title={editing ? 'Тип заказа' : 'Новый тип заказа'}
      tone="party"
      size="lg"
      initialFocusRef={details ? inputRef : undefined}
      disableBackdropClick={busy}
      hasUnsavedChanges={dirty && !busy}
      onClose={() => {
        if (!saving.current) onClose()
      }}
      footer={({ requestClose }) => (
        <div className="flex flex-wrap justify-between gap-2">
          <div>
            {editing && details && (
              <button
                type="button"
                className={secondary}
                disabled={busy || dirty}
                onClick={() => save(true)}
              >
                {details.orderType.active === false
                  ? 'Восстановить'
                  : 'В архив'}
              </button>
            )}
          </div>
          <div className="ml-auto flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className={secondary}
              disabled={busy}
              onClick={requestClose}
            >
              Отмена
            </button>
            <button
              type="submit"
              form={formId}
              className={`${button} ${partyTheme.buttonPrimary}`}
              disabled={!details || busy || (editing && !dirty) || !validBrief}
            >
              {busy ? 'Сохраняем…' : editing ? 'Сохранить' : 'Добавить тип'}
            </button>
          </div>
        </div>
      )}
    >
      {error && (
        <p
          role="alert"
          className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-800"
        >
          {error}
        </p>
      )}
      {!details ? (
        error ? (
          <button
            type="button"
            className={secondary}
            onClick={() => {
              setError('')
              setRetry((value) => value + 1)
            }}
          >
            Повторить загрузку
          </button>
        ) : (
          <p role="status" className="py-2 text-sm text-slate-600">
            Загрузка редактора…
          </p>
        )
      ) : (
        <form
          id={formId}
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <label className="block text-sm font-medium">
            Название типа
            <input
              ref={inputRef}
              className={input}
              value={title}
              required
              maxLength={180}
              disabled={busy}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label className="block text-sm font-medium">
            Шаблон пригласительного по умолчанию
            <select
              className={`${input} cursor-pointer`}
              value={invitationId}
              disabled={busy}
              onChange={(event) => setInvitationId(event.target.value)}
            >
              <option value="">Без шаблона по умолчанию</option>
              {invitationId &&
                !details.invitationTemplates.some(
                  (template) => String(template._id) === invitationId
                ) && <option value={invitationId}>Сохранённый шаблон</option>}
              {details.invitationTemplates.map((template) => (
                <option key={template._id} value={String(template._id)}>
                  {template.title}
                </option>
              ))}
            </select>
          </label>
          {details.canManageBrief && (
            <details
              open={details.brief ? true : undefined}
              className="rounded-xl border border-slate-200 px-3"
            >
              <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">
                Вопросы брифа
              </summary>
              <div className="space-y-3 pb-3">
                {!details.brief && !fields.length && (
                  <p className="text-sm text-slate-600">
                    Добавьте вопросы для этого типа заказа.
                  </p>
                )}
                <PartyBriefFieldsEditor
                  fields={fields}
                  persistedIds={persistedIds}
                  services={details.services}
                  disabled={busy}
                  removed={removed}
                  removedFieldPolicy={removedFieldPolicy}
                  onFieldsChange={setFields}
                  setRemoved={setRemoved}
                  setRemovedFieldPolicy={setRemovedFieldPolicy}
                />
              </div>
            </details>
          )}
        </form>
      )}
    </Modal>
  )
}
