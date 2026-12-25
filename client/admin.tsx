import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import {
  Bookmark as BookmarkIcon,
  History,
  ShieldCheck,
  Database,
  Plus,
  Pencil,
  Trash2,
  RotateCcw,
  RefreshCw,
  Settings2,
  KeyRound,
  LogOut,
  Save,
  Eye,
  EyeOff,
  LoaderCircle,
} from 'lucide-react'
import type { AdminConfig, Bookmark, Change, Model, Preview, Prices, SiteConfig, Tier } from '../shared/types'
import { api, Field, message, Modal, notify, SourceLink } from './ui'

const date = (v: string) => (v ? new Date(v).toLocaleString('zh-CN', { hour12: false }) : '未核验')
const priceText = (v: Prices) => [v.input, v.cache, v.output, v.write ?? '—'].join(' / ')
const serial = () => crypto.randomUUID()
const newTier = (): Tier => ({ id: serial(), name: '标准', input: 0, cache: 0, output: 0 })
const newModel = (): Model => ({
  id: serial(),
  name: '',
  provider: '',
  sort: 100,
  enabled: false,
  tiers: [newTier()],
  source: '',
  verifiedAt: '',
  note: '',
})
const newBookmark = (): Bookmark => ({
  id: serial(),
  name: '',
  rate: 0.03,
  hit: 80,
  exchange: 1,
  sort: 100,
  enabled: true,
})
const formData = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault()
  return new FormData(e.currentTarget)
}
const string = (f: FormData, k: string) => String(f.get(k) ?? '').trim()
const num = (f: FormData, k: string) => Number(string(f, k))
const readRates = (f: FormData) => ({
  rate: num(f, 'rate'),
  hit: num(f, 'hit'),
  exchange: num(f, 'exchange'),
})
function Rates({ data }: { data: Pick<Bookmark, 'rate' | 'hit' | 'exchange'> }) {
  return (
    <>
      <Field
        label="中转倍率"
        type="number"
        name="rate"
        step="any"
        min={0}
        max={1e6}
        required
        defaultValue={data.rate}
        suffix="×"
      />
      <Field
        label="缓存命中率"
        type="number"
        name="hit"
        step="any"
        min={0}
        max={100}
        required
        defaultValue={data.hit}
        suffix="%"
      />
      <Field
        label="每美元额度充值成本"
        type="number"
        name="exchange"
        step="any"
        min={0.000000001}
        max={1e6}
        required
        defaultValue={data.exchange}
        suffix="元"
      />
    </>
  )
}
function Identity({ item }: { item: Bookmark | Model }) {
  return (
    <>
      <Field label="名称" name="name" maxLength={100} required defaultValue={item.name} />
      <Field
        label="排序（小数值在前）"
        name="sort"
        type="number"
        step={1}
        required
        defaultValue={item.sort}
      />
      <label className="checkbox">
        <input name="enabled" type="checkbox" defaultChecked={item.enabled} />
        启用并显示在前台
      </label>
    </>
  )
}
const identity = (f: FormData) => ({
  name: string(f, 'name'),
  sort: num(f, 'sort'),
  enabled: f.has('enabled'),
})
function Submit({ busy, error }: { busy: boolean; error: string }) {
  return (
    <>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="modal-actions">
        <button className="primary" disabled={busy}>
          {busy ? <LoaderCircle className="spin" /> : <Save />}保存更改
        </button>
      </div>
    </>
  )
}
type EditorProps<T> = { data: T; busy: boolean; error: string; save: (item: T) => void }
function EditModel({ data, busy, error, save }: EditorProps<Model>) {
  const [tiers, set] = useState(data.tiers)
  const originalDay = data.verifiedAt ? new Date(data.verifiedAt).toISOString().slice(0, 10) : ''
  function submit(e: FormEvent<HTMLFormElement>) {
    const f = formData(e)
    const day = string(f, 'day')
    const updated = tiers.map(({ id }) => {
      const field = (k: string) => string(f, id + k)
      const optional = (k: string) => (field(k) === '' ? undefined : Number(field(k)))
      return {
        id,
        name: field('name'),
        effort: field('effort') || undefined,
        period: (field('period') || undefined) as Tier['period'],
        input: num(f, id + 'input'),
        cache: num(f, id + 'cache'),
        output: num(f, id + 'output'),
        write: optional('write'),
        minInput: optional('minInput'),
        maxInput: optional('maxInput'),
      }
    })
    save({
      ...data,
      ...identity(f),
      provider: string(f, 'provider'),
      source: string(f, 'source'),
      note: string(f, 'note'),
      verifiedAt: day === originalDay ? data.verifiedAt : day ? new Date(day).toISOString() : '',
      tiers: updated,
    })
  }
  return (
    <form className="stack" onSubmit={submit}>
      <div className="form-grid">
        <Field label="厂商" required name="provider" defaultValue={data.provider} maxLength={100} />
        <Identity item={data} />
        <Field
          label="定价来源（HTTPS）"
          name="source"
          type="url"
          maxLength={2048}
          defaultValue={data.source}
          placeholder="https://…"
        />
        <Field label="价格核验日期" name="day" type="date" defaultValue={originalDay} />
      </div>
      <Field label="计费说明">
        <textarea rows={2} name="note" defaultValue={data.note} maxLength={1500} />
      </Field>
      <div className="section-head">
        <h3>计费档位</h3>
        <button
          type="button"
          className="soft compact"
          disabled={tiers.length >= 50}
          onClick={() => set([...tiers, { ...newTier(), name: '' }])}
        >
          <Plus />
          添加档位
        </button>
      </div>
      <p className="muted">
        按美元 / 百万 tokens 填写。首个档位为默认档位。启用模型需填写定价来源、核验日期及至少一个档位。
      </p>
      {tiers.map((t, i) => (
        <fieldset key={t.id} className="tier-form">
          <div className="section-head">
            <b>档位 {i + 1}</b>
            <button
              type="button"
              aria-label={'移除档位 ' + (i + 1)}
              className="icon danger"
              onClick={() => set(tiers.filter((x) => x.id !== t.id))}
            >
              <Trash2 />
            </button>
          </div>
          <div className="form-grid">
            <Field label="档位名称" name={t.id + 'name'} defaultValue={t.name} required maxLength={100} />
            <Field
              label="思考强度（选填）"
              name={t.id + 'effort'}
              defaultValue={t.effort}
              maxLength={60}
              placeholder="如 High、Max"
            />
            {(
              [
                ['input', '普通输入'],
                ['cache', '缓存读取'],
                ['output', '输出'],
                ['write', '缓存写入（选填）'],
                ['minInput', '最少输入 tokens'],
                ['maxInput', '最多输入 tokens'],
              ] as const
            ).map(([k, label]) => (
              <Field
                key={k}
                label={label}
                type="number"
                name={t.id + k}
                min={k === 'maxInput' ? 1 : 0}
                max={1e9}
                step={k.endsWith('Input') ? 1 : 'any'}
                required={['input', 'cache', 'output'].includes(k)}
                defaultValue={t[k]}
              />
            ))}
            <Field label="计费时段">
              <select name={t.id + 'period'} defaultValue={t.period ?? ''}>
                <option value="">全天</option>
                <option value="peak">峰时</option>
                <option value="offpeak">谷时</option>
              </select>
            </Field>
          </div>
        </fieldset>
      ))}
      <Submit {...{ busy, error }} />
    </form>
  )
}
function EditBookmark({ data, busy, error, save }: EditorProps<Bookmark>) {
  return (
    <form
      onSubmit={(e) => {
        const f = formData(e)
        save({ id: data.id, ...identity(f), ...readRates(f) })
      }}
      className="stack"
    >
      <Identity item={data} />
      <Rates data={data} />
      <Submit {...{ busy, error }} />
    </form>
  )
}
function SettingsForm({
  data,
  models,
  busy,
  error,
  save,
}: EditorProps<SiteConfig['settings']> & { models: Model[] }) {
  function submit(e: FormEvent<HTMLFormElement>) {
    const f = formData(e)
    save({
      ...readRates(f),
      title: string(f, 'title'),
      subtitle: string(f, 'subtitle'),
      announcement: string(f, 'announcement'),
      explanation: string(f, 'explanation'),
      showBookmarks: f.has('showBookmarks'),
      defaultModel: string(f, 'defaultModel'),
      inputK: num(f, 'inputK'),
      output: num(f, 'output'),
      presets: string(f, 'presets')
        .split(/[,，\s]+/)
        .map(Number),
    })
  }
  return (
    <form className="panel stack" onSubmit={submit}>
      <h2>
        <Settings2 />
        网站设置
      </h2>
      <div className="form-grid">
        <Field label="网站标题" name="title" maxLength={100} required defaultValue={data.title} />
        <Field label="副标题" name="subtitle" maxLength={300} defaultValue={data.subtitle} />
      </div>
      <Field label="首页公告">
        <textarea rows={2} name="announcement" maxLength={2000} defaultValue={data.announcement} />
      </Field>
      <Field label="计算说明补充文字（选填）">
        <textarea rows={3} name="explanation" maxLength={3000} defaultValue={data.explanation} />
      </Field>
      <h3>计算器默认参数</h3>
      <div className="form-grid">
        <Field label="默认模型">
          <select name="defaultModel" defaultValue={data.defaultModel}>
            {models
              .filter((m) => m.enabled)
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
          </select>
        </Field>
        <Rates data={data} />
        <Field
          label="默认输入量"
          name="inputK"
          type="number"
          step="0.001"
          min="0.001"
          max={1e6}
          required
          defaultValue={data.inputK}
          suffix="K tokens"
        />
        <Field
          label="默认输出量"
          name="output"
          type="number"
          step="1"
          min={0}
          max={1e9}
          required
          defaultValue={data.output}
          suffix="tokens"
        />
        <Field
          label="快捷预设（K，用逗号分隔，最多 12 个）"
          name="presets"
          defaultValue={data.presets.join(', ')}
          required
        />
        <label className="checkbox">
          <input name="showBookmarks" type="checkbox" defaultChecked={data.showBookmarks} />
          前台显示已启用的中转站书签
        </label>
      </div>
      <Submit {...{ busy, error }} />
    </form>
  )
}
function Changes({
  changes,
  models,
  select,
}: {
  changes: Change[]
  models: Model[]
  select?: (id: string) => ReactNode
}) {
  return (
    <div className="change-list">
      <small>单价依次为输入 / 缓存读 / 输出 / 缓存写，单位为美元 / 百万 tokens</small>
      {changes.map((c) => {
        const m = models.find((item) => item.id === c.modelId)
        return (
          <div key={c.id} className="change">
            <label>
              {select?.(c.id)}
              {m?.name ?? c.modelId} · {m?.tiers.find((t) => t.id === c.tierId)?.name ?? c.tierId}
            </label>
            <span>
              {priceText(c.before)} → <b>{priceText(c.after)}</b>
            </span>
            <SourceLink href={c.source}>价格来源</SourceLink>
          </div>
        )
      })}
    </div>
  )
}
const tabs = [
  ['models', '模型定价', Database],
  ['history', '发布历史', History],
  ['bookmarks', '中转站书签', BookmarkIcon],
  ['settings', '网站设置', Settings2],
] as const
export default function Admin() {
  const [csrf, setCsrf] = useState(''),
    [config, setConfig] = useState<AdminConfig>(),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState('')
  const [tab, setTab] = useState('models'),
    [visible, setVisible] = useState(false),
    [changingPassword, setChangingPassword] = useState(false)
  const [model, setModel] = useState<Model>(),
    [bookmark, setBookmark] = useState<Bookmark>(),
    [confirm, setConfirm] = useState<{ title: string; text: string; run: () => void }>()
  const [preview, setPreview] = useState<Preview>(),
    [selected, setSelected] = useState<string[]>([])
  function close() {
    setChangingPassword(false)
    setModel(undefined)
    setBookmark(undefined)
    setConfirm(undefined)
    setError('')
  }
  function clear() {
    close()
    setConfig(undefined)
    setCsrf('')
    setPreview(undefined)
    setSelected([])
    setTab('models')
    setVisible(false)
  }
  async function load() {
    setConfig(await api<AdminConfig>('admin/config'))
  }
  async function run(work: () => Promise<void>) {
    setError('')
    setBusy(true)
    try {
      await work()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
      setLoading(false)
    }
  }
  useEffect(() => {
    const expired = () => {
      clear()
      setError('会话已过期，请重新登录。')
    }
    window.addEventListener('session-expired', expired)
    void run(async () => {
      const session = await api<{ csrf: string }>('admin/session')
      if (session.csrf) {
        setCsrf(session.csrf)
        await load()
      }
    })
    return () => window.removeEventListener('session-expired', expired)
  }, [])
  async function mutate(url: string, method: string, body?: unknown) {
    await run(async () => {
      await api('admin/' + url, method, body, csrf)
      close()
      if (url.startsWith('models/') || url.startsWith('prices/')) setPreview(undefined)
      if (url === 'settings') {
        location.reload()
        return
      }
      await load()
      notify('更改已保存')
    })
  }
  function changePassword(e: FormEvent<HTMLFormElement>) {
    const data = formData(e)
    if (data.get('newPassword') !== data.get('confirmPassword')) {
      setError('两次输入的新密码不一致')
      return
    }
    void run(async () => {
      await api('admin/password', 'PUT', Object.fromEntries(data), csrf)
      clear()
      notify('密码已修改，请用新密码登录')
    })
  }
  if (loading)
    return (
      <div className="loading">
        <LoaderCircle className="spin" />
        正在检查登录状态…
      </div>
    )
  if (!config)
    return (
      <div className="login">
        <form
          className="panel stack"
          onSubmit={(e) => {
            const password = formData(e).get('password')
            void run(async () => {
              const login = await api<{ csrf: string }>('admin/login', 'POST', { password })
              setCsrf(login.csrf)
              await load()
            })
          }}
        >
          <div className="lock">
            <ShieldCheck />
          </div>
          <h1>管理后台</h1>
          <p className="muted">登录后可管理官方定价、中转站书签和网站设置。</p>
          <Field label="管理密码">
            <span className="input-shell">
              <input
                aria-label="管理密码"
                name="password"
                type={visible ? 'text' : 'password'}
                placeholder="输入管理密码"
                autoComplete="current-password"
                required
              />
              <button
                type="button"
                className="icon"
                aria-label={visible ? '隐藏密码' : '显示密码'}
                onClick={() => setVisible(!visible)}
              >
                {visible ? <EyeOff /> : <Eye />}
              </button>
            </span>
          </Field>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <button disabled={busy} className="primary">
            {busy ? '登录中…' : '登录'}
          </button>
        </form>
      </div>
    )
  const { models, bookmarks, settings, history } = config
  const enabled = models.filter((m) => m.enabled)
  const updated = enabled
    .map((m) => m.verifiedAt)
    .sort()
    .at(-1)
  const book = tab === 'bookmarks'
  function refresh() {
    void run(async () => {
      const p = await api<Preview>('admin/prices/preview', 'POST', {}, csrf)
      setSelected(p.changes.map((c) => c.id))
      setPreview(p)
    })
  }
  function remove(item: Bookmark | Model) {
    setError('')
    setConfirm({
      title: '确认删除',
      text: `将永久删除「${item.name}」。`,
      run: () => void mutate(`${book ? 'bookmarks' : 'models'}/${item.id}`, 'DELETE'),
    })
  }
  return (
    <div className="admin">
      <div className="intro">
        <div>
          <h1>管理后台</h1>
          <p>
            已启用 {enabled.length} 个模型 · 最近核验 {date(updated ?? '')} · {preview?.changes.length ?? 0}{' '}
            项待发布
          </p>
        </div>
        <div className="actions">
          <button
            className="soft"
            disabled={busy}
            onClick={() => {
              close()
              setChangingPassword(true)
            }}
          >
            <KeyRound />
            修改密码
          </button>
          <button
            className="soft"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await api('admin/logout', 'POST', {}, csrf)
                clear()
              })
            }
          >
            <LogOut />
            退出登录
          </button>
        </div>
      </div>
      <nav className="admin-nav">
        {tabs.map(([k, n, Icon]) => (
          <button
            disabled={busy}
            className={tab === k ? 'current' : ''}
            key={k}
            onClick={() => {
              setTab(k)
              setError('')
            }}
          >
            <Icon />
            {n}
          </button>
        ))}
      </nav>
      {error && !changingPassword && !confirm && !bookmark && !model && tab !== 'settings' && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {tab === 'settings' ? (
        <SettingsForm
          models={models}
          data={settings}
          save={(data) => mutate('settings', 'PUT', data)}
          busy={busy}
          error={changingPassword ? '' : error}
        />
      ) : tab === 'history' ? (
        <section className="panel stack">
          <h2>
            <History />
            发布历史
          </h2>
          {!history.length && <p className="empty">尚无官网价格发布记录。</p>}
          {history.map((h) => (
            <article className="history" key={h.id}>
              <div className="section-head">
                <b>
                  {date(h.createdAt)} · {h.rollbackOf ? '回滚' : '发布'} {h.changes.length} 项
                </b>
                <button
                  className="soft compact"
                  disabled={busy}
                  onClick={() =>
                    setConfirm({
                      title: '回滚价格',
                      text: '确认恢复此条记录变更前的价格？如果相关模型已再次修改，系统会阻止回滚。',
                      run: () => void mutate('prices/rollback', 'POST', { historyId: h.id }),
                    })
                  }
                >
                  <RotateCcw />
                  回滚
                </button>
              </div>
              <Changes changes={h.changes} models={models} />
            </article>
          ))}
        </section>
      ) : (
        <section className="panel stack">
          <div className="section-head">
            <h2>
              {book ? (
                <>
                  <BookmarkIcon />
                  中转站书签
                </>
              ) : (
                <>
                  <Database />
                  模型定价
                </>
              )}
            </h2>
            <div className="actions">
              {!book && (
                <button className="soft compact" disabled={busy} onClick={refresh}>
                  <RefreshCw className={busy ? 'spin' : ''} />
                  {busy ? '处理中…' : '核验官网定价'}
                </button>
              )}
              <button
                className="primary compact"
                disabled={busy}
                onClick={() => {
                  close()
                  book ? setBookmark(newBookmark()) : setModel(newModel())
                }}
              >
                <Plus />
                添加{book ? '书签' : '模型'}
              </button>
            </div>
          </div>
          {book ? (
            <p className="muted">
              前台书签展示已{settings.showBookmarks ? '开启' : '关闭'}，可在网站设置中调整。
            </p>
          ) : (
            <p className="muted">
              官网核验仅查询受支持的内置档位。单价依次为输入 / 缓存读 / 输出 / 缓存写，单位为美元 / 百万
              tokens。
            </p>
          )}
          {!book && preview && (
            <div className="preview stack">
              <h3>官网核验结果</h3>
              <p>
                已核验 {preview.checked} 个档位，发现 {preview.changes.length} 项变化。
                {preview.changes.length ? '请在 15 分钟内选择并发布。' : '现有价格保持不变。'}
              </p>
              {preview.errors.map((e, i) => (
                <p key={i} className="warning">
                  {e}
                </p>
              ))}
              {preview.changes.length > 0 && (
                <>
                  <Changes
                    changes={preview.changes}
                    models={models}
                    select={(id) => (
                      <input
                        type="checkbox"
                        checked={selected.includes(id)}
                        onChange={(e) =>
                          setSelected(e.target.checked ? [...selected, id] : selected.filter((x) => x !== id))
                        }
                      />
                    )}
                  />
                  <button
                    className="primary"
                    disabled={busy || !selected.length}
                    onClick={() =>
                      setConfirm({
                        title: '发布官网定价',
                        text: `确认将选中的 ${selected.length} 项价格发布到全站？`,
                        run: () =>
                          void mutate('prices/publish', 'POST', {
                            previewId: preview.id,
                            changeIds: selected,
                          }),
                      })
                    }
                  >
                    发布选中价格（{selected.length}）
                  </button>
                </>
              )}
            </div>
          )}
          {book && !bookmarks.length && <p className="empty">还没有书签。添加书签后，访客可一键载入对比。</p>}
          {(book ? bookmarks : models).map((item) => (
            <div className="admin-row" key={item.id}>
              <div>
                <h3>
                  {item.name}{' '}
                  <span className={'tag ' + (item.enabled ? 'good' : '')}>
                    {item.enabled ? '启用' : '停用'}
                  </span>
                  {item.id === settings.defaultModel && <span className="tag">默认</span>}
                </h3>
                {'tiers' in item ? (
                  <>
                    <small>
                      {item.provider} · 排序 {item.sort} · {date(item.verifiedAt)}
                    </small>
                    {item.tiers.map((t) => (
                      <p key={t.id}>
                        {t.name} {t.effort} · {priceText(t)}
                      </p>
                    ))}
                  </>
                ) : (
                  <p>
                    倍率 {item.rate}× · 命中率 {item.hit}% · 每美元 {item.exchange} 元 · 排序 {item.sort}
                  </p>
                )}
              </div>
              <div className="actions">
                <button
                  className="icon"
                  disabled={busy}
                  aria-label={'编辑 ' + item.name}
                  onClick={() => {
                    close()
                    'tiers' in item ? setModel(item) : setBookmark(item)
                  }}
                >
                  <Pencil />
                </button>
                <button
                  className="icon danger"
                  disabled={busy || item.id === settings.defaultModel}
                  aria-label={'删除 ' + item.name}
                  onClick={() => remove(item)}
                >
                  <Trash2 />
                </button>
              </div>
            </div>
          ))}
        </section>
      )}
      {changingPassword && (
        <Modal title="修改密码" close={() => !busy && close()}>
          <form className="stack" onSubmit={changePassword}>
            <p className="muted">新密码至少需要 12 个字符。保存后，所有设备都需要重新登录。</p>
            <Field
              label="当前密码"
              name="currentPassword"
              type="password"
              autoComplete="current-password"
              maxLength={1024}
              required
            />
            <Field
              label="新密码"
              name="newPassword"
              type="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={1024}
              required
            />
            <Field
              label="确认新密码"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={1024}
              required
            />
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <div className="modal-actions">
              <button type="button" className="soft" disabled={busy} onClick={close}>
                取消
              </button>
              <button className="primary" disabled={busy}>
                {busy ? <LoaderCircle className="spin" /> : <Save />}
                保存新密码
              </button>
            </div>
          </form>
        </Modal>
      )}
      {model && (
        <Modal wide title={models.some((m) => m.id === model.id) ? '编辑模型' : '添加模型'} close={close}>
          <EditModel data={model} save={(m) => mutate('models/' + m.id, 'PUT', m)} {...{ busy, error }} />
        </Modal>
      )}
      {bookmark && (
        <Modal title={bookmarks.some((b) => b.id === bookmark.id) ? '编辑书签' : '添加书签'} close={close}>
          <EditBookmark
            data={bookmark}
            save={(b) => mutate('bookmarks/' + b.id, 'PUT', b)}
            {...{ busy, error }}
          />
        </Modal>
      )}
      {confirm && (
        <Modal title={confirm.title} close={close}>
          <p>{confirm.text}</p>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="modal-actions">
            <button className="soft" onClick={close}>
              取消
            </button>
            <button className="primary" disabled={busy} onClick={confirm.run}>
              确认
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
