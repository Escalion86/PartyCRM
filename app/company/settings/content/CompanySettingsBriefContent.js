'use client'

import { useEffect, useState } from 'react'
import { apiJson } from '@helpers/apiClient'
import PartyBriefFieldsEditor from '@components/party/orders/PartyBriefFieldsEditor'
import { PartyEventBriefEditor } from '@components/party/orders/PartyEventBrief'
import usePartyUnsavedChanges from '@components/party/navigation/usePartyUnsavedChanges'

const control =
  'mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900'
const button =
  'min-h-11 cursor-pointer rounded-lg border border-sky-200 px-3 py-2 text-sm font-medium text-sky-800 disabled:cursor-not-allowed disabled:opacity-50'

export default function CompanySettingsBriefContent({ activeCompanyId, orderTypeId = '' }) {
  const [draft, setDraft] = useState(null)
  const [savedDraft, setSavedDraft] = useState('')
  const [removed, setRemoved] = useState([])
  const [removedFieldPolicy, setRemovedFieldPolicy] = useState({})
  const [preview, setPreview] = useState(null)
  const [previewAnswers, setPreviewAnswers] = useState({})
  const [persistedIds, setPersistedIds] = useState(new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [services, setServices] = useState([])
  const [previewServices, setPreviewServices] = useState([])
  const draftKey = draft
    ? JSON.stringify({ title: draft.title, fields: draft.fields })
    : ''
  usePartyUnsavedChanges(
    Boolean(draft && (draftKey !== savedDraft || removed.length)),
    { label: 'форма брифа', scope: activeCompanyId, pending: busy }
  )
  const headers = { 'x-partycrm-company-id': activeCompanyId }

  useEffect(() => {
    let alive = true
    apiJson(`/api/party/brief-template${orderTypeId ? `?orderTypeId=${orderTypeId}` : ''}`, {
      cache: 'no-store',
      headers: { 'x-partycrm-company-id': activeCompanyId },
    })
      .then((result) => {
        if (alive) {
          setDraft(result.data)
          setServices(result.data.serviceOptions || [])
          setSavedDraft(
            JSON.stringify({
              title: result.data.title,
              fields: result.data.fields,
            })
          )
          setPersistedIds(
            new Set((result.data.fields || []).map((field) => field.id))
          )
        }
      })
      .catch((failure) => {
        if (alive) setError(failure.message || 'Не удалось загрузить форму')
      })
    return () => {
      alive = false
    }
  }, [activeCompanyId, orderTypeId])

  const edit = (change) => {
    setDraft((previous) => ({ ...previous, ...change }))
    setPreview(null)
    setNotice('')
  }
  const submit = async (previewOnly) => {
    if (busy || !draft) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const payload = {
        ...(orderTypeId ? { orderTypeId } : {}),
        title: draft.title,
        fields: draft.fields,
        expectedRevision: draft.revision,
        removedFieldPolicy,
        preview: previewOnly,
      }
      const result = await apiJson('/api/party/brief-template', {
        method: 'PATCH',
        headers,
        body: JSON.stringify(payload),
      })
      if (previewOnly) setPreview(result.data)
      else {
        setDraft(result.data)
        setSavedDraft(
          JSON.stringify({
            title: result.data.title,
            fields: result.data.fields,
          })
        )
        setPreview(null)
        setRemoved([])
        setRemovedFieldPolicy({})
        setPersistedIds(
          new Set((result.data.fields || []).map((field) => field.id))
        )
        setNotice(
          'Новая форма опубликована. Она применяется к незакрытым заказам; закрытые сохраняют прежнюю форму.'
        )
      }
    } catch (failure) {
      setError(failure.message || 'Не удалось сохранить форму')
    } finally {
      setBusy(false)
    }
  }

  const decisionsMade = removed.every(
    ({ field }) => removedFieldPolicy[field.id] === 'archive'
  )
  return (
    <div className="space-y-4">
      <p className="text-sm leading-6 text-slate-600">
        {orderTypeId ? 'Форма брифа выбранного типа заказа.' : 'Общая форма для прежних заказов без типа.'} Вопрос можно показывать для любых услуг
        или только выбранных. При передаче с проверкой брифа учитываются обязательные
        вопросы, подходящие услугам заказа. Незавершённый бриф можно сохранить в
        заявке.
      </p>
      {error && (
        <p
          role="alert"
          className="rounded-lg bg-red-50 p-3 text-sm text-red-800"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800"
        >
          {notice}
        </p>
      )}
      {!draft ? (
        <p role="status" className="text-sm text-slate-500">
          Загрузка формы…
        </p>
      ) : (
        <>
          <label className="block text-sm font-medium">
            Название формы
            <input
              maxLength={180}
              className={control}
              value={draft.title}
              disabled={busy || draft.canManage === false}
              onChange={(event) => edit({ title: event.target.value })}
            />
          </label>
          <PartyBriefFieldsEditor
            fields={draft.fields}
            persistedIds={persistedIds}
            services={services}
            disabled={busy || draft.canManage === false}
            removed={removed}
            removedFieldPolicy={removedFieldPolicy}
            onFieldsChange={(fields) => edit({ fields })}
            onRemovalChange={() => setPreview(null)}
            setRemoved={setRemoved}
            setRemovedFieldPolicy={setRemovedFieldPolicy}
          />
          <button
            type="button"
            className={button}
            disabled={
              busy ||
              draft.canManage === false ||
              !draft.title.trim() ||
              !decisionsMade ||
              draft.fields.some((field) => !field.label.trim())
            }
            onClick={() => submit(true)}
          >
            {busy ? 'Проверка…' : 'Предпросмотр изменений'}
          </button>
          {preview && (
            <section className="space-y-4 rounded-xl border border-sky-200 bg-sky-50 p-3 sm:p-4">
              <h3 className="font-semibold">Как будет выглядеть бриф</h3>
              <p className="text-sm text-slate-600">
                Новая форма будет использоваться в {preview.affectedOpenOrders}{' '}
                незакрытых заказах. Сохранённых ответов в архиве:{' '}
                {preview.archivedAnswerCount}. Закрытые заказы сохранят свою
                форму.
              </p>
              {services.length ? (
                <details className="rounded-lg border border-sky-200 bg-white p-3">
                  <summary className="min-h-8 cursor-pointer text-sm font-semibold">
                    Услуги заказа для предпросмотра · {previewServices.length}
                  </summary>
                  <p className="mb-2 text-xs text-slate-500">
                    Без выбора услуг видны только общие вопросы.
                  </p>
                  <div className="grid max-h-56 gap-1 overflow-auto sm:grid-cols-2">
                    {services.map((service) => (
                      <label
                        key={String(service._id)}
                        className="flex min-h-11 cursor-pointer items-center gap-2 text-sm"
                      >
                        <input
                          type="checkbox"
                          checked={previewServices.includes(
                            String(service._id)
                          )}
                          onChange={(event) =>
                            setPreviewServices((previous) =>
                              event.target.checked
                                ? [...previous, String(service._id)]
                                : previous.filter(
                                    (id) => id !== String(service._id)
                                  )
                            )
                          }
                        />
                        {service.title}
                      </label>
                    ))}
                  </div>
                </details>
              ) : null}
              <PartyEventBriefEditor
                template={preview}
                value={previewAnswers}
                onChange={setPreviewAnswers}
                servicesIds={previewServices}
              />
              <button
                type="button"
                disabled={busy || draft.canManage === false}
                className="min-h-11 cursor-pointer rounded-lg bg-sky-600 px-4 py-2 font-semibold text-white disabled:opacity-50"
                onClick={() => submit(false)}
              >
                {busy ? 'Публикация…' : 'Опубликовать форму'}
              </button>
            </section>
          )}
        </>
      )}
    </div>
  )
}
