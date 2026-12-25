import { useState } from 'react'
import {
  ArrowDownUp,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Copy,
  Database,
  Layers3,
  Megaphone,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  ChartNoAxesColumn,
  Cpu,
  Columns2,
  Lightbulb,
  Settings2,
  ArrowRight,
} from 'lucide-react'
import { calculate, fixed, times, yuan, type Params, type Result } from '../shared/calculate'
import type { Bookmark, Model, SiteConfig, Tier } from '../shared/types'
import { Field, Modal, NumberText, SourceLink, message, notify, readLocal } from './ui'

type Station = Pick<Bookmark, 'name' | 'id' | 'hit' | 'rate' | 'exchange'>
type Draft = Record<keyof Params, string>
const storageKey = 'relay-stations-v1'
const labelTier = (t: Tier) => (t.effort && t.effort !== t.name ? `${t.name} · ${t.effort}` : t.name)
const groupNames = (models: Model[]) => [...new Set(models.map((m) => m.provider))]
const parse = (str: string) =>
  /^\s*(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?\s*$/i.test(str) ? Number(str) : NaN
const asParams = (d: Draft): Params => ({
  rate: parse(d.rate),
  hit: parse(d.hit),
  inputK: parse(d.inputK),
  output: parse(d.output),
  exchange: parse(d.exchange),
  write: parse(d.write),
})
function estimate(params: Params, tier: Tier): { value?: Result; error?: string } {
  try {
    return { value: calculate(params, tier) }
  } catch (e) {
    return { error: message(e) }
  }
}
function loadStations() {
  const saved = readLocal<Station[]>(storageKey, [])
  return Array.isArray(saved)
    ? saved.filter(
        (s) =>
          s &&
          typeof s.id === 'string' &&
          typeof s.name === 'string' &&
          [s.rate, s.hit, s.exchange].every(Number.isFinite),
      )
    : []
}
function ModelPicker({
  models,
  current,
  choose,
  close,
}: {
  models: Model[]
  current: Model
  choose: (m: Model) => void
  close: () => void
}) {
  const [query, setQuery] = useState('')
  const matching = models.filter((m) =>
    (m.name + ' ' + m.provider + ' ' + m.id).toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <Modal title="选择模型" close={close}>
      <label className="input-shell">
        <Search />
        <input
          autoFocus
          aria-label="搜索模型"
          placeholder="搜索模型或厂商"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {!matching.length && <p className="empty">没有匹配的模型</p>}
      {groupNames(matching).map((g) => (
        <div className="model-group" key={g}>
          <h3>{g}</h3>
          {matching
            .filter((m) => m.provider === g)
            .map((m) => (
              <button key={m.id} aria-pressed={m.id === current.id} onClick={() => choose(m)}>
                {m.name}
                {m.id === current.id && <Check />}
              </button>
            ))}
        </div>
      ))}
    </Modal>
  )
}
function Advanced({
  draft,
  tier,
  save,
  close,
  full,
}: {
  draft: Draft
  tier: Tier
  full: boolean
  save: (d: Draft) => void
  close: () => void
}) {
  const [d, set] = useState(draft)
  const [error, setError] = useState('')
  function input(k: keyof Draft, label: string, suffix: string) {
    return (
      <Field
        label={label}
        suffix={suffix}
        inputMode="decimal"
        required
        value={d[k]}
        onChange={(e) => set({ ...d, [k]: e.target.value })}
      />
    )
  }
  return (
    <Modal title="进阶设置" close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          const test = estimate(
            asParams({ ...d, rate: '1', hit: !full && Number.isFinite(parse(d.hit)) ? d.hit : '0' }),
            tier,
          )
          if (test.error) return setError(test.error)
          save(d)
        }}
      >
        {input('inputK', '输入量', 'K tokens')}
        {input('output', '输出量（含计费推理）', 'tokens')}
        {!full && input('exchange', '每 1 美元额度的充值成本', '元')}
        {tier.write != null && (
          <>
            {input('write', '缓存写入量', 'tokens')}
            <p className="muted">按 ${tier.write} / 百万 tokens 计费，写入量从未命中输入中扣除。</p>
          </>
        )}
        <p className="muted">
          1K = 1,000 tokens。
          {full ? '各站充值成本在站点编辑中设置。' : '充值成本为 1 时，1 元可购买 1 美元额度。'}
          满缓对比基准固定为 1 元。
        </p>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <button className="primary">应用设置</button>
      </form>
    </Modal>
  )
}
function StationEditor({
  item,
  save,
  close,
}: {
  item: Station
  save: (item: Station) => void
  close: () => void
}) {
  return (
    <Modal title={item.id ? '编辑中转站' : '添加中转站'} close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget)
          save({
            name: String(f.get('name')).trim(),
            rate: Number(f.get('rate')),
            hit: Number(f.get('hit')),
            exchange: Number(f.get('exchange')),
            id: item.id || crypto.randomUUID(),
          })
        }}
      >
        <Field
          label="站点名称"
          name="name"
          defaultValue={item.name}
          placeholder="例如 主力站"
          required
          maxLength={60}
          pattern={'.*\\S.*'}
          autoFocus
        />
        <Field
          label="中转倍率"
          name="rate"
          type="number"
          step="any"
          min={0}
          max={1e6}
          required
          defaultValue={item.rate}
          suffix="×"
        />
        <Field
          label="缓存命中率"
          name="hit"
          type="number"
          step="any"
          min={0}
          max={100}
          required
          defaultValue={item.hit}
          suffix="%"
        />
        <Field
          label="每 1 美元额度的充值成本"
          name="exchange"
          type="number"
          step="any"
          min={0.000000001}
          max={1e6}
          required
          defaultValue={item.exchange}
          suffix="元"
        />
        <button className="primary">保存到对比</button>
      </form>
    </Modal>
  )
}
function Waves() {
  return (
    <svg aria-hidden="true" className="waves" viewBox="0 0 660 220" preserveAspectRatio="none" fill="none">
      <defs>
        <linearGradient id="wave">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0" />
          <stop offset="50%" stopColor="currentColor" />
          <stop offset="100%" stopColor="currentColor" stopOpacity=".3" />
        </linearGradient>
      </defs>
      {Array.from({ length: 26 }, (_, i) => (
        <path
          key={i}
          d={`M 0 ${100 + i * 3} C 170 ${250 + i * 4}, 315 ${-180 + i * 10}, 470 ${-10 + i * 4} S 600 ${180 - i * 5}, 690 ${7 + i * 2}`}
          stroke="url(#wave)"
          strokeWidth="1"
        />
      ))}
    </svg>
  )
}
const parts = [
  ['input', '普通上传'],
  ['cache', '缓存读取'],
  ['write', '缓存写入'],
  ['output', '输出'],
] as const
const visibleParts = (tier: Tier) => parts.filter(([id]) => id !== 'write' || tier.write != null)
function ResultCard({
  p,
  tier,
  model,
  r,
  error,
  help,
  add,
}: {
  p: Params
  tier: Tier
  model: Model
  r?: Result
  error?: string
  help: () => void
  add: () => void
}) {
  const [copied, setCopied] = useState(false)
  const [manual, setManual] = useState('')
  async function copy() {
    if (!r) return
    const text = `${model.name} · ${labelTier(tier)}\n${p.inputK}K 输入 / ${p.output} 输出 tokens${p.write ? ` / 缓存写入 ${p.write}` : ''}\n中转倍率 ${p.rate}×，缓存命中率 ${p.hit}%，每美元额度 ${p.exchange} 元\n单次实际花费 ${yuan(r.total)}，等效满缓倍率 ${times(r.equivalent)}（基准 1 元/美元额度）${r.outside ? '\n超出已核验的计费范围，仅供参考。' : ''}\n${location.origin}`
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      notify('已复制计算结果')
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setManual(text)
    }
  }
  return (
    <section className="panel result">
      <div className="art" aria-hidden="true">
        <Waves />
      </div>
      <div className="section-head">
        <h2>
          <ChartNoAxesColumn />
          计算结果
        </h2>
        <span className="context">
          {Number.isFinite(p.inputK) ? p.inputK + 'K' : '—'} 输入 <b>·</b>{' '}
          {Number.isFinite(p.output) ? p.output : '—'} 输出
        </span>
      </div>
      {r ? (
        <>
          <div className="metrics" aria-live="polite">
            <div>
              <div className="caption">单次实际花费</div>
              <strong data-testid="cost" className={fixed(r.total).length > 9 ? 'long' : ''}>
                <span className="currency">¥</span>
                <NumberText value={fixed(r.total)} />
              </strong>
            </div>
            <div>
              <div className="caption">
                等效满缓倍率{' '}
                <button className="inline-icon" onClick={help} aria-label="等效倍率说明">
                  <CircleHelp />
                </button>
              </div>
              <strong data-testid="equivalent" className={times(r.equivalent).length > 9 ? 'long' : ''}>
                <NumberText value={times(r.equivalent)} />
              </strong>
            </div>
          </div>
          <div className="conclusion">
            <Lightbulb />
            {r.equivalent ? (
              <span>
                相当于 <b>100% 命中</b>时的 <b>{times(r.equivalent)}</b> 倍率。
              </span>
            ) : (
              <span>满缓基准为 0，无法计算等效倍率。</span>
            )}
          </div>
          {r.outside && <p className="warning">输入量超出本档已核验的计费范围，以下按当前单价估算。</p>}
          <div className="breakdown">
            <div className="cost-bar" aria-hidden="true">
              {visibleParts(tier).map(([k]) => (
                <i
                  key={k}
                  className={k}
                  style={{ width: r.total.isZero() ? 0 : r.parts[k].div(r.total).mul(100).toNumber() + '%' }}
                />
              ))}
            </div>
            <div className={'part-labels ' + (tier.write != null ? 'four' : '')}>
              {visibleParts(tier).map(([k, name]) => (
                <div key={k}>
                  <span>
                    <i className={'dot ' + k} />
                    {name}
                  </span>
                  <b>{yuan(r.parts[k])}</b>
                </div>
              ))}
            </div>
          </div>
        </>
      ) : (
        <p className="error" role="alert">
          {!Number.isFinite(p.rate) || p.rate < 0 || p.rate > 1e6
            ? '请填写 0 至 1,000,000 之间的中转倍率。'
            : !Number.isFinite(p.hit) || p.hit > 100 || p.hit < 0
              ? '请填写 0 至 100 之间的缓存命中率。'
              : error}
        </p>
      )}
      <div className="result-buttons">
        <button className="soft" disabled={!r} onClick={copy}>
          {copied ? <Check /> : <Copy />}
          {copied ? '复制成功' : '复制结果'}
        </button>
        <button className="primary" disabled={!r} onClick={add}>
          <Plus />
          加入对比
        </button>
      </div>
      {manual && (
        <Modal title="手动复制结果" close={() => setManual('')}>
          <textarea readOnly autoFocus onFocus={(e) => e.target.select()} rows={7} value={manual} />
        </Modal>
      )}
    </section>
  )
}
function Detail({
  p,
  tier,
  presets,
  select,
}: {
  p: Params
  tier: Tier
  presets: number[]
  select: (k: number) => void
}) {
  const sizes = [...new Set([...presets, ...(Number.isFinite(p.inputK) ? [p.inputK] : [])])].sort(
    (a, b) => a - b,
  )
  return (
    <section className="panel details">
      <div className="section-head">
        <h2>
          <Layers3 />
          不同输入量费用明细
        </h2>
        <small>单位为人民币元</small>
      </div>
      <table>
        <thead>
          <tr>
            <th>输入量</th>
            {visibleParts(tier).map(([k, n]) => (
              <th key={k}>
                <i className={'dot ' + k} />
                {n}费
              </th>
            ))}
            <th>实际花费</th>
            <th>等效满缓倍率</th>
          </tr>
        </thead>
        <tbody>
          {sizes.map((k) => {
            const { value: r, error } = estimate({ ...p, inputK: k }, tier)
            return (
              <tr key={k} className={k === p.inputK ? 'selected' : ''}>
                <th scope="row">
                  <button onClick={() => select(k)}>
                    {k}K{k === p.inputK && <span className="tag">当前</span>}
                  </button>
                </th>
                {r ? (
                  <>
                    {visibleParts(tier).map(([id, n]) => (
                      <td key={id} data-label={n + '费'}>
                        {yuan(r.parts[id])}
                      </td>
                    ))}
                    <td className="total" data-label="实际花费">
                      {yuan(r.total)}
                      {r.outside && <small className="warning"> 超出范围</small>}
                    </td>
                    <td className="total" data-label="等效满缓倍率">
                      {times(r.equivalent)}
                    </td>
                  </>
                ) : (
                  <td className="error" colSpan={visibleParts(tier).length + 2}>
                    {error}
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}
function StationList({
  stations,
  bookmarks,
  p,
  tier,
  model,
  edit,
  remove,
  bookmark,
  full,
  go,
}: {
  stations: Station[]
  bookmarks: Bookmark[]
  p: Params
  tier: Tier
  model: Model
  edit: (s?: Station) => void
  remove: (s: Station) => void
  bookmark: (s: Station) => void
  full: boolean
  go: () => void
}) {
  const [asc, setAsc] = useState(true)
  const results = stations
    .map((s) => ({ s, ...estimate({ ...p, ...s }, tier) }))
    .sort((a, b) => (a.value && b.value ? a.value.total.cmp(b.value.total) : a.value ? -1 : b.value ? 1 : 0))
  const low = results[0]?.value?.total,
    high = results.findLast((x) => x.value)?.value?.total
  const savings = low && high && !high.isZero() ? high.minus(low).div(high).mul(100).toFixed(1) : '0.0'
  if (!asc) results.reverse()
  return (
    <section className="panel stations">
      <div className="section-head">
        <h2>
          <Columns2 />
          多站价格对比
        </h2>
        <div className="actions">
          {stations.length > 1 && (
            <button className="quiet" onClick={() => setAsc(!asc)}>
              <ArrowDownUp />
              价格{asc ? '升序' : '降序'}
            </button>
          )}
          <button className="soft compact" onClick={() => edit()}>
            <Plus />
            添加中转站
          </button>
        </div>
      </div>
      <p className="muted">
        {model.name} · {labelTier(tier)} · {p.inputK}K 输入 · {p.output} 输出
        {p.write ? ` · ${p.write} 写入` : ''}
      </p>
      {bookmarks.length > 0 && (
        <div className="presets bookmarks">
          <BookmarkPlus />
          {bookmarks.map((b) => (
            <button key={b.id} onClick={() => bookmark(b)}>
              ＋ {b.name}
            </button>
          ))}
        </div>
      )}
      {results.some((x) => x.value?.outside) && (
        <p className="warning">输入量超出所选费率范围，结果仅供参考。</p>
      )}
      {results.length > 1 && savings !== '0.0' && (
        <div className="summary">
          最低价比最高价节省 <b>{savings}%</b>
        </div>
      )}
      {results.length === 0 ? (
        <div className="station-empty">
          <span>添加中转站，在相同用量下比较实际花费。对比数据仅保存在本机浏览器。</span>
        </div>
      ) : (
        <div className="station-rows">
          {results.map(({ s, value: r, error }) => (
            <div className="station" key={s.id}>
              <div>
                <h3>
                  {s.name}{' '}
                  {r && low && r.total.eq(low) && results.length > 1 && (
                    <span className="tag good">最低价</span>
                  )}
                </h3>
                <small>
                  {s.rate}× 倍率 · {s.hit}% 命中 · 每美元 {s.exchange} 元
                </small>
              </div>
              {r ? (
                <div className="station-value">
                  <b>{yuan(r.total)}</b>
                  <small>等效 {times(r.equivalent)}</small>
                </div>
              ) : (
                <small className="error">{error}</small>
              )}
              <div className="actions">
                <button className="icon" aria-label={'编辑 ' + s.name} onClick={() => edit(s)}>
                  <Pencil />
                </button>
                <button className="icon danger" aria-label={'删除 ' + s.name} onClick={() => remove(s)}>
                  <Trash2 />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {!full && stations.length > 0 && (
        <button className="text-link" onClick={go}>
          打开多站对比
          <ArrowRight />
        </button>
      )}
    </section>
  )
}
function PriceSource({ model, tier }: { model: Model; tier: Tier }) {
  return (
    <section className="panel source">
      <div className="section-head">
        <h2>
          <Database />
          官方定价
        </h2>
        <SourceLink href={model.source}>{model.provider} 官网</SourceLink>
      </div>
      <div className="prices">
        <b>
          {model.name} · {labelTier(tier)}
          {model.tiers.length === 1 && !tier.effort ? '（统一费率）' : ''}
        </b>
        {visibleParts(tier).map(([k, n]) => (
          <span key={k}>
            {n} <b>${tier[k]}</b>
          </span>
        ))}
        <small>美元 / 百万 tokens</small>
      </div>
      <p className="muted">
        {model.note}{' '}
        {model.verifiedAt &&
          `核验于 ${new Date(model.verifiedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}（北京时间）`}
      </p>
    </section>
  )
}
export function CalculatorPage({
  config,
  view,
  go,
  help,
}: {
  config: SiteConfig
  view: string
  go: (v: string) => void
  help: () => void
}) {
  const { settings: s, models, bookmarks } = config
  const defaults: Draft = {
    rate: String(s.rate),
    hit: String(s.hit),
    exchange: String(s.exchange),
    inputK: String(s.inputK),
    output: String(s.output),
    write: '0',
  }
  const initial = models.find((m) => m.id === s.defaultModel) ?? models[0]
  const [model, setModel] = useState(initial)
  const [tier, setTier] = useState(initial.tiers[0])
  const [draft, setDraft] = useState(defaults)
  const [dialog, setDialog] = useState('')
  const [stations, setStations] = useState(loadStations)
  const [editor, setEditor] = useState<Station>()
  const [deleting, setDeleting] = useState<Station>()
  const p = asParams(draft),
    { value: r, error } = estimate(p, tier)
  const full = view === 'compare'
  const change = (k: keyof Draft, v: string) => setDraft({ ...draft, [k]: v })
  const select = (k: number) => change('inputK', String(k))
  function pick(m: Model, t = m.tiers[0]) {
    setModel(m)
    setTier(t)
    change('write', '0')
    setDialog('')
  }
  function reset() {
    setDraft(defaults)
    setModel(initial)
    setTier(initial.tiers[0])
    notify('已恢复默认参数')
  }
  function persist(list: Station[]) {
    setStations(list)
    try {
      localStorage.setItem(storageKey, JSON.stringify(list))
    } catch {
      notify('浏览器存储不可用，本次修改仅在当前页面生效')
    }
  }
  function edit(item?: Station) {
    setEditor(
      item ?? {
        id: '',
        name: '',
        rate: Number.isFinite(p.rate) ? p.rate : s.rate,
        hit: Number.isFinite(p.hit) ? p.hit : s.hit,
        exchange: Number.isFinite(p.exchange) ? p.exchange : s.exchange,
      },
    )
  }
  function save(item: Station) {
    const exists = stations.some((x) => x.id === item.id)
    notify(exists ? '对比参数已更新' : '已加入多站对比')
    persist(exists ? stations.map((x) => (x.id === item.id ? item : x)) : [...stations, item])
    setEditor(undefined)
    if (!full) go('compare')
  }
  const hit = Math.min(100, Math.max(0, p.hit || 0))
  const nudge = (dir: number) =>
    change('rate', String(Math.max(0, Math.min(1e6, Number(((p.rate || 0) + dir * 0.01).toFixed(12))))))
  const params = (
    <section className="panel parameters">
      <div className="section-head">
        <h2>
          <SlidersHorizontal />
          {full ? '共用参数' : '计算参数'}
        </h2>
        <button className="quiet" onClick={reset}>
          <RotateCcw />
          重置
        </button>
      </div>
      {!full && (
        <>
          <div className="control-row">
            <label htmlFor="rate">中转倍率</label>
            <div className="stepper">
              <button aria-label="减少倍率" onClick={() => nudge(-1)}>
                <Minus />
              </button>
              <span>
                <input
                  id="rate"
                  inputMode="decimal"
                  value={draft.rate}
                  onChange={(e) => change('rate', e.target.value)}
                />
                ×
              </span>
              <button aria-label="增加倍率" onClick={() => nudge(1)}>
                <Plus />
              </button>
            </div>
          </div>
          <div className="control-row">
            <label htmlFor="hit">缓存命中率</label>
            <span className="percent">
              <input
                id="hit"
                inputMode="decimal"
                value={draft.hit}
                onChange={(e) => change('hit', e.target.value)}
              />
              %
            </span>
          </div>
          <input
            className="slider"
            min="0"
            max="100"
            step="0.1"
            type="range"
            aria-label="调整缓存命中率"
            value={hit}
            style={{ background: `linear-gradient(to right,var(--accent) ${hit}%,var(--track) ${hit}%)` }}
            onChange={(e) => change('hit', e.target.value)}
          />
          <div className="ticks">
            {[0, 25, 50, 75, 100].map((v) => (
              <button key={v} onClick={() => change('hit', String(v))}>
                {v}%
              </button>
            ))}
          </div>
        </>
      )}
      {model.tiers.length > 1 && (
        <div className="tier">
          <h3>{model.tiers.some((t) => t.effort) ? '思考强度 / 计费档位' : '计费档位'}</h3>
          <div className="presets">
            {model.tiers.map((t) => (
              <button key={t.id} aria-pressed={tier.id === t.id} onClick={() => pick(model, t)}>
                {labelTier(t)}
              </button>
            ))}
          </div>
          {tier.period && <p className="muted">{model.note}</p>}
        </div>
      )}
      <div className="context-controls">
        <h3>
          输入量 <small>tokens</small>
        </h3>
        <div className="presets">
          {s.presets.map((k) => (
            <button key={k} aria-pressed={p.inputK === k} onClick={() => select(k)}>
              {k}K
            </button>
          ))}
          <button aria-pressed={!s.presets.includes(p.inputK)} onClick={() => setDialog('settings')}>
            {s.presets.includes(p.inputK) ? '自定义' : `${p.inputK}K`}
          </button>
        </div>
      </div>
      <button className="advanced" onClick={() => setDialog('settings')}>
        <Settings2 />
        进阶设置{' '}
        <small>
          {p.output} 输出{full ? '' : ` · ¥${p.exchange}/$1`}
          {p.write ? ` · ${p.write} 写入` : ''}
        </small>
        <ChevronRight />
      </button>
      {full && <p className="muted">所有中转站共用模型与用量。每站的倍率、命中率和充值成本可单独编辑。</p>}
    </section>
  )
  const list = (
    <StationList
      {...{ stations, bookmarks, p, tier, model, edit, full }}
      remove={setDeleting}
      bookmark={(b) => save({ ...b, id: crypto.randomUUID() })}
      go={() => go('compare')}
    />
  )
  return (
    <>
      {s.announcement && (
        <p className="announcement">
          <Megaphone />
          {s.announcement}
        </p>
      )}
      <div className={'intro ' + (!full ? 'calc-intro' : 'compare-intro')}>
        <div>
          <h1>{full ? '多站对比' : '价格计算器'}</h1>
          <p
            className={
              !full && s.subtitle === '输入中转倍率和缓存命中率，换算单次费用与满缓等效倍率。'
                ? 'standard-subtitle'
                : ''
            }
          >
            {full ? '按相同模型和用量比较每站价格，数据只保存在本机浏览器。' : s.subtitle}
          </p>
        </div>
        <button
          className="model-button"
          onClick={() => setDialog('model')}
          aria-label={'选择模型 ' + model.name}
        >
          <Cpu />
          <span>{model.name}</span>
          <ChevronDown />
        </button>
      </div>
      <div className={'main-grid ' + (full ? 'comparing' : '')}>
        {params}
        {full ? list : <ResultCard {...{ r, error, tier, p, model, help }} add={() => edit()} />}
      </div>
      {!full && (
        <>
          <Detail {...{ p, tier, select }} presets={s.presets} />
          {list}
        </>
      )}
      <PriceSource {...{ model, tier }} />
      {dialog === 'model' && (
        <ModelPicker models={models} current={model} choose={pick} close={() => setDialog('')} />
      )}
      {dialog === 'settings' && (
        <Advanced
          {...{ draft, tier, full }}
          save={(d) => {
            setDraft(d)
            setDialog('')
          }}
          close={() => setDialog('')}
        />
      )}
      {editor && <StationEditor item={editor} save={save} close={() => setEditor(undefined)} />}
      {deleting && (
        <Modal title="删除中转站" close={() => setDeleting(undefined)}>
          <p>从本机对比列表中删除「{deleting.name}」？</p>
          <div className="modal-actions">
            <button className="soft" onClick={() => setDeleting(undefined)}>
              取消
            </button>
            <button
              className="primary destructive"
              onClick={() => {
                persist(stations.filter((x) => x.id !== deleting.id))
                setDeleting(undefined)
              }}
            >
              确认删除
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
