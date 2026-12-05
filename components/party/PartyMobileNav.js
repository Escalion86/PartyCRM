'use client'

import Link from 'next/link'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faPlus, faBars } from '@fortawesome/free-solid-svg-icons'
import { isPartyMobileNavItemActive } from '@helpers/partyMobileNavigation'

const navItemClass = 'flex min-h-[3.75rem] min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg px-1 text-center text-[11px] leading-tight font-semibold text-sky-50 hover:bg-white/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sky-200'
const activeItemClass = 'bg-white/15 text-white'
const navIconClass = 'size-[1.625rem]! shrink-0'
const labelClass = 'max-w-full truncate'

export default function PartyMobileNav({
  pathname,
  items = [],
  menuOpen,
  onMenu,
  onCreate,
}) {
  const createIndex = items.findIndex((item) => item.create)
  const createItem = items[createIndex]
  const renderLink = (item) => {
    const active = isPartyMobileNavItemActive(pathname, item.href)
    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={() => onMenu(false)}
        aria-current={active ? 'page' : undefined}
        className={`${navItemClass}${active ? ` ${activeItemClass}` : ''}`}
      >
        <FontAwesomeIcon icon={item.icon} className={navIconClass} aria-hidden="true" />
        <span className={labelClass}>{item.label}</span>
      </Link>
    )
  }
  const menuButton = (
    <button
      type="button"
      aria-expanded={menuOpen}
      aria-controls={menuOpen ? 'party-primary-mobile-menu' : undefined}
      onClick={() => onMenu(!menuOpen)}
      className={`${navItemClass}${menuOpen ? ` ${activeItemClass}` : ''}`}
    >
      <FontAwesomeIcon icon={faBars} className={navIconClass} aria-hidden="true" />
      <span className={labelClass}>Ещё</span>
    </button>
  )

  return (
    <nav
      aria-label="Основная мобильная навигация"
      className="relative z-40 flex min-w-0 bg-(--party-mobile-nav-background) pb-[env(safe-area-inset-bottom,0px)] pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)] shadow-[0_-4px_16px_rgb(8_47_73_/_0.16)] md:hidden"
    >
      {createItem ? (
        <>
          <div className="flex min-w-0 flex-1">{items.slice(0, createIndex).map(renderLink)}</div>
          <div className="flex min-w-[3.25rem] basis-1/5 justify-center">
            <button
              type="button"
              aria-label={createItem.label}
              title={createItem.label}
              onClick={() => onCreate?.(createItem.href)}
              className="-mt-(--party-mobile-action-overlap) grid size-[3.125rem] shrink-0 cursor-pointer place-items-center self-start rounded-full bg-sky-50 text-(--party-mobile-nav-background) shadow-[0_4px_12px_rgb(8_47_73_/_0.32)] hover:bg-sky-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
            >
              <FontAwesomeIcon icon={faPlus} className="size-7!" aria-hidden="true" />
            </button>
          </div>
          <div className="flex min-w-0 flex-1">
            {items.slice(createIndex + 1).map(renderLink)}
            {menuButton}
          </div>
        </>
      ) : (
        <>
          {items.map(renderLink)}
          {menuButton}
        </>
      )}
    </nav>
  )
}
