'use client'

import { useEffect, useState } from 'react'
import { apiJson } from '@helpers/apiClient'
import partyTheme from '@components/party/PartyCompanyTheme.module.css'
import PartyOrderTypeCreateModal from '@components/party/orders/PartyOrderTypeCreateModal'

const button =
  'min-h-11 cursor-pointer rounded-lg px-3 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 disabled:cursor-not-allowed disabled:opacity-60'

export default function CompanySettingsOrderTypesContent({ activeCompanyId }) {
  const [types, setTypes] = useState(null)
  const [editor, setEditor] = useState(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [showArchived, setShowArchived] = useState(false)
  const visibleTypes = types?.filter(
    (item) => showArchived || item.active !== false
  )
  const hasArchived = types?.some((item) => item.active === false)

  useEffect(() => {
    const controller = new AbortController()
    apiJson('/api/party/order-types?all=true', {
      headers: { 'x-partycrm-company-id': activeCompanyId },
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(({ data }) => {
        if (!controller.signal.aborted) setTypes(data)
      })
      .catch((cause) => {
        if (!controller.signal.aborted)
          setError(cause.message || 'Не удалось загрузить типы заказов.')
      })
    return () => controller.abort()
  }, [activeCompanyId, retry])

  const onSaved = (saved) => {
    setTypes((previous) =>
      [
        ...(previous || []).filter((item) => item._id !== saved._id),
        saved,
      ].sort((a, b) => a.title.localeCompare(b.title, 'ru'))
    )
    setEditor(null)
  }

  return (
    <section
      id="order-types"
      aria-labelledby="order-types-heading"
      className="scroll-mt-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="order-types-heading" className="text-base font-semibold">
            Типы заказов
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Брифы и шаблоны пригласительных по типам.
          </p>
        </div>
        <button
          type="button"
          className={`${button} ${partyTheme.buttonPrimary}`}
          disabled={!types}
          onClick={() => setEditor({ orderType: null })}
        >
          Добавить тип
        </button>
      </div>
      {error ? (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-red-800">
            {error}
          </p>
          <button
            type="button"
            className={`${button} border border-slate-300 hover:bg-slate-100`}
            onClick={() => {
              setError('')
              setRetry((value) => value + 1)
            }}
          >
            Повторить загрузку
          </button>
        </div>
      ) : !types ? (
        <p role="status" className="mt-4 text-sm text-slate-600">
          Загрузка типов заказов…
        </p>
      ) : (
        <>
          {hasArchived && (
            <label className="mt-2 inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(event) => setShowArchived(event.target.checked)}
              />
              Показать архивные
            </label>
          )}
          {visibleTypes.length ? (
            <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {visibleTypes.map((item) => (
                <li key={item._id} className="min-w-0">
                  <button
                    type="button"
                    className={`${button} flex h-full w-full items-center justify-between gap-2 border border-slate-200 bg-white text-left hover:bg-slate-100`}
                    onClick={() => setEditor({ orderType: item })}
                  >
                    <span className="min-w-0 break-words">{item.title}</span>
                    {item.active === false && (
                      <span className="shrink-0 text-xs text-slate-600">
                        В архиве
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-sm text-slate-600">
              {hasArchived
                ? 'Все типы заказов в архиве.'
                : 'Добавьте первый тип заказа.'}
            </p>
          )}
        </>
      )}
      {editor && (
        <PartyOrderTypeCreateModal
          companyId={activeCompanyId}
          orderType={editor.orderType}
          onClose={() => setEditor(null)}
          onSaved={onSaved}
        />
      )}
    </section>
  )
}
