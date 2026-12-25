import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import request from 'supertest'
import type { AdminConfig, Model, Preview, SiteConfig } from '../shared/types'
import { createApp } from './app'

const password = randomBytes(24).toString('hex')
const options = { dbPath: ':memory:', password, trustProxy: false, secureCookies: false }
const prefix = '/api/admin'
const publicPath = '/api/public/config'
const csrfHeader = 'X-CSRF-Token'

async function mockPrices(models: Model[]): Promise<Omit<Preview, 'id'>> {
  const changes = models
    .filter((m) => m.enabled)
    .slice(0, 2)
    .map((model, index) => {
      const { id: tierId, input, cache, output, write } = model.tiers[0]!
      const before = { input, cache, output, write }
      return {
        id: `price-${index}`,
        modelId: model.id,
        tierId,
        before,
        after: { ...before, input: input + 1 },
        source: 'https://example.com/prices',
      }
    })
  return { changes, checkedAt: new Date().toISOString(), checked: changes.length, errors: [] }
}

function setup(t: TestContext, prices = mockPrices) {
  const app = createApp(options, prices)
  t.after(() => app.locals.close())
  return app
}

async function authenticate(app: ReturnType<typeof createApp>, loginPassword = password) {
  const agent = request.agent(app)
  const result = await agent.post(`${prefix}/login`).send({ password: loginPassword }).expect(200)
  const csrf = String(result.body.csrf)
  assert.ok(csrf.length >= 32)
  return {
    agent,
    csrf,
    post: (path: string, data: object = {}) =>
      agent
        .post(prefix + path)
        .set(csrfHeader, csrf)
        .send(data),
    put: (path: string, data: object) =>
      agent
        .put(prefix + path)
        .set(csrfHeader, csrf)
        .send(data),
    remove: (path: string) => agent.delete(prefix + path).set(csrfHeader, csrf),
    config: async (): Promise<AdminConfig> => (await agent.get(`${prefix}/config`).expect(200)).body,
    visible: async (): Promise<SiteConfig> => (await agent.get(publicPath).expect(200)).body,
  }
}

test('health and public settings do not expose admin-only records', async (t) => {
  const app = setup(t)
  await request(app).get('/api/health').expect(200, { ok: true })
  await request(app).get(`${prefix}/config`).expect(401)
  await request(app).get(`${prefix}/session`).expect(200, { authenticated: false, csrf: '' })
  const { body } = await request(app).get(publicPath).expect('Cache-Control', 'no-store').expect(200)
  assert.deepEqual(Object.keys(body).sort(), ['bookmarks', 'models', 'settings'])
  assert.ok(body.models.every((model: Model) => model.enabled))
  assert.ok(body.models.some((model: Model) => model.id === body.settings.defaultModel))
  assert.equal(body.settings.hit, 80)
  assert.equal(body.settings.inputK, 150)
  await request(app).get('/api/invalid').expect(404)
})

test('login enforces origin, JSON, rate limiting, cookie scope and logout', async (t) => {
  assert.throws(() => createApp({ ...options, password: '' }), /ADMIN_PASSWORD/)
  const app = setup(t)
  const login = () => request(app).post(`${prefix}/login`)
  await login().set('Origin', 'https://other.invalid').send({ password }).expect(403)
  await login().type('form').send({ password }).expect(415)
  await login().type('json').send('{').expect(400)
  const { agent, csrf, post } = await authenticate(app)
  await agent.get(`${prefix}/session`).expect(200, { authenticated: true, csrf })
  await agent.post(`${prefix}/logout`).send({}).expect(403)
  await agent.post(`${prefix}/logout`).set(csrfHeader, 'invalid').send({}).expect(403)
  await post('/logout').set('Origin', 'https://other.invalid').expect(403)
  await post('/logout').expect(200)
  await agent.get(`${prefix}/config`).expect(401)
  for (let i = 0; i < 8; i++) await login().send({ password: 'wrong' }).expect(401)
  await login().send({ password }).expect('Retry-After', /^\d+$/).expect(429)
})

test('trusted HTTPS proxy issues host-only secure cookies', async (t) => {
  const app = createApp({ ...options, trustProxy: true, secureCookies: true }, mockPrices)
  t.after(() => app.locals.close())
  const result = await request(app)
    .post(`${prefix}/login`)
    .set('Host', 'example.com')
    .set('Origin', 'https://example.com')
    .set('X-Forwarded-Proto', 'https')
    .send({ password })
    .expect(200)
  const cookie = String(result.headers['set-cookie'])
  for (const token of ['__Host-', 'HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) {
    assert.ok(cookie.includes(token))
  }
  assert.ok(!cookie.includes('Domain='))
})

test('changing the password requires a session, CSRF, the current password and matching new values', async (t) => {
  const app = setup(t)
  const admin = await authenticate(app)
  const next = randomBytes(20).toString('hex')
  const data = { currentPassword: password, newPassword: next, confirmPassword: next }
  await request(app).put(`${prefix}/password`).send(data).expect(401)
  await admin.agent.put(`${prefix}/password`).send(data).expect(403)
  await admin.put('/password', data).set('Origin', 'https://other.invalid').expect(403)
  await admin.put('/password', { ...data, confirmPassword: password }).expect(400)
  for (const value of ['short', ' '.repeat(15), password, 'x'.repeat(1025)]) {
    await admin.put('/password', { ...data, newPassword: value, confirmPassword: value }).expect(400)
  }
  await admin
    .put('/password', { ...data, currentPassword: next + 'x' })
    .expect(400, { error: '当前密码不正确' })
  await admin.config()
  await authenticate(app)
})

test('incorrect current passwords share the sign-in rate limit', async (t) => {
  const app = setup(t)
  const admin = await authenticate(app)
  const next = randomBytes(20).toString('hex')
  const data = { currentPassword: 'wrong', newPassword: next, confirmPassword: next }
  for (let i = 0; i < 8; i++) await admin.put('/password', data).expect(400)
  await admin
    .put('/password', { ...data, currentPassword: password })
    .expect('Retry-After', /^\d+$/)
    .expect(429)
  await request(app).post(`${prefix}/login`).send({ password }).expect(429)
})

test('password changes revoke all sessions and previews, persist across restarts and allow a deliberate reset', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'relay-rate-'))
  const dbPath = join(dir, 'test.sqlite')
  const next = randomBytes(6).toString('hex')
  const reset = randomBytes(20).toString('hex')
  let app = createApp({ ...options, dbPath }, mockPrices)
  t.after(() => {
    app.locals.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const admin = await authenticate(app)
  const other = await authenticate(app)
  const before = await admin.config()
  await other.post('/prices/preview').expect(200)
  const changed = await admin
    .put('/password', { currentPassword: password, newPassword: next, confirmPassword: next })
    .expect(200, { ok: true })
  assert.match(String(changed.headers['set-cookie']), /relay-rate=;/)
  await admin.agent.get(`${prefix}/config`).expect(401)
  await other.agent.get(`${prefix}/config`).expect(401)
  await request(app).post(`${prefix}/login`).send({ password }).expect(401)
  const fresh = await authenticate(app, next)
  assert.deepEqual(await fresh.config(), before)
  app.locals.close()
  const db = new DatabaseSync(dbPath, { readOnly: true })
  try {
    const row = db.prepare('SELECT * FROM admin_password').get()!
    assert.notEqual(row.bootstrap, row.credential)
    for (const value of [password, next]) assert.ok(!JSON.stringify(row).includes(value))
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM previews').get()!.count, 0)
  } finally {
    db.close()
  }
  app = createApp({ ...options, dbPath }, mockPrices)
  await request(app).post(`${prefix}/login`).send({ password }).expect(401)
  assert.deepEqual(await (await authenticate(app, next)).config(), before)
  app.locals.close()
  app = createApp({ ...options, dbPath, password: reset }, mockPrices)
  await request(app).post(`${prefix}/login`).send({ password: next }).expect(401)
  assert.deepEqual(await (await authenticate(app, reset)).config(), before)
})

test('settings, model and bookmark CRUD validate data and protect the default model', async (t) => {
  const admin = await authenticate(setup(t))
  const { models, settings } = await admin.config()
  const model = models.find((m) => m.id === settings.defaultModel)!
  await admin.remove(`/models/${model.id}`).expect(409)
  await admin.put(`/models/${model.id}`, { ...model, enabled: false }).expect(409)
  await admin.put('/settings', { ...settings, exchange: 0 }).expect(400)
  await admin.put('/settings', { ...settings, presets: [1.0001] }).expect(400)
  await admin.put('/settings', { ...settings, inputK: 1.0001 }).expect(400)
  await admin.put('/settings', { ...settings, presets: [100, 100] }).expect(400)
  const custom = { ...model, id: 'm-test', name: '临时模型', enabled: false, sort: -1 }
  const route = `/models/${custom.id}`
  await admin.put(route, { ...custom, source: 'javascript:alert(1)' }).expect(400)
  await admin.put(route, { ...custom, tiers: [model.tiers[0], model.tiers[0]] }).expect(400)
  await admin.put(route, { ...custom, tiers: [{ ...model.tiers[0], input: -1 }] }).expect(400)
  await admin.put(route, custom).expect(200)
  assert.ok(!(await admin.visible()).models.some((m) => m.id === custom.id))
  await admin.put('/settings', { ...settings, defaultModel: custom.id }).expect(400)
  await admin.put(route, { ...custom, enabled: true }).expect(200)
  assert.equal((await admin.visible()).models[0]!.id, custom.id)
  await admin.remove(route).expect(200)
  await admin.remove(route).expect(404)
  const bookmark = {
    id: 'test-bookmark',
    name: '测试站',
    hit: 90,
    exchange: 2,
    rate: 0.02,
    enabled: true,
    sort: -1,
  }
  const path = `/bookmarks/${bookmark.id}`
  await admin.put(path, { ...bookmark, hit: 101 }).expect(400)
  await admin.put(path, bookmark).expect(200)
  await admin.put('/settings', { ...settings, showBookmarks: true }).expect(200)
  assert.deepEqual((await admin.visible()).bookmarks[0], bookmark)
  await admin.put(path, { ...bookmark, enabled: false }).expect(200)
  assert.ok(!(await admin.visible()).bookmarks.some((b) => b.id === bookmark.id))
  await admin.put('/settings', { ...settings, showBookmarks: false }).expect(200)
  assert.deepEqual((await admin.visible()).bookmarks, [])
  await admin.remove(path).expect(200)
})

test('a preview belongs to its session, publishes only selected prices once and records reversible history', async (t) => {
  const app = setup(t)
  const admin = await authenticate(app)
  const other = await authenticate(app)
  const before = await admin.config()
  const preview: Preview = (await admin.post('/prices/preview').expect(200)).body
  assert.equal(preview.changes.length, 2)
  assert.deepEqual(await admin.config(), before)
  const first = preview.changes[0]!
  const payload = { previewId: preview.id, changeIds: [first.id] }
  await other.post('/prices/publish', payload).expect(409)
  await admin.post('/prices/publish', { ...payload, changeIds: ['invalid'] }).expect(400)
  await admin.post('/prices/publish', { ...payload, changes: [] }).expect(400)
  await admin.post('/prices/publish', payload).expect(200)
  await admin.post('/prices/publish', payload).expect(409)
  const after = await admin.config()
  assert.equal(after.history.length, 1)
  assert.deepEqual(after.history[0]!.changes, [first])
  const changed = after.models.find((m) => m.id === first.modelId)!
  assert.equal(changed.tiers.find((tier) => tier.id === first.tierId)!.input, first.after.input)
  assert.deepEqual(
    after.models.filter((m) => m.id !== first.modelId),
    before.models.filter((m) => m.id !== first.modelId),
  )
  const historyId = after.history[0]!.id
  await admin.post('/prices/rollback', { historyId }).expect(200)
  const restored = await admin.config()
  assert.deepEqual(restored.models, before.models)
  assert.equal(restored.history[0]!.rollbackOf, historyId)
  await admin.post('/prices/rollback', { historyId }).expect(409)
})

test('stale preview or rollback cannot overwrite later model edits', async (t) => {
  const admin = await authenticate(setup(t))
  const preview = async () => {
    const { body } = await admin.post('/prices/preview').expect(200)
    return { previewId: body.id, changeIds: body.changes.map((change: { id: string }) => change.id) }
  }
  const pending = await preview()
  const item = (await admin.config()).models.find((m) => m.enabled)!
  await admin.put(`/models/${item.id}`, { ...item, note: '更新说明' }).expect(200)
  await admin.post('/prices/publish', pending).expect(409)
  await admin.post('/prices/publish', await preview()).expect(200)
  const current = await admin.config()
  const secondId = current.history[0]!.changes[1]!.modelId
  const second = current.models.find((m) => m.id === secondId)!
  await admin.put(`/models/${second.id}`, { ...second, name: '已编辑' }).expect(200)
  const expected = await admin.config()
  await admin.post('/prices/rollback', { historyId: current.history[0]!.id }).expect(409)
  assert.deepEqual(await admin.config(), expected)
})

test('failed official lookup leaves the catalog unchanged', async (t) => {
  const admin = await authenticate(
    setup(t, async () => {
      throw new Error('lookup unavailable')
    }),
  )
  const before = await admin.config()
  await admin.post('/prices/preview').expect(502)
  assert.deepEqual(await admin.config(), before)
})

test('SQLite persists data across restarts and rotating the password invalidates old sessions', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'relay-rate-'))
  const dbPath = join(dir, 'test.sqlite')
  const app = createApp({ ...options, dbPath }, mockPrices)
  const login = await request(app).post(`${prefix}/login`).send({ password }).expect(200)
  const cookie = String(login.headers['set-cookie']).split(';')[0]!
  const { body } = await request(app).get(publicPath).expect(200)
  await request(app)
    .put(`${prefix}/settings`)
    .set('Cookie', cookie)
    .set(csrfHeader, login.body.csrf)
    .send({ ...body.settings, title: '更新后的网站' })
    .expect(200)
  app.locals.close()
  const restarted = createApp({ ...options, dbPath, password: randomBytes(24).toString('hex') }, mockPrices)
  t.after(() => {
    restarted.locals.close()
    rmSync(dir, { recursive: true, force: true })
  })
  assert.equal((await request(restarted).get(publicPath).expect(200)).body.settings.title, '更新后的网站')
  await request(restarted).get(`${prefix}/config`).set('Cookie', cookie).expect(401)
})
