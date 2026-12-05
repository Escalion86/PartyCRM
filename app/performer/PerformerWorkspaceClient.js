'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import ContactsIconsButtons from '@components/ContactsIconsButtons'
import Modal from '@components/Modal'
import { PartyPerformerContacts } from '@components/party/orders/PartyOrderContactRoles'
import { PartyEventBriefView } from '@components/party/orders/PartyEventBrief'
import { apiJson } from '@helpers/apiClient'
import getPersonFullName from '@helpers/getPersonFullName'
import { isPushSupported, syncPushSubscription } from '@helpers/pushClient'

const PartyTasks = dynamic(() => import('@components/party/tasks/PartyTasks'))

const PartyOrderReports = dynamic(
  () => import('@components/party/reports/PartyOrderReports')
)
const PartyOrderPreparationPanel = dynamic(
  () => import('@components/party/orders/PartyOrderPreparationPanel')
)
const PartyFinancialSettlementsPanel = dynamic(
  () => import('@components/party/finance/PartyFinancialSettlementsPanel')
)
const PartyFinancialTasksPanel = dynamic(
  () => import('@components/party/finance/PartyFinancialTasksPanel')
)

const formatDateTime = (value) => {
  if (!value) return 'Дата не указана'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Дата не указана'
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const formatMoney = (value) => `${Number(value || 0).toLocaleString('ru-RU')} ₽`

const confirmationLabels = {
  pending: 'Ожидает ответа',
  confirmed: 'Участие подтверждено',
  declined: 'Участие отклонено',
  done: 'Выполнено',
}

const statusFilters = [
  { value: 'all', label: 'Все' },
  { value: 'pending', label: 'Ожидают ответа' },
  { value: 'confirmed', label: 'Подтверждены' },
  { value: 'done', label: 'Выполнены' },
  { value: 'declined', label: 'Отклонены' },
]

const primaryButtonClass =
  'px-4 py-2 text-sm font-semibold text-white transition-colors rounded-md cursor-pointer bg-sky-600 hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-60'

const secondaryButtonClass =
  'px-4 py-2 text-sm font-semibold transition-colors bg-white border rounded-md cursor-pointer text-sky-700 border-sky-200 hover:bg-sky-50 disabled:cursor-not-allowed disabled:opacity-60'

const getAddressText = (order) => {
  if (order.placeType === 'client_address') {
    return order.customAddress || 'Выездной адрес не указан'
  }
  const address = order.location?.address
  const addressText = address
    ? [address.town, address.street, address.house, address.room]
        .filter(Boolean)
        .join(', ')
    : ''
  return (
    [order.location?.title, addressText].filter(Boolean).join(' · ') ||
    'Точка не указана'
  )
}

const formatCompanyTitle = (title) =>
  title ? `Компания "${title}"` : 'Компания'

const isOrderStarted = (order) => {
  const eventDate = order?.eventDate ? new Date(order.eventDate) : null
  return Boolean(
    eventDate &&
    !Number.isNaN(eventDate.getTime()) &&
    eventDate.getTime() <= Date.now()
  )
}

const getContactName = (person, fallback = 'не указан') =>
  getPersonFullName(person, { fallback: person?.name || fallback })

const contactMethodLabels = {
  phone: 'Телефон',
  telegram: 'Telegram',
  whatsapp: 'WhatsApp',
  sms: 'SMS',
  email: 'Email',
}

const DetailSection = ({ title, children }) => (
  <section className="rounded-lg border border-sky-100 bg-white p-3">
    <div className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">
      {title}
    </div>
    {children}
  </section>
)

const DetailLine = ({ label, children }) => (
  <div className="grid gap-1 text-sm sm:grid-cols-[9rem_1fr]">
    <div className="font-semibold text-slate-500">{label}</div>
    <div className="min-w-0 break-words text-slate-900">{children || '-'}</div>
  </div>
)

const PerformerOrderViewModal = ({ order, onClose }) => {
  if (!order) return null

  const confirmationStatus = order.assignment?.confirmationStatus || 'pending'

  return (
    <Modal
      open={true}
      onClose={onClose}
      title="Просмотр заказа"
      tone="party"
      size="full"
      footer={
        <button
          type="button"
          className={secondaryButtonClass}
          onClick={onClose}
        >
          Закрыть
        </button>
      }
    >
      <div className="grid gap-3">
        <DetailSection title="Заказ">
          <div className="grid gap-2">
            <div>
              <p className="text-sm font-semibold text-sky-700">
                {formatCompanyTitle(order.companyTitle)}
              </p>
              <h3 className="mt-1 text-xl font-semibold text-slate-950">
                {order.title || order.serviceTitle || 'Заказ'}
              </h3>
            </div>
            {order.permissions?.fields?.eventDate !== false && (
              <DetailLine label="Дата и время">
                {formatDateTime(order.eventDate)}
              </DetailLine>
            )}
            {order.permissions?.fields?.dateEnd !== false && (
              <DetailLine label="Окончание">
                {order.dateEnd ? formatDateTime(order.dateEnd) : 'Не указано'}
              </DetailLine>
            )}
            {(order.permissions?.fields?.locationId !== false ||
              order.permissions?.fields?.customAddress !== false) && (
              <DetailLine label="Место">{getAddressText(order)}</DetailLine>
            )}
            {(order.permissions?.fields?.servicesIds !== false ||
              order.permissions?.fields?.serviceTitle !== false) && (
              <DetailLine label="Услуги">
                {order.serviceTitles?.length > 0
                  ? order.serviceTitles.join(', ')
                  : order.serviceTitle || 'Не указаны'}
              </DetailLine>
            )}
            {order.performerComment ? (
              <DetailLine label="Комментарий">
                {order.performerComment}
              </DetailLine>
            ) : null}
          </div>
        </DetailSection>

        {order.permissions?.canViewContacts !== false &&
          order.performerContacts?.length > 0 && (
            <DetailSection title="Контакты заказа">
              <PartyPerformerContacts contacts={order.performerContacts} />
            </DetailSection>
          )}
        {order.permissions?.canViewBrief !== false && order.eventBrief && (
          <DetailSection title="Бриф">
            <PartyEventBriefView
              value={order.eventBrief}
              companyId={order.companyId}
              orderId={String(order._id)}
              orderStatus={order.status}
              servicesIds={order.servicesIds}
            />
          </DetailSection>
        )}
        {order.permissions?.canViewTasks && (
          <DetailSection title="Задачи">
            <PartyTasks
              companyId={order.companyId}
              orderId={String(order._id)}
              compact
            />
          </DetailSection>
        )}

        {order.communicationInstructions?.representAs ||
        order.communicationInstructions?.communicationNotes ||
        order.communicationInstructions?.allowedContactMethods?.length > 0 ? (
          <DetailSection title="Порядок общения">
            <div className="grid gap-2">
              {order.communicationInstructions.representAs ? (
                <DetailLine label="Представляться от имени">
                  {order.communicationInstructions.representAs}
                </DetailLine>
              ) : null}
              {order.communicationInstructions.allowedContactMethods?.length >
              0 ? (
                <DetailLine label="Согласованные способы связи">
                  {order.communicationInstructions.allowedContactMethods
                    .map((method) => contactMethodLabels[method])
                    .filter(Boolean)
                    .join(', ')}
                </DetailLine>
              ) : null}
              {order.communicationInstructions.communicationNotes ? (
                <DetailLine label="Инструкции">
                  <span className="whitespace-pre-wrap">
                    {order.communicationInstructions.communicationNotes}
                  </span>
                </DetailLine>
              ) : null}
            </div>
          </DetailSection>
        ) : null}

        {order.responsibleStaff ? (
          <DetailSection title="Ответственный">
            <div className="grid gap-2 text-sm">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold text-slate-900">
                  {getContactName(order.responsibleStaff, 'Администратор')}
                </span>
                <ContactsIconsButtons
                  user={order.responsibleStaff}
                  className="my-0 shrink-0"
                />
              </div>
              {order.responsibleStaff?.phone ? (
                <div className="text-slate-600">
                  Телефон: {order.responsibleStaff.phone}
                </div>
              ) : null}
              {order.responsibleStaff?.email ? (
                <div className="text-slate-600">
                  Email: {order.responsibleStaff.email}
                </div>
              ) : null}
            </div>
          </DetailSection>
        ) : null}

        <DetailSection title="Участие">
          <div className="grid gap-2">
            <DetailLine label="Статус">
              {confirmationLabels[confirmationStatus] || confirmationStatus}
            </DetailLine>
            {order.permissions?.canViewPayout !== false && (
              <DetailLine label="Выплата">
                {formatMoney(order.assignment?.payoutAmount)}
              </DetailLine>
            )}
          </div>
        </DetailSection>

        {order.permissions?.canViewPreparation !== false && (
          <DetailSection title="Подготовка">
            <PartyOrderPreparationPanel
              companyId={order.companyId}
              orderId={String(order._id)}
              staffId={String(order.staffId)}
            />
          </DetailSection>
        )}

        {order.permissions?.canViewFinancialSettlement !== false && (
          <DetailSection title="Расчёт по празднику">
            <PartyFinancialSettlementsPanel
              companyId={order.companyId}
              orderId={String(order._id)}
              staffId={String(order.staffId)}
              assignments={[{ ...order.assignment, staffId: order.staffId }]}
              staff={[
                {
                  _id: order.staffId,
                  firstName: order.staffName || 'Исполнитель',
                },
              ]}
            />
          </DetailSection>
        )}

        {order.permissions?.canViewFinancialTasks !== false && (
          <DetailSection title="Денежные поручения">
            <PartyFinancialTasksPanel
              companyId={order.companyId}
              orderId={String(order._id)}
              staffId={String(order.staffId)}
            />
          </DetailSection>
        )}
      </div>
    </Modal>
  )
}

export default function PerformerWorkspaceClient() {
  const [orders, setOrders] = useState([])
  const [companyOptions, setCompanyOptions] = useState([])
  const [requestedPage, setRequestedPage] = useState(1)
  const [nextPage, setNextPage] = useState(null)
  const [ordersLoading, setOrdersLoading] = useState(true)
  const [ordersError, setOrdersError] = useState('')
  const [ordersRefresh, setOrdersRefresh] = useState(0)
  const orderRequest = useRef(null)
  const [linkRequests, setLinkRequests] = useState([])
  const [savingOrders, setSavingOrders] = useState({})
  const pendingOrders = useRef(new Set())
  const [assignmentNotice, setAssignmentNotice] = useState('')
  const [savingLinkRequestId, setSavingLinkRequestId] = useState('')
  const [error, setError] = useState('')
  const [companyFilter, setCompanyFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const currentStatusFilter = useRef('all')
  const [pushAvailable, setPushAvailable] = useState(false)
  const [pushPermission, setPushPermission] = useState('default')
  const [pushBusy, setPushBusy] = useState(false)
  const [pushMessage, setPushMessage] = useState('')
  const [viewingOrderKey, setViewingOrderKey] = useState('')
  const [formReportOrder, setFormReportOrder] = useState(null)
  const [dirtyFormReports, setDirtyFormReports] = useState({})
  const handleReportDirty = useCallback(
    (id, dirty) =>
      setDirtyFormReports((previous) => ({ ...previous, [id]: dirty })),
    []
  )

  useEffect(() => {
    const request = new AbortController()
    orderRequest.current = request
    const params = new URLSearchParams({
      confirmationStatus: statusFilter,
      page: String(requestedPage),
      limit: '30',
    })
    if (companyFilter !== 'all') params.set('companyId', companyFilter)

    apiJson(`/api/party/performer/orders?${params}`, {
      cache: 'no-store',
      signal: request.signal,
    }).then((response) => {
      if (request.signal.aborted) return
      const received = response.data ?? []
      setOrders((previous) => {
        if (requestedPage === 1) return received
        return [...new Map([...previous, ...received].map((order) => [String(order._id), order])).values()]
      })
      setCompanyOptions(response.companies ?? [])
      setNextPage(response.nextPage ?? null)
    }).catch((failure) => {
      if (!request.signal.aborted) setOrdersError(failure.message || 'Не удалось загрузить назначения')
    }).finally(() => {
      if (orderRequest.current === request) orderRequest.current = null
      if (!request.signal.aborted) setOrdersLoading(false)
    })
    return () => request.abort()
  }, [companyFilter, statusFilter, requestedPage, ordersRefresh])

  useEffect(() => {
    const request = new AbortController()
    apiJson('/api/party/performer/link-requests', { cache: 'no-store', signal: request.signal })
      .then((response) => {
        if (!request.signal.aborted) setLinkRequests(response.data ?? [])
      })
      .catch((failure) => {
        if (!request.signal.aborted) setError(failure.message || 'Не удалось загрузить запросы на привязку')
      })
    return () => request.abort()
  }, [])

  const prepareOrdersLoad = () => {
    orderRequest.current?.abort()
    setOrdersLoading(true)
    setOrdersError('')
  }

  const refreshOrders = (restart = false) => {
    prepareOrdersLoad()
    if (restart) setRequestedPage(1)
    setOrdersRefresh((value) => value + 1)
  }

  const changeOrderFilters = ({ company = companyFilter, status = statusFilter }) => {
    if (company === companyFilter && status === statusFilter) return
    currentStatusFilter.current = status
    prepareOrdersLoad()
    setOrders([])
    setNextPage(null)
    setRequestedPage(1)
    setCompanyFilter(company)
    setStatusFilter(status)
  }

  useEffect(() => {
    const available = isPushSupported()
    setPushAvailable(available)
    setPushPermission(available ? Notification.permission : 'unsupported')
  }, [])

  const enablePush = async () => {
    setPushBusy(true)
    setPushMessage('')
    setError('')
    try {
      if (!isPushSupported()) {
        throw new Error('Push-уведомления не поддерживаются на этом устройстве')
      }
      const permission = await Notification.requestPermission()
      setPushPermission(permission)
      if (permission !== 'granted') {
        throw new Error('Разрешение на push-уведомления не выдано')
      }
      const result = await syncPushSubscription({
        ensureLocalSubscription: true,
        apiBasePath: '/api/party/push',
      })
      if (!result?.ok) {
        throw new Error('Не удалось создать push-подписку')
      }
      await apiJson('/api/party/performer/notifications', {
        method: 'PATCH',
        body: JSON.stringify({ notifications: { pushEnabled: true } }),
      })
      setPushMessage('Push-уведомления по назначениям подключены')
    } catch (pushError) {
      setError(pushError.message || 'Не удалось подключить push-уведомления')
    } finally {
      setPushBusy(false)
    }
  }

  const payoutTotal = useMemo(
    () =>
      orders.reduce(
        (sum, order) =>
          order.permissions?.canViewPayout === true
            ? sum + Number(order.assignment?.payoutAmount || 0)
            : sum,
        0
      ),
    [orders]
  )

  const viewingOrder = useMemo(
    () =>
      orders.find(
        (order) => `${order._id}:${order.staffId}` === viewingOrderKey
      ) || null,
    [orders, viewingOrderKey]
  )

  const updateConfirmationStatus = async ({
    orderId,
    staffId,
    confirmationStatus,
    expectedConfirmationStatus,
  }) => {
    const orderKey = `${orderId}:${staffId}`
    if (pendingOrders.current.has(orderKey)) return
    pendingOrders.current.add(orderKey)
    setSavingOrders((previous) => ({ ...previous, [orderKey]: confirmationStatus }))
    setError('')
    setAssignmentNotice('')
    try {
      const response = await apiJson(
        `/api/party/performer/orders/${orderId}/status`,
        {
          method: 'PATCH',
          body: JSON.stringify({ staffId, confirmationStatus, expectedConfirmationStatus }),
        }
      )
      setOrders((items) =>
        items.map((order) =>
          order._id === orderId && order.staffId === staffId
            ? {
                ...order,
                assignment: {
                  ...order.assignment,
                  confirmationStatus: response.data.confirmationStatus,
                },
              }
            : order
        )
      )
      setAssignmentNotice(confirmationLabels[response.data.confirmationStatus])
      if (currentStatusFilter.current !== 'all' || orderRequest.current) refreshOrders(true)
    } catch (saveError) {
      setError(saveError.message || 'Не удалось обновить статус участия')
      if (saveError.status === 409) refreshOrders(true)
    } finally {
      pendingOrders.current.delete(orderKey)
      setSavingOrders((previous) => {
        const next = { ...previous }
        delete next[orderKey]
        return next
      })
    }
  }

  const updateLinkRequest = async ({ staffId, action }) => {
    setSavingLinkRequestId(staffId)
    setError('')
    try {
      await apiJson(`/api/party/performer/link-requests/${staffId}`, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
      })
      setLinkRequests((items) =>
        items.filter((request) => String(request._id) !== String(staffId))
      )
      if (action === 'confirm') refreshOrders(true)
    } catch (saveError) {
      setError(saveError.message || 'Не удалось обновить запрос привязки')
    } finally {
      setSavingLinkRequestId('')
    }
  }

  return (
    <section className="mx-auto max-w-5xl px-5 py-10">
      <p className="text-sm font-semibold text-sky-700 uppercase">
        Кабинет исполнителя
      </p>
      <h1 className="font-futuraPT mt-3 text-3xl font-semibold sm:text-4xl">
        Кабинет исполнителя
      </h1>
      <p className="mt-4 max-w-2xl leading-7 text-slate-700">
        Назначенные заказы, контакты команды, задачи и отчёты — в пределах прав
        вашей должности.
      </p>
      {error && (
        <div role="alert" className="border-danger/30 bg-danger/10 text-danger mt-5 rounded-md border p-3 text-sm">
          {error}
        </div>
      )}

      {pushAvailable && pushPermission !== 'granted' && (
        <div className="mt-6 flex flex-col gap-3 rounded-lg border border-sky-100 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-slate-800">
              Уведомления о назначениях
            </p>
            <p className="mt-1 text-sm text-black/60">
              Включите push, чтобы получать новые назначения и изменения заказа.
            </p>
          </div>
          <button
            type="button"
            disabled={pushBusy}
            onClick={enablePush}
            className={primaryButtonClass}
          >
            {pushBusy ? 'Подключаем...' : 'Включить push'}
          </button>
        </div>
      )}

      {pushMessage && (
        <div className="mt-5 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
          {pushMessage}
        </div>
      )}

      {linkRequests.length > 0 && (
        <div className="mt-8 grid gap-3">
          <h2 className="text-xl font-semibold">Запросы на привязку</h2>
          {linkRequests.map((request) => {
            const isSaving = String(savingLinkRequestId) === String(request._id)
            return (
              <div
                key={request._id}
                className="rounded-lg border border-sky-100 bg-white p-5 shadow-sm shadow-sky-950/5"
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <p className="text-sm font-semibold text-sky-700">
                      {request.companyTitle || 'Компания'}
                    </p>
                    <p className="mt-1 text-lg font-semibold">
                      {request.displayName}
                    </p>
                    <p className="mt-1 text-sm text-black/60">
                      {request.phone || 'телефон не указан'}
                      {request.email ? ` · ${request.email}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() =>
                        updateLinkRequest({
                          staffId: request._id,
                          action: 'confirm',
                        })
                      }
                      className={primaryButtonClass}
                    >
                      Подтвердить
                    </button>
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() =>
                        updateLinkRequest({
                          staffId: request._id,
                          action: 'reject',
                        })
                      }
                      className={secondaryButtonClass}
                    >
                      Отклонить
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <div className="mt-8 overflow-hidden rounded-lg border border-sky-100 bg-white shadow-sm shadow-sky-950/5">
        <div className="grid gap-px bg-sky-100 sm:grid-cols-3">
          {[
            ['Компаний', `${companyOptions.length || 0}`],
            ['Назначений на экране', orders.length],
            ...(orders.some(
              (order) => order.permissions?.canViewPayout === true
            )
              ? [['Согласованные выплаты на экране', formatMoney(payoutTotal)]]
              : []),
          ].map(([title, value]) => (
            <div key={title} className="bg-white p-5">
              <p className="text-sm text-black/55">{title}</p>
              <p className="mt-1 text-2xl font-semibold">{value}</p>
            </div>
          ))}
        </div>
      </div>

      {(companyOptions.length > 1 || companyFilter !== 'all') && (
        <div className="mt-5">
          <label className="grid max-w-sm gap-1 text-sm">
            <span className="font-medium text-black/65">Компания</span>
            <select
              value={companyFilter}
              onChange={(event) => changeOrderFilters({ company: event.target.value })}
              className="h-10 cursor-pointer rounded-md border border-sky-100 bg-white px-3 outline-none focus:border-sky-500"
            >
              <option value="all">Все компании</option>
              {companyOptions.map((company) => (
                <option key={company.companyId} value={company.companyId}>
                  {company.title}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      <div role="group" aria-label="Статус участия" className="mt-5 flex flex-wrap gap-2">
        {statusFilters.map((filter) => (
          <button
            key={filter.value}
            type="button"
            aria-pressed={statusFilter === filter.value}
            onClick={() => changeOrderFilters({ status: filter.value })}
            className={`min-h-11 cursor-pointer rounded-md border px-3 py-2 text-sm font-semibold transition-colors ${
              statusFilter === filter.value
                ? 'border-sky-600 bg-sky-600 text-white'
                : 'border-sky-100 bg-white text-slate-700 hover:bg-sky-50'
            }`}
          >
            {filter.label}
          </button>
        ))}
      </div>
      <p role="status" className={assignmentNotice ? 'mt-3 text-sm text-emerald-800' : 'sr-only'}>
        {assignmentNotice}
      </p>

      <div className="mt-6 grid gap-3" aria-busy={ordersLoading}>
        {!ordersLoading && !ordersError && !nextPage && orders.length === 0 && (
          <div className="rounded-lg border border-sky-100 bg-white p-5 shadow-sm shadow-sky-950/5">
            <p className="text-sm text-black/60">
              {companyFilter === 'all' && statusFilter === 'all'
                ? 'Назначенных заказов пока нет.'
                : 'По выбранным фильтрам назначений нет.'}
            </p>
          </div>
        )}
        {orders.map((order) => {
          const confirmationStatus =
            order.assignment?.confirmationStatus || 'pending'
          const orderKey = `${order._id}:${order.staffId}`
          const savingStatus = savingOrders[orderKey]
          const canChangeAssignment = order.permissions?.canChangeAssignment !== false &&
            !['closed', 'canceled'].includes(order.status)
          const hasStarted = isOrderStarted(order)
          return (
            <div
              key={orderKey}
              className="rounded-lg border border-sky-100 bg-white p-5 shadow-sm shadow-sky-950/5"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="text-sm font-semibold text-sky-700">
                    {formatCompanyTitle(order.companyTitle)}
                  </p>
                  <p className="text-lg font-semibold">{order.title}</p>
                  {order.permissions?.fields?.eventDate !== false && (
                    <p className="mt-1 text-sm text-black/60">
                      {formatDateTime(order.eventDate)}
                    </p>
                  )}
                  {(order.permissions?.fields?.locationId !== false ||
                    order.permissions?.fields?.customAddress !== false) && (
                    <p className="mt-1 text-sm text-black/60">
                      {getAddressText(order)}
                    </p>
                  )}
                  {order.performerComment ? (
                    <p className="mt-2 max-w-2xl rounded bg-sky-50 p-2 text-sm whitespace-pre-wrap text-slate-700">
                      {order.performerComment}
                    </p>
                  ) : null}
                  {order.serviceTitles?.length > 0 ? (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-black/65">
                        Услуги:
                      </span>
                      {order.serviceTitles.map((title) => (
                        <span
                          key={title}
                          className="rounded bg-sky-50 px-2 py-1 text-xs font-semibold text-sky-800"
                        >
                          {title}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {order.permissions?.canViewContacts !== false &&
                    order.performerContacts?.length > 0 && (
                      <div className="mt-2">
                        <PartyPerformerContacts
                          contacts={order.performerContacts}
                        />
                      </div>
                    )}
                  {order.responsibleStaff ? (
                    <div className="mt-2 flex min-h-[25px] flex-wrap items-center gap-x-2 gap-y-1 text-sm text-black/60">
                      <span className="font-medium text-black/70">
                        Ответственный:
                      </span>
                      <span className="min-w-0 truncate">
                        {getContactName(
                          order.responsibleStaff,
                          'Администратор'
                        )}
                      </span>
                      <ContactsIconsButtons
                        user={order.responsibleStaff}
                        className="my-0 shrink-0"
                      />
                    </div>
                  ) : null}
                </div>
                <div className="sm:text-right">
                  {order.permissions?.canViewPayout === true && (
                    <>
                      <p className="text-sm text-black/55">Согласованная выплата</p>
                      <p className="text-2xl font-semibold">
                        {formatMoney(order.assignment?.payoutAmount)}
                      </p>
                    </>
                  )}
                  <p className="mt-1 text-xs text-black/50">
                    {confirmationLabels[confirmationStatus] ||
                      confirmationStatus}
                  </p>
                  <div className="mt-4 flex flex-col gap-2 sm:items-end">
                    <button
                      type="button"
                      onClick={() => setViewingOrderKey(orderKey)}
                      className={secondaryButtonClass}
                    >
                      Подробнее
                    </button>
                    {order.permissions?.canViewReports !== false && (
                      <button
                        type="button"
                        className={secondaryButtonClass}
                        onClick={() => {
                          setDirtyFormReports({})
                          setFormReportOrder(order)
                        }}
                      >
                        Отчёт
                      </button>
                    )}
                    {canChangeAssignment && confirmationStatus === 'pending' && (
                      <>
                        <button
                          type="button"
                          disabled={Boolean(savingStatus)}
                          onClick={() =>
                            updateConfirmationStatus({
                              orderId: order._id,
                              staffId: order.staffId,
                              confirmationStatus: 'confirmed',
                              expectedConfirmationStatus: 'pending',
                            })
                          }
                          className={primaryButtonClass}
                        >
                          {savingStatus === 'confirmed' ? 'Подтверждаем…' : 'Подтвердить участие'}
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(savingStatus)}
                          onClick={() =>
                            updateConfirmationStatus({
                              orderId: order._id,
                              staffId: order.staffId,
                              confirmationStatus: 'declined',
                              expectedConfirmationStatus: 'pending',
                            })
                          }
                          className={secondaryButtonClass}
                        >
                          {savingStatus === 'declined' ? 'Отправляем отказ…' : 'Отказаться от участия'}
                        </button>
                      </>
                    )}
                    {canChangeAssignment &&
                      confirmationStatus === 'confirmed' &&
                      hasStarted && (
                        <button
                          type="button"
                          disabled={Boolean(savingStatus)}
                          onClick={() =>
                            updateConfirmationStatus({
                              orderId: order._id,
                              staffId: order.staffId,
                              confirmationStatus: 'done',
                              expectedConfirmationStatus: 'confirmed',
                            })
                          }
                          className={secondaryButtonClass}
                        >
                          {savingStatus === 'done' ? 'Сохраняем…' : 'Отметить выполненным'}
                        </button>
                      )}
                  </div>
                </div>
              </div>
            </div>
          )
        })}
      </div>
      {ordersError && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-red-700">{ordersError}</p>
          <button type="button" className={secondaryButtonClass} onClick={() => refreshOrders()}>
            Повторить загрузку
          </button>
        </div>
      )}
      {ordersLoading && (
        <p role="status" className="mt-4 text-sm text-slate-600">Загружаем назначения…</p>
      )}
      {nextPage && !ordersError && (
        <button
          type="button"
          className={`${secondaryButtonClass} mt-4 min-h-11`}
          disabled={ordersLoading}
          onClick={() => {
            prepareOrdersLoad()
            setRequestedPage(nextPage)
          }}
        >
          Показать ещё назначения
        </button>
      )}
      {formReportOrder && (
        <Modal
          open={true}
          onClose={() => setFormReportOrder(null)}
          title="Отчёты до и после мероприятия"
          tone="party"
          size="full"
          hasUnsavedChanges={Object.values(dirtyFormReports).some(Boolean)}
        >
          <PartyOrderReports
            companyId={formReportOrder.companyId}
            orderId={String(formReportOrder._id)}
            staffId={String(formReportOrder.staffId)}
            onDirtyChange={handleReportDirty}
          />
        </Modal>
      )}
      <PerformerOrderViewModal
        order={viewingOrder}
        onClose={() => setViewingOrderKey('')}
      />
    </section>
  )
}
