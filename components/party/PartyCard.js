import CardWrapper from '@components/CardWrapper'
import CardActions from '@components/CardActions'

export default function PartyCard({
  children,
  onClick,
  className = '',
  ...props
}) {
  return (
    <CardWrapper
      className={`cursor-pointer border-sky-200 transition-all hover:border-sky-400 hover:shadow-md ${className}`}
      onClick={(e) => {
        if (onClick && !e.target.closest('.action-icon-button')) {
          onClick()
        }
      }}
      {...props}
    >
      {children}
    </CardWrapper>
  )
}

export function PartyCardHeader({ children, className = '' }) {
  return (
    <div className={`flex items-start justify-between gap-3 p-4 ${className}`}>
      {children}
    </div>
  )
}

export function PartyCardTitle({ children, onOpen, className = '' }) {
  if (!onOpen) return <p className={className}>{children}</p>
  return (
    <button
      type="button"
      className={`max-w-full cursor-pointer rounded-sm text-left hover:underline focus-visible:outline-2 focus-visible:outline-sky-700 ${className}`}
      onClick={(event) => {
        event.stopPropagation()
        onOpen()
      }}
    >
      {children}
    </button>
  )
}

export function PartyCardActions({ children, className = '' }) {
  return (
    <CardActions className={`flex shrink-0 items-center gap-2 ${className}`}>
      {children}
    </CardActions>
  )
}

export function PartyCardBody({ children, className = '' }) {
  return <div className={`px-4 pb-4 ${className}`}>{children}</div>
}
