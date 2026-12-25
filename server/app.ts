import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import express, { type ErrorRequestHandler, type Request, type Response } from 'express'
import { z } from 'zod'
import type { Change, Model, Prices, SiteConfig, Tier } from '../shared/types'
import { openStore, SESSION_MS } from './db'
import { deriveCredential, matchesPassword } from './password'
import { fetchPrices } from './pricing'

interface AppOptions {
  dbPath: string
  password: string
  secureCookies: boolean
  trustProxy: boolean
}

class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/)
const name = z.string().trim().min(1).max(100)
const price = z.number().nonnegative().max(1e9)
const priceFields = {
  input: price,
  cache: price,
  output: price,
  write: price.optional(),
}
const source = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => {
    if (!value) return true
    if (!URL.canParse(value)) return false
    const parsed = new URL(value)
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password
  }, '请填写有效的 HTTPS 来源地址')
const verifiedAt = z
  .string()
  .max(64)
  .refine((value) => value === '' || !Number.isNaN(Date.parse(value)))
const tier = z
  .strictObject({
    id,
    name,
    ...priceFields,
    period: z.enum(['peak', 'offpeak']).optional(),
    effort: z.string().trim().max(60).optional(),
    minInput: z.int().nonnegative().optional(),
    maxInput: z.int().positive().optional(),
  })
  .refine(
    (t) => t.minInput == null || t.maxInput == null || t.minInput <= t.maxInput,
    '输入量下限不能大于上限',
  )
const sortable = { id, name, enabled: z.boolean(), sort: z.int().min(-1e9).max(1e9) }
const modelSchema = z
  .strictObject({
    ...sortable,
    provider: name,
    source,
    verifiedAt,
    note: z.string().max(1500),
    tiers: z
      .array(tier)
      .max(50)
      .refine((list) => new Set(list.map((t) => t.id)).size === list.length, '计费档位编号不能重复'),
  })
  .refine((model) => !model.enabled || model.tiers.length > 0, '启用模型前请至少添加一个计费档位')
  .refine(
    (model) => !model.enabled || Boolean(model.source && model.verifiedAt),
    '启用模型前请填写价格来源和核验日期',
  )
const parameters = {
  rate: z.number().nonnegative().max(1e6),
  hit: z.number().min(0).max(100),
  exchange: z.number().positive().max(1e6),
}
const bookmarkSchema = z.strictObject({ ...sortable, ...parameters })
const inputK = z.number().min(0.001).max(1e6).multipleOf(0.001, '输入量最多保留三位小数')
const settingsSchema = z.strictObject({
  ...parameters,
  title: name,
  subtitle: z.string().max(300),
  announcement: z.string().max(2000),
  explanation: z.string().max(3000).optional(),
  defaultModel: id,
  inputK,
  output: z.int().nonnegative().max(1e9),
  presets: z
    .array(inputK)
    .min(1)
    .max(12)
    .refine((values) => new Set(values).size === values.length, '快捷预设不能重复'),
  showBookmarks: z.boolean(),
})
const publishSchema = z.strictObject({
  previewId: z.uuid(),
  changeIds: z.array(z.string().min(1).max(256)).min(1).max(500),
})
const validPassword = (value: string) => value.trim().length >= 12 && value.length <= 1024
const passwordSchema = z
  .strictObject({
    currentPassword: z.string().max(1024),
    newPassword: z.string().refine(validPassword, '新密码需为 12 至 1024 个字符'),
    confirmPassword: z.string().max(1024),
  })
  .refine((p) => p.newPassword === p.confirmPassword, '两次输入的新密码不一致')
  .refine((p) => p.currentPassword !== p.newPassword, '新密码不能与当前密码相同')

function sorted(config: SiteConfig) {
  const compare = (a: Model | SiteConfig['bookmarks'][number], b: typeof a) =>
    a.sort - b.sort || a.id.localeCompare(b.id)
  config.models.sort(compare)
  config.bookmarks.sort(compare)
  return config
}

function prices({ input, cache, output, write }: Tier): Prices {
  return write === undefined ? { input, cache, output } : { input, cache, output, write }
}

function updatePrices(models: Model[], changes: Change[], checkedAt: string) {
  const updates = new Map<string, { before: Model; after: Model }>()
  for (const change of changes) {
    const model = models.find((m) => m.id === change.modelId)
    if (!model) throw new ApiError(409, '模型已变更，请重新获取价格')
    const changeSet = updates.get(model.id) ?? { before: model, after: structuredClone(model) }
    const target = changeSet.after.tiers.find((t) => t.id === change.tierId)
    if (!target || !isDeepStrictEqual(prices(target), change.before)) {
      throw new ApiError(409, '档位价格已变更，请重新获取价格')
    }
    // Validate the entire incoming price tuple and never merge external metadata into a tier.
    const next = z.strictObject(priceFields).parse(change.after)
    delete target.write
    Object.assign(target, next)
    changeSet.after.verifiedAt = verifiedAt.parse(checkedAt)
    changeSet.after.source = source.parse(change.source)
    updates.set(model.id, changeSet)
  }
  return [...updates.values()]
}

export function createApp(options: AppOptions, loadPrices: typeof fetchPrices = fetchPrices) {
  const { dbPath, password, trustProxy, secureCookies } = options
  if (!validPassword(password)) {
    throw new Error('请设置 12 至 1024 位 ADMIN_PASSWORD')
  }
  const cookie = secureCookies ? '__Host-relay-rate' : 'relay-rate'
  const cookieOptions = { httpOnly: true, secure: secureCookies, sameSite: 'strict' as const, path: '/' }
  const digest = (token: string) => createHash('sha256').update(token).digest('hex')
  function sessionKey(req: Request) {
    const part = req
      .get('Cookie')
      ?.split(';')
      .map((v) => v.trim())
      .find((v) => v.startsWith(`${cookie}=`))
    return part ? digest(part.slice(cookie.length + 1)) : ''
  }
  const store = openStore(dbPath, password)
  const app = express()
  app.locals.close = store.close
  app.disable('x-powered-by')
  if (trustProxy) app.set('trust proxy', 1)
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Content-Security-Policy':
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    })
    next()
  })
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })
  app.get('/api/health', (_req, res) => {
    const ok = store.healthy()
    res.status(ok ? 200 : 503).json({ ok })
  })
  app.get('/api/public/config', (_req, res) => {
    const { settings, models, bookmarks } = sorted(store.config())
    res.json({
      settings,
      models: models.filter((item) => item.enabled),
      bookmarks: settings.showBookmarks ? bookmarks.filter((item) => item.enabled) : [],
    })
  })

  const admin = express.Router()
  app.use('/api/admin', admin)
  admin.use((req, _res, next) => {
    if (['GET', 'HEAD'].includes(req.method)) return next()
    const origin = req.get('Origin')
    if (
      (origin && origin !== `${req.protocol}://${req.get('host')}`) ||
      req.get('Sec-Fetch-Site') === 'cross-site'
    ) {
      throw new ApiError(403, '请从本站后台提交请求')
    }
    if (req.method !== 'DELETE' && !req.is('application/json')) {
      throw new ApiError(415, '请以 JSON 格式提交请求')
    }
    next()
  })
  admin.use(express.json({ limit: '128kb', inflate: false }))
  admin.get('/session', (req, res) => {
    const csrf = store.session(sessionKey(req)) || ''
    res.json({ authenticated: Boolean(csrf), csrf })
  })
  // Bound memory use in the small production container, including during password changes.
  const verifying = new Set<string>()
  async function checkPassword(req: Request, res: Response, submitted: unknown, replacement?: string) {
    const client = req.ip || req.socket.remoteAddress || 'local'
    const retryAfter = store.retryAfter(client)
    if (retryAfter) {
      res.set('Retry-After', String(retryAfter))
      throw new ApiError(429, '密码尝试过于频繁，请稍后重试')
    }
    if (verifying.has(client) || verifying.size >= 2) {
      res.set('Retry-After', '1')
      throw new ApiError(429, '正在验证密码，请稍后重试')
    }
    verifying.add(client)
    try {
      const credential = store.credential()
      if (
        typeof submitted !== 'string' ||
        !validPassword(submitted) ||
        !(await matchesPassword(submitted, credential))
      ) {
        store.failedLogin(client)
        if (replacement !== undefined) throw new ApiError(400, '当前密码不正确')
        throw new ApiError(401, '管理密码不正确')
      }
      if (replacement !== undefined) {
        const next = await deriveCredential(replacement)
        if (!store.changePassword(res.locals.owner, next)) throw new ApiError(401, '请重新登录管理后台')
      }
      return { client, credential }
    } finally {
      verifying.delete(client)
    }
  }
  admin.post('/login', async (req, res) => {
    const { client, credential } = await checkPassword(req, res, req.body?.password)
    const token = randomBytes(32).toString('base64url')
    const csrf = randomBytes(32).toString('base64url')
    if (!store.signIn(client, digest(token), csrf, sessionKey(req), credential)) {
      throw new ApiError(401, '管理密码已更改，请重新登录')
    }
    res.cookie(cookie, token, { ...cookieOptions, maxAge: SESSION_MS })
    res.json({ authenticated: true, csrf })
  })
  admin.use((req, res, next) => {
    const owner = sessionKey(req)
    const csrf = store.session(owner)
    if (!csrf) throw new ApiError(401, '请重新登录管理后台')
    if (!['GET', 'HEAD'].includes(req.method) && req.get('X-CSRF-Token') !== csrf) {
      throw new ApiError(403, '安全校验失败，请刷新页面后重试')
    }
    res.locals.owner = owner
    next()
  })
  admin.post('/logout', (_req, res) => {
    store.signOut(res.locals.owner)
    res.clearCookie(cookie, cookieOptions).json({ ok: true })
  })
  admin.put('/password', async (req, res) => {
    const { currentPassword, newPassword } = passwordSchema.parse(req.body)
    await checkPassword(req, res, currentPassword, newPassword)
    res.clearCookie(cookie, cookieOptions).json({ ok: true })
  })
  admin.get('/config', (_req, res) => {
    res.json({ ...sorted(store.config()), history: store.history() })
  })
  admin.put('/settings', (req, res) => {
    const settings = settingsSchema.parse(req.body)
    store.transaction(() => {
      if (!store.config().models.some((m) => m.id === settings.defaultModel && m.enabled)) {
        throw new ApiError(400, '请选择已启用的默认模型')
      }
      store.saveSettings(settings)
    })
    res.json({ ok: true })
  })
  admin.put('/models/:id', (req, res) => {
    const item = modelSchema.parse(req.body)
    if (item.id !== req.params.id) throw new ApiError(400, '模型编号与地址不一致')
    store.transaction(() => {
      if (!item.enabled && store.config().settings.defaultModel === item.id) {
        throw new ApiError(409, '请先切换默认模型，再停用此模型')
      }
      store.saveModel(item)
    })
    res.json({ ok: true })
  })
  admin.delete('/models/:id', (req, res) => {
    const key = id.parse(req.params.id)
    store.transaction(() => {
      if (store.config().settings.defaultModel === key)
        throw new ApiError(409, '请先切换默认模型，再删除此模型')
      if (!store.removeModel(key)) throw new ApiError(404, '未找到该模型')
    })
    res.json({ ok: true })
  })
  admin.put('/bookmarks/:id', (req, res) => {
    const item = bookmarkSchema.parse(req.body)
    if (item.id !== req.params.id) throw new ApiError(400, '书签编号与地址不一致')
    store.saveBookmark(item)
    res.json({ ok: true })
  })
  admin.delete('/bookmarks/:id', (req, res) => {
    if (!store.removeBookmark(id.parse(req.params.id))) throw new ApiError(404, '未找到该书签')
    res.json({ ok: true })
  })
  let refreshing = false
  admin.post('/prices/preview', async (_req, res) => {
    if (refreshing) throw new ApiError(409, '正在获取官方定价，请稍后重试')
    const revision = store.revision()
    refreshing = true
    try {
      const data = await loadPrices(store.config().models)
      if (!store.session(res.locals.owner)) throw new ApiError(401, '请重新登录管理后台')
      if (revision !== store.revision()) throw new ApiError(409, '模型已变更，请重新获取价格')
      res.json(store.savePreview(res.locals.owner, revision, data))
    } catch (error) {
      if (error instanceof ApiError) throw error
      throw new ApiError(502, '暂时无法获取官网定价，已保留原价格')
    } finally {
      refreshing = false
    }
  })
  admin.post('/prices/publish', (req, res) => {
    const { previewId, changeIds } = publishSchema.parse(req.body)
    store.transaction(() => {
      const preview = store.preview(res.locals.owner, previewId)
      if (!preview || preview.revision !== store.revision()) {
        throw new ApiError(409, '预览已失效，请重新获取价格')
      }
      const selection = new Set(changeIds)
      const changes = preview.data.changes.filter((change) => selection.has(change.id))
      if (changes.length !== changeIds.length || selection.size !== changeIds.length) {
        throw new ApiError(400, '请选择有效的价格变更')
      }
      const snapshots = updatePrices(store.config().models, changes, preview.data.checkedAt)
      snapshots.forEach(({ after }) => store.saveModel(after))
      store.record({ id: randomUUID(), createdAt: new Date().toISOString(), changes }, snapshots)
      store.removePreview(previewId)
    })
    res.json({ ok: true })
  })
  admin.post('/prices/rollback', (req, res) => {
    const { historyId } = z.strictObject({ historyId: z.uuid() }).parse(req.body)
    store.transaction(() => {
      const entry = store.history().find((row) => row.id === historyId)
      const snapshots = store.snapshots(historyId)
      if (!entry || !snapshots) throw new ApiError(404, '未找到该发布记录')
      const { models } = store.config()
      for (const { before, after } of snapshots) {
        if (
          !isDeepStrictEqual(
            models.find((m) => m.id === after.id),
            after,
          )
        ) {
          throw new ApiError(409, '相关模型已再次修改，无法直接回滚此记录')
        }
        store.saveModel(before)
      }
      const changes = entry.changes.map((change) => ({
        ...change,
        before: change.after,
        after: change.before,
        source: snapshots.find((row) => row.before.id === change.modelId)!.before.source,
      }))
      store.record(
        { id: randomUUID(), createdAt: new Date().toISOString(), rollbackOf: historyId, changes },
        snapshots.map(({ before, after }) => ({ before: after, after: before })),
      )
    })
    res.json({ ok: true })
  })

  app.use('/api', (_req, res) => res.status(404).json({ error: '未找到该接口' }))
  const clientDir = resolve(process.env.CLIENT_DIR || 'dist/client')
  app.use(express.static(clientDir, { index: false, redirect: false }))
  app.get(['/', '/admin', '/admin/{*path}'], (_req, res) => {
    res.set('Cache-Control', 'no-cache').sendFile(resolve(clientDir, 'index.html'))
  })
  const errors: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error)
    if (error instanceof ApiError) {
      res.status(error.status).json({ error: error.message })
    } else if (error instanceof z.ZodError) {
      const message = error.issues[0]?.message
      res.status(400).json({
        error: message && /[\u4e00-\u9fff]/.test(message) ? message : '请检查填写内容、数值范围和必填项',
      })
    } else if ([400, 404, 413, 415].includes(error?.status)) {
      res
        .status(error.status)
        .json({ error: error.status === 413 ? '请求内容过大' : '请求内容有误或资源不存在' })
    } else {
      console.error('服务器处理请求失败', error?.code ?? error?.name)
      res.status(500).json({ error: '服务器暂时不可用，请稍后重试' })
    }
  }
  app.use(errors)
  return app
}
