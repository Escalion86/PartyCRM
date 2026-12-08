'use client'

import { useEffect, useLayoutEffect, useRef, useCallback, useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faXmark } from '@fortawesome/free-solid-svg-icons/faXmark'
import cn from 'classnames'
import partyTheme from './party/PartyCompanyTheme.module.css'

const isAvailableFocusTarget = (element) =>
  element && typeof element.focus === 'function' &&
  !element.matches(':disabled') && !element.closest('[inert]') &&
  element.getClientRects().length > 0

const getTabStops = (container) => Array.from(container?.querySelectorAll(
  'button, [href], input, select, textarea, summary, [tabindex]'
) || []).filter((element) => element.tabIndex >= 0 && isAvailableFocusTarget(element))

const Modal = ({
  open = false,
  onClose,
  title,
  children,
  footer,
  tone = 'default',
  size = 'md',
  initialFocusRef,
  inactive = false,
  disableBackdropClick = false,
  hasUnsavedChanges = false,
  unsavedChangesMessage = 'Есть несохранённые изменения. Закрыть окно без сохранения?',
}) => {
  const overlayRef = useRef(null)
  const dialogRef = useRef(null)
  const dialogTitleId = useId()
  const previousFocusRef = useRef(null)
  const closeTriggerRef = useRef(null)
  const [closeConfirmation, setCloseConfirmation] = useState(null)
  const closeConfirmationTitleId = useId()
  const closeConfirmationDescriptionId = useId()
  const confirmationOpen = open && Boolean(closeConfirmation) && hasUnsavedChanges
  if (closeConfirmation && !confirmationOpen) setCloseConfirmation(null)

  const requestClose = useCallback((event) => {
    if (hasUnsavedChanges) {
      if (confirmationOpen) return
      const trigger = event?.type === 'click' && event.currentTarget?.tabIndex >= 0
        ? event.currentTarget
        : document.activeElement
      setCloseConfirmation({ trigger })
      return
    }
    onClose?.()
  }, [confirmationOpen, hasUnsavedChanges, onClose])

  useLayoutEffect(() => {
    if (!open) {
      closeTriggerRef.current = null
      return
    }
    if (confirmationOpen) {
      closeTriggerRef.current = closeConfirmation.trigger
      return
    }
    if (inactive || !closeTriggerRef.current) return
    const trigger = closeTriggerRef.current
    closeTriggerRef.current = null
    const dialog = dialogRef.current
    if (!dialog) return
    const target = dialog.contains(trigger) && isAvailableFocusTarget(trigger)
      ? trigger
      : getTabStops(dialog)[0] || dialog
    target.focus()
    if (!dialog.contains(document.activeElement)) dialog.focus()
  }, [closeConfirmation, confirmationOpen, inactive, open])

  const confirmClose = useCallback(() => {
    setCloseConfirmation(null)
    onClose?.()
  }, [onClose])

  // Focus trap & restore
  useEffect(() => {
    if (!open) return
    previousFocusRef.current = document.activeElement
    // Focus the overlay or first focusable element inside
    const timer = setTimeout(() => {
      const focusable = initialFocusRef?.current || overlayRef.current?.querySelector(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      )
      if (focusable) focusable.focus()
      else overlayRef.current?.focus()
    }, 0)
    return () => {
      clearTimeout(timer)
      if (previousFocusRef.current) previousFocusRef.current.focus?.()
    }
  }, [open, initialFocusRef])

  // ESC to close
  const handleKeyDown = useCallback(
    (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        if (confirmationOpen) {
          setCloseConfirmation(null)
          return
        }
        requestClose(e)
      }
      if (e.key === 'Tab') {
        e.stopPropagation()
        const container = confirmationOpen
          ? overlayRef.current?.querySelector('[role="alertdialog"]')
          : dialogRef.current
        const focusable = getTabStops(container)
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        const active = document.activeElement
        const atBoundary = active === container || !container?.contains(active)
        if (!first) {
          e.preventDefault()
          container?.focus()
        } else if (e.shiftKey && (active === first || atBoundary)) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && (active === last || atBoundary)) {
          e.preventDefault()
          first.focus()
        }
      }
    },
    [confirmationOpen, requestClose]
  )

  // Backdrop click
  const handleBackdropClick = useCallback(
    (e) => {
      if (disableBackdropClick) return
      if (e.target === overlayRef.current) {
        requestClose(e)
      }
    },
    [disableBackdropClick, requestClose]
  )

  if (typeof window === 'undefined') return null
  if (!open) return null

  const isParty = tone === 'party'

  const sizeClasses = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
    '2xl': 'max-w-2xl',
    full: 'max-w-full md:max-w-[95vw] lg:max-w-[75vw]',
  }

  const footerContent =
    typeof footer === 'function' ? footer({ requestClose }) : footer

  const dialog = (
    <div
      ref={overlayRef}
      className={cn(
        'fixed inset-0 z-50 flex items-stretch justify-center bg-black/50 focus:outline-none md:items-center',
        isParty && partyTheme.dialog
      )}
      onClick={handleBackdropClick}
      onKeyDown={handleKeyDown}
      inert={inactive || undefined}
      tabIndex={-1}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? dialogTitleId : undefined}
        inert={confirmationOpen || undefined}
        tabIndex={-1}
        className={cn(
          'relative z-10 flex w-full flex-col bg-white shadow-xl',
          // Mobile-first: fullscreen on <768px, centered with border-radius on >=768px
          'h-full max-h-full rounded-none',
          'md:m-4 md:h-auto md:max-h-[calc(100vh-32px)] md:rounded-2xl',
          sizeClasses[size] || sizeClasses.md,
          isParty ? 'border-sky-100 md:border' : 'border-gray-200 md:border'
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        {title && (
          <div
            className={cn(
              'relative flex min-h-16 shrink-0 items-center border-b py-3 pl-4 pr-16 text-lg font-semibold',
              isParty
                ? 'border-sky-100 text-sky-900'
                : 'border-gray-200 text-gray-900'
            )}
          >
            <div id={dialogTitleId} className="min-w-0 break-words">{title}</div>
            <button
              type="button"
              aria-label="Закрыть"
              onClick={requestClose}
              className={cn(
                'absolute right-2 grid h-11 w-11 cursor-pointer place-items-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500',
                isParty
                  ? 'text-sky-500 hover:bg-sky-50 hover:text-sky-700'
                  : 'text-gray-400 hover:bg-gray-100 hover:text-gray-600'
              )}
            >
              <FontAwesomeIcon icon={faXmark} className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">{children}</div>

        {/* Footer */}
        {footerContent && (
          <div
            className={cn(
              'flex shrink-0 items-center justify-end gap-2 border-t px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] [&_button]:min-h-11',
              isParty ? 'border-sky-100' : 'border-gray-200'
            )}
          >
            {footerContent}
          </div>
        )}
      </div>

      {confirmationOpen ? (
        <div className="absolute inset-0 z-20 grid place-items-center bg-black/35 p-4">
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby={closeConfirmationTitleId}
            aria-describedby={closeConfirmationDescriptionId}
            tabIndex={-1}
            className="w-full max-w-md rounded-2xl border border-amber-200 bg-white p-5 shadow-2xl"
          >
            <h2
              id={closeConfirmationTitleId}
              className="text-lg font-semibold text-slate-900"
            >
              Закрыть без сохранения?
            </h2>
            <p
              id={closeConfirmationDescriptionId}
              className="mt-2 text-sm leading-5 text-slate-600"
            >
              {unsavedChangesMessage}
            </p>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                autoFocus
                className="cursor-pointer rounded border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                onClick={() => setCloseConfirmation(null)}
              >
                Продолжить редактирование
              </button>
              <button
                type="button"
                className="cursor-pointer rounded bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700"
                onClick={confirmClose}
              >
                Закрыть без сохранения
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )

  return createPortal(dialog, document.body)
}

Modal.displayName = 'Modal'

export default Modal
