'use client'

import { useEffect, useMemo, useState } from 'react'
import Autocomplete from '@mui/material/Autocomplete'
import TextField from '@mui/material/TextField'
import { apiJson } from '@helpers/apiClient'

const serverOptions = (options) => options
const optionLabel = ({ label, detail }) => detail ? `${label} · ${detail}` : label

export default function PartyInboxReferenceField({
  companyId, type, value, onChange, required, disabled, disableClearable, fallback, inputRef,
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [chosen, setChosen] = useState(null)
  const [result, setResult] = useState(null)
  const [retry, setRetry] = useState(0)
  const query = open ? search.trim() : null
  const key = JSON.stringify([companyId, type, query, value, retry])
  const lookup = result?.key === key ? result.data : null
  const error = result?.key === key ? result.error : ''
  const loading = (open || Boolean(value)) && result?.key !== key

  useEffect(() => {
    if (query === null && !value) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      const params = new URLSearchParams({ type })
      if (query !== null) params.set('q', query)
      if (value) params.set('id', value)
      try {
        const { data } = await apiJson(`/api/party/inbox/references?${params}`, {
          headers: { 'x-partycrm-company-id': companyId }, cache: 'no-store', signal: controller.signal,
        })
        if (controller.signal.aborted) return
        setResult({ key, data })
        if (query === null && data.selected) setChosen(data.selected)
      } catch (cause) {
        if (!controller.signal.aborted) setResult({ key, error: cause.message || 'Не удалось выполнить поиск' })
      }
    }, query ? 250 : 0)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [companyId, key, query, type, value])

  const selected = useMemo(() => {
    if (!value) return null
    return chosen?.id === value ? chosen : { id: value, label: fallback }
  }, [chosen, fallback, value])
  const options = open ? lookup?.items || [] : []
  const label = type === 'client' ? 'Связанный клиент' : 'Связанный заказ'
  return (
    <div className="min-w-0 space-y-1">
      <Autocomplete
        size="small"
        open={open}
        onOpen={() => setOpen(true)}
        onClose={() => { setOpen(false); setSearch('') }}
        onInputChange={(_event, text, reason) => {
          if (reason === 'input' || reason === 'clear') setSearch(text.slice(0, 120))
        }}
        onChange={(_event, option) => { setChosen(option); onChange(option?.id || '') }}
        options={selected && !options.some((option) => option.id === selected.id) ? [selected, ...options] : options}
        filterOptions={serverOptions}
        filterSelectedOptions
        getOptionLabel={optionLabel}
        getOptionKey={(option) => option.id}
        isOptionEqualToValue={(option, current) => option.id === current.id}
        value={selected}
        disabled={disabled}
        disableClearable={disableClearable}
        loading={loading}
        loadingText="Ищем записи…"
        noOptionsText={error ? 'Поиск недоступен' : 'Ничего не найдено'}
        clearText="Убрать связь"
        openText="Открыть поиск"
        closeText="Закрыть поиск"
        renderInput={(params) => <TextField
          {...params}
          inputRef={inputRef}
          label={label}
          required={required}
          placeholder={type === 'client' ? 'Имя, телефон или email' : 'Название или дата (дд.мм.гггг)'}
          slotProps={{ htmlInput: { ...params.inputProps, maxLength: 120 } }}
          sx={{ '& .MuiInputBase-root': { minHeight: 44, fontSize: { xs: '1rem', sm: '0.875rem' } } }}
        />}
      />
      {open && lookup?.hasMore && <p role="status" className="text-xs text-slate-600">Уточните запрос, чтобы найти нужную запись.</p>}
      {error && <div role="alert" className="flex flex-wrap items-center gap-x-2 text-sm text-red-800">
        <p>{error}</p>
        <button type="button" className="min-h-11 cursor-pointer font-semibold underline" onClick={() => setRetry((count) => count + 1)}>Повторить поиск</button>
      </div>}
    </div>
  )
}
