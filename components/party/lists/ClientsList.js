'use client'

import { faPencilAlt, faTrash } from '@fortawesome/free-solid-svg-icons'
import CardButton from '@components/CardButton'
import PartyCard, {
  PartyCardActions,
  PartyCardHeader,
  PartyCardTitle,
} from '@components/party/PartyCard'
import getPersonFullName from '@helpers/getPersonFullName'

const ClientCard = ({ client, canManage, onDelete, onEdit, onView }) => {
  const displayName = getPersonFullName(client, { fallback: 'Без имени' })

  return (
    <PartyCard onClick={() => onView?.(client)}>
      <PartyCardHeader>
        <div className="min-w-0 flex-1">
          <PartyCardTitle onOpen={onView && (() => onView(client))} className="truncate font-semibold">{displayName}</PartyCardTitle>
          <p className="mt-1 text-sm text-black/60">
            {[client.phone ? `+${client.phone}` : '', client.email]
              .filter(Boolean)
              .join(' · ') || 'контакты не указаны'}
          </p>
          {client.leadSource && (
            <p className="mt-1 text-sm text-black/60">
              Откуда узнал о компании: {client.leadSource}
            </p>
          )}
          {client.comment && (
            <p className="mt-2 line-clamp-2 text-sm leading-6 text-slate-500">
              {client.comment}
            </p>
          )}
        </div>
        {canManage && (
          <PartyCardActions>
            <CardButton
              icon={faPencilAlt}
              onClick={() => onEdit && onEdit(client)}
              color="orange"
              tooltipText="Редактировать"
            />
            <CardButton
              icon={faTrash}
              onClick={() => onDelete && onDelete(client._id)}
              color="red"
              tooltipText="Удалить"
            />
          </PartyCardActions>
        )}
      </PartyCardHeader>
    </PartyCard>
  )
}

export default function ClientsList({
  clients,
  canManage,
  onDelete,
  onEdit,
  onView,
  onCreateClick,
  search,
  onSearch,
}) {
  const query = search.trim().toLocaleLowerCase('ru')
  const digits = /^[+\d\s()\-]+$/.test(query) ? query.replace(/\D/g, '').replace(/^8(?=\d{10}$)/, '7') : ''
  const visible = clients.filter((client) => {
    const name = getPersonFullName(client).toLocaleLowerCase('ru')
    return query.split(/\s+/).every((part) => name.includes(part)) ||
      String(client.email || '').toLowerCase().includes(query) ||
      (digits && String(client.phone || '').replace(/\D/g, '').replace(/^8(?=\d{10}$)/, '7').includes(digits))
  })
  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">Клиенты</h2>
        <div className="flex items-center gap-3">
          <span role="status" className="text-sm text-black/60">{query ? `${visible.length} из ${clients.length}` : clients.length}</span>
          {canManage && (
            <button
              type="button"
              onClick={onCreateClick}
              className="min-h-11 cursor-pointer rounded-md bg-sky-700 px-3 text-sm font-semibold text-white hover:bg-sky-800"
              aria-label="Добавить клиента"
              title="Добавить клиента"
            >
              Добавить клиента
            </button>
          )}
        </div>
      </div>

      <label className="mt-4 block text-sm font-medium">
        Поиск клиентов
        <input type="search" value={search} onChange={(event) => onSearch(event.target.value)} placeholder="Имя, телефон или почта" className="mt-1 block min-h-11 w-full rounded-md border border-slate-400 px-3" />
      </label>
      <div className="mt-5 grid gap-3">
        {clients.length === 0 && (
          <p className="text-sm text-black/55">Клиенты еще не добавлены.</p>
        )}
        {clients.length > 0 && !visible.length && (
          <div className="text-sm">Клиенты не найдены. <button type="button" className="cursor-pointer text-sky-800 underline" onClick={() => onSearch('')}>Сбросить поиск</button></div>
        )}
        {visible.map((client) => (
          <ClientCard
            key={client._id}
            client={client}
            canManage={canManage}
            onDelete={onDelete}
            onEdit={onEdit}
            onView={onView}
          />
        ))}
      </div>
    </div>
  )
}
