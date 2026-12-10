'use client'

import { useEffect, useState } from 'react'
import { faBoxArchive, faPen } from '@fortawesome/free-solid-svg-icons'
import Modal from '@components/Modal'
import IconActionButton from '@components/IconActionButton'
import { apiJson } from '@helpers/apiClient'
import PartyServicePackageModal from './PartyServicePackageModal'

const endpoint = '/api/party/service-packages'
const button = 'min-h-11 cursor-pointer rounded-lg px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-sky-700 disabled:cursor-not-allowed disabled:opacity-50'
const primary = `${button} bg-sky-600 text-white hover:bg-sky-700`
const secondary = `${button} border border-sky-200 bg-white text-sky-800 hover:bg-sky-50`
const errorStyle = 'rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 [overflow-wrap:anywhere]'

export default function PartyServicePackagesCatalog({ companyId, services }) {
  const [packages, setPackages] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [reload, setReload] = useState(0)
  const [editing, setEditing] = useState(null)
  const [archiving, setArchiving] = useState(null)
  const [archiveBusy, setArchiveBusy] = useState(false)
  const [archiveError, setArchiveError] = useState('')
  const [notice, setNotice] = useState('')
  const headers = { 'x-partycrm-company-id': companyId }
  const servicesById = new Map(services.map((service) => [String(service._id), service]))

  useEffect(() => {
    const request = new AbortController()
    apiJson(endpoint, {
      headers: { 'x-partycrm-company-id': companyId },
      signal: request.signal,
      cache: 'no-store',
    }).then(({ data }) => {
      if (!request.signal.aborted) setPackages(data)
    }).catch(() => {
      if (!request.signal.aborted) setLoadError('Не удалось загрузить пакеты услуг.')
    })
    return () => request.abort()
  }, [companyId, reload])

  const refresh = () => {
    setLoadError('')
    setReload((value) => value + 1)
  }

  const save = async (definition) => {
    const id = editing._id
    await apiJson(id ? `${endpoint}/${id}` : endpoint, {
      method: id ? 'PUT' : 'POST',
      headers,
      body: JSON.stringify(definition),
    })
    setEditing(null)
    setNotice(id ? 'Пакет обновлён.' : 'Пакет создан.')
    refresh()
  }

  const archive = async () => {
    setArchiveError('')
    setArchiveBusy(true)
    try {
      await apiJson(`${endpoint}/${archiving._id}`, {
        method: 'DELETE',
        headers,
        body: JSON.stringify({ version: archiving.version }),
      })
      setArchiving(null)
      setNotice('Пакет убран в архив.')
      refresh()
    } catch (error) {
      setArchiveError(error.message || 'Не удалось убрать пакет в архив.')
      if (error.status === 409) refresh()
    } finally {
      setArchiveBusy(false)
    }
  }

  return (
    <section aria-label="Пакеты услуг" className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-700">Соберите услуги, которые часто добавляете в заказ вместе.</p>
        <button type="button" className={primary} disabled={services.length === 0} onClick={() => setEditing({})}>Создать пакет</button>
      </div>
      {services.length === 0 && <p className="text-sm text-slate-700">Для создания пакета добавьте хотя бы одну услугу.</p>}
      <p role="status" className={notice ? 'text-sm text-emerald-800' : 'sr-only'}>{notice}</p>
      {loadError && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className={errorStyle}>{loadError}</p>
          <button type="button" className={secondary} onClick={refresh}>Повторить</button>
        </div>
      )}
      {!packages && !loadError && <p role="status" className="text-sm text-slate-700">Загружаем пакеты услуг…</p>}
      {packages?.length === 0 && <p className="text-sm text-slate-700">Пакетов пока нет.</p>}
      {packages?.map((item) => {
        const titles = item.entries.map(({ serviceId }) => servicesById.get(String(serviceId))?.title || 'Недоступная услуга')
        return (
          <article key={item._id} className="flex min-w-0 flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3">
            <button
              type="button"
              className="min-h-11 min-w-0 flex-[1_1_10rem] cursor-pointer rounded-md text-left focus-visible:outline-2 focus-visible:outline-sky-700"
              onClick={() => setEditing(item)}
            >
              <span className="block text-sm font-semibold text-slate-900 [overflow-wrap:anywhere]">{item.title}</span>
              <span className="mt-1 block text-xs text-slate-700 [overflow-wrap:anywhere]">{titles.join(', ')}</span>
            </button>
            <div className="ml-auto flex gap-1">
              <IconActionButton icon={faPen} title={`Редактировать пакет «${item.title}»`} size="md" onClick={() => setEditing(item)} />
              <IconActionButton icon={faBoxArchive} title={`Убрать пакет «${item.title}» в архив`} size="md" onClick={() => {
                setArchiveError('')
                setArchiving(item)
              }} />
            </div>
          </article>
        )
      })}
      {editing && (
        <PartyServicePackageModal
          companyId={companyId}
          template={editing}
          services={services}
          onClose={() => setEditing(null)}
          onSave={save}
          onConflict={refresh}
        />
      )}
      {archiving && (
        <Modal
          open
          title="Убрать пакет в архив?"
          tone="party"
          disableBackdropClick={archiveBusy}
          onClose={() => { if (!archiveBusy) setArchiving(null) }}
          footer={
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className={secondary} disabled={archiveBusy} onClick={() => setArchiving(null)}>Отмена</button>
              <button type="button" className={primary} disabled={archiveBusy} onClick={archive}>В архив</button>
            </div>
          }
        >
          <p className="text-sm [overflow-wrap:anywhere]">Пакет «{archiving.title}» исчезнет из списка для новых заказов.</p>
          {archiveError && <p role="alert" className={`mt-3 ${errorStyle}`}>{archiveError}</p>}
        </Modal>
      )}
    </section>
  )
}
