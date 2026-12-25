import { useEffect, useRef, useState, type ReactNode, type InputHTMLAttributes } from 'react'
import {
  Check,
  ChevronDown,
  CircleHelp,
  X,
  Palette,
  ArrowLeft,
  ArrowUpRight,
  Calculator,
  Columns2,
} from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'

export const message = (e: unknown) => (e instanceof Error ? e.message : '操作未完成，请重试。')
export function readLocal<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback
  } catch {
    return fallback
  }
}
export function notify(text: string) {
  window.dispatchEvent(new CustomEvent('toast', { detail: text }))
}
export async function api<T>(url: string, method = 'GET', payload?: unknown, csrf?: string): Promise<T> {
  const response = await fetch('/api/' + url, {
    method,
    headers: {
      ...(payload !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
    },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) {
    if (response.status === 401 && url !== 'admin/login') window.dispatchEvent(new Event('session-expired'))
    throw new Error(data?.error ?? '无法连接到站点服务，请稍后重试。')
  }
  return data
}
export function Toast() {
  const [text, set] = useState('')
  useEffect(() => {
    let timer: number
    function show(e: Event) {
      set((e as CustomEvent<string>).detail)
      clearTimeout(timer)
      timer = window.setTimeout(() => set(''), 2800)
    }
    window.addEventListener('toast', show)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('toast', show)
    }
  }, [])
  return (
    <div role="status" className={'toast ' + (text ? 'visible' : '')}>
      {text}
    </div>
  )
}
export function Modal({
  title,
  children,
  close,
  wide = false,
}: {
  title: string
  children: ReactNode
  close: () => void
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="modal-body">
        <header className="section-head">
          <h2>{title}</h2>
          <button type="button" className="icon" aria-label="关闭" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}
export function Field({
  label,
  suffix,
  children,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; suffix?: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children ?? (
        <span className="input-shell">
          <input {...props} />
          {suffix && <small>{suffix}</small>}
        </span>
      )}
    </label>
  )
}
export function NumberText({ value }: { value: string }) {
  const reduce = useReducedMotion()
  return (
    <span className="rolling" aria-label={value}>
      <motion.span
        key={value}
        aria-hidden="true"
        initial={reduce ? false : { y: 7, opacity: 0.55 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 310, damping: 25 }}
      >
        {value}
      </motion.span>
    </span>
  )
}
const themes = [
  ['glass', '琉璃光影'],
  ['day', '极简白昼'],
  ['paper', '温润纸笺'],
  ['night', '深夜琉璃'],
]
export function Header({
  title,
  admin,
  help,
  view,
  switchView,
}: {
  title: string
  admin: boolean
  help: () => void
  view: string
  switchView: (v: string) => void
}) {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme || 'glass')
  const [open, setOpen] = useState(false)
  const chooser = useRef<HTMLDivElement>(null)
  useEffect(() => {
    function outside(e: PointerEvent) {
      if (!chooser.current?.contains(e.target as Node)) setOpen(false)
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', key)
    }
  }, [])
  function select(t: string) {
    document.documentElement.dataset.theme = t
    setTheme(t)
    setOpen(false)
    try {
      localStorage.setItem('relay-theme', t)
    } catch {
      notify('当前浏览器无法保存主题')
    }
  }
  return (
    <header className="topbar">
      <div className="wrap top-inner">
        <a className="brand" href="/">
          <img width="37" height="37" src="/mark.svg" alt="" />
          <span>{title}</span>
        </a>
        {!admin && (
          <nav aria-label="主要导航">
            {[
              ['calc', '价格计算', Calculator],
              ['compare', '多站对比', Columns2],
            ].map(([key, title, Icon]) => (
              <button
                type="button"
                key={String(key)}
                onClick={() => switchView(String(key))}
                className={view === key ? 'current' : ''}
                aria-current={view === key ? 'page' : undefined}
              >
                <Icon size={17} />
                {String(title)}
              </button>
            ))}
          </nav>
        )}
        <div className="tools">
          {admin ? (
            <a className="soft" href="/">
              <ArrowLeft />
              <span>返回计算器</span>
            </a>
          ) : (
            <button className="help" title="计算说明" aria-label="计算说明" onClick={help}>
              <CircleHelp />
              <span>计算说明</span>
            </button>
          )}
          <div className="theme-control" ref={chooser}>
            <button
              className="theme-button"
              aria-label="切换主题"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              <Palette />
              <span>{themes.find((t) => t[0] === theme)?.[1]}</span>
              <ChevronDown size={14} />
            </button>
            {open && (
              <div className="theme-menu" aria-label="选择主题">
                {themes.map(([id, n]) => (
                  <button key={id} onClick={() => select(id)} aria-pressed={theme === id}>
                    <span className={'swatch ' + id} />
                    {n}
                    {id === theme && <Check size={16} />}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  )
}
export function SourceLink({ href, children }: { href: string; children: ReactNode }) {
  return href.startsWith('https://') ? (
    <a className="text-link" href={href} target="_blank" rel="noreferrer">
      {children}
      <ArrowUpRight size={14} />
    </a>
  ) : (
    <span>{children}</span>
  )
}
