import { strict as assert } from 'node:assert'
import { randomBytes } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { once } from 'node:events'
import { chromium } from 'playwright'
import { tsImport } from 'tsx/esm/api'

// Run the built SPA against a disposable store. The price fixture exercises
// real preview, publish and rollback handlers without depending on the network.
const { createApp } = await tsImport('../server/app.ts', import.meta.url)
const password = randomBytes(24).toString('base64url')
const app = createApp(
  { dbPath: ':memory:', password, trustProxy: false, secureCookies: false },
  async (models) => {
    const { input, output, cache } = models[0].tiers[0]
    return {
      checkedAt: new Date().toISOString(),
      checked: 1,
      errors: [],
      changes: [
        {
          id: 'test-change',
          modelId: models[0].id,
          tierId: models[0].tiers[0].id,
          source: 'https://example.com/',
          before: { input, output, cache },
          after: { input: 7, output, cache },
        },
      ],
    }
  },
)
const server = app.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = `http://127.0.0.1:${server.address().port}`
const dir = 'test-results/ui'
await mkdir(dir, { recursive: true })
const browser = await chromium.launch()
const context = await browser.newContext({
  locale: 'zh-CN',
  permissions: ['clipboard-read', 'clipboard-write'],
  reducedMotion: 'reduce',
})
const page = await context.newPage()
page.setDefaultTimeout(5000)
const issues = []
page.on('pageerror', (e) => issues.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error') issues.push(m.text())
})
const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' })
const click = (name) => button(name).click()
const field = (name) => page.locator(`[name="${name}"]`)
const cost = async (value, eq) => {
  assert.equal(await page.getByTestId('cost').textContent(), '¥' + value)
  if (eq) assert.equal(await page.getByTestId('equivalent').textContent(), eq)
}
async function geometry(note) {
  const problems = await page.evaluate(() => {
    const root = document.documentElement
    const violations = []
    if (root.scrollWidth > root.clientWidth + 1) violations.push('page overflow')
    for (const el of document.querySelectorAll(
      'button, .panel, .section-head, .metrics, .brand, .actions, dialog[open], .part-labels, .station-value, .presets, .admin-nav, .station, .modal-body, .field, .intro, .top-inner, .stepper',
    )) {
      if (!el.getClientRects().length) continue
      const rect = el.getBoundingClientRect()
      if (rect.left < -1 || rect.right > root.clientWidth + 1 || el.scrollWidth > el.clientWidth + 2)
        violations.push(el.className + ' overflow ' + el.innerText.slice(0, 30))
      if (
        !el.matches(
          '.actions, .metrics, .presets, .top-inner, .part-labels, .section-head, .admin-nav, .stepper',
        )
      )
        continue
      const boxes = Array.from(el.children)
        .map((c) => c.getBoundingClientRect())
        .filter((b) => b.width && b.height)
      for (let i = 0; i < boxes.length; i++)
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i],
            b = boxes[j]
          if (
            Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
          )
            violations.push(el.className + ' collision')
        }
    }
    return violations
  })
  assert.deepEqual(problems, [], note + ': ' + problems.join(', '))
}
const sizes = [320, 375, 390, 430, 768, 1280, 1440, 1920]
const themes = ['琉璃光影', '极简白昼', '温润纸笺', '深夜琉璃']
const resize = (width) =>
  page.setViewportSize({ width, height: width === 320 ? 640 : width < 500 ? 844 : 980 })
async function theme(name) {
  await click('切换主题')
  await click(name)
}
async function sample(view, screens = true) {
  for (const [index, name] of themes.entries()) {
    await theme(name)
    for (const width of sizes) {
      await resize(width)
      await page.evaluate(async () => {
        await document.fonts.ready
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      })
      await geometry(`${view} ${name} ${width}`)
      if (screens) await page.screenshot({ path: `${dir}/${view}-${index}-${width}.png` })
    }
  }
  console.log(`${view} · 4 themes × 8 widths passed`)
}
async function selectModel(name) {
  await click(/^选择模型 /)
  await page.getByLabel('搜索模型').fill(name)
  await click(name)
}
const getPublic = async () => await (await context.request.get(base + '/api/public/config')).json()
try {
  await page.goto(base)
  await cost('0.008880', '0.1306×')
  await sample('calculator')
  await page.reload()
  await cost('0.008880')
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'night')
  await theme(themes[0])
  await resize(375)
  await page.locator('.details').scrollIntoViewIfNeeded()
  await page.screenshot({ path: `${dir}/presets.png` })
  await page.locator('.presets').getByText('100K').click()
  await cost('0.006000', '0.1250×')
  await page.locator('.presets').getByText('200K').click()
  await cost('0.011760', '0.1336×')
  await click('重置')
  await click('自定义')
  await page.getByLabel(/充值成本/).fill('2')
  await click('应用设置')
  await cost('0.017760', '0.2612×')
  await click('100%')
  await cost('0.004080', '0.0600×')
  await page.locator('#hit').fill('101')
  await page.getByRole('alert').waitFor()
  await click('重置')
  await click('复制结果')
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /0\.1306×/)
  await click('自定义')
  await page.getByLabel('输入量', { exact: false }).fill('272.001')
  await click('应用设置')
  await page.locator('.result .warning').waitFor()
  assert.equal(await page.locator('.details tbody tr').count(), 4)
  await click('重置')
  await selectModel('Claude Opus 5.6')
  await click('自定义')
  await page.getByLabel(/缓存写入量/).fill('10000')
  await click('应用设置')
  await cost('0.004740')
  await geometry('Claude')
  await selectModel('DeepSeek V4 Pro')
  const peak = await page.getByTestId('cost').textContent()
  await click('谷时')
  const off = await page.getByTestId('cost').textContent()
  assert.equal(Number(peak.slice(1)), Number(off.slice(1)) * 2)
  await click('重置')
  await click('加入对比')
  await field('name').fill('主站')
  await click('保存到对比')
  await page.getByText('主站', { exact: true }).waitFor()
  await click('添加中转站')
  await field('name').fill('备用站')
  await field('rate').fill('0.06')
  await click('保存到对比')
  await page.locator('.summary').getByText('50.0%').waitFor()
  await click('价格升序')
  assert.match(await page.locator('.station').first().innerText(), /备用站/)
  await click('编辑 备用站')
  await field('name').fill('次站')
  await field('rate').fill('0.01')
  await click('保存到对比')
  await page.reload()
  await page.locator('.station').first().waitFor()
  assert.match(await page.locator('.station').first().innerText(), /次站/)
  await sample('compare', false)
  await resize(390)
  await page.screenshot({ path: `${dir}/compare.png` })
  await click('删除 次站')
  await click('确认删除')
  assert.equal(await page.locator('.station').count(), 1)
  await page.goto(base + '/admin')
  await button('登录').waitFor()
  await geometry('login')
  await field('password').fill(password)
  await click('登录')
  await button('添加模型').waitFor()
  await sample('admin')
  await resize(320)
  await click('添加模型')
  await geometry('model editor')
  await field('provider').fill('测试厂商')
  await field('name').fill('测试模型')
  await field('enabled').check()
  await field('source').fill('https://example.com/prices')
  await field('day').fill('2026-01-02')
  await click('添加档位')
  await page.locator('fieldset input[name$="name"]').last().fill('推理')
  await page.locator('fieldset input[name$="effort"]').last().fill('High')
  await page.locator('fieldset input[name$="input"]').last().fill('4')
  await click('保存更改')
  await button('编辑 测试模型').waitFor()
  assert.equal((await getPublic()).models.at(-1).tiers[1].effort, 'High')
  await click('编辑 测试模型')
  await field('name').fill('已编辑')
  await click('保存更改')
  await click('删除 已编辑')
  await click('确认')
  await button('删除 已编辑').waitFor({ state: 'hidden' })
  await click('中转站书签')
  await click('添加书签')
  await field('name').fill('推荐站')
  await click('保存更改')
  await button('编辑 推荐站').waitFor()
  assert.equal((await getPublic()).bookmarks[0].name, '推荐站')
  await click('编辑 推荐站')
  await field('rate').fill('0.09')
  await click('保存更改')
  await page.getByText(/倍率 0.09×/).waitFor()
  await click('删除 推荐站')
  await click('确认')
  await button('编辑 推荐站').waitFor({ state: 'hidden' })
  await click('网站设置')
  await geometry('site settings')
  await field('presets').fill('100, 120.125, 150')
  await field('announcement').fill('站点公告测试')
  await click('保存更改')
  await button('核验官网定价').waitFor()
  assert.deepEqual((await getPublic()).settings.presets, [100, 120.125, 150])
  await click('核验官网定价')
  await click(/发布选中价格/)
  await click('确认')
  await page.getByText('7 / 0.4 / 40', { exact: false }).first().waitFor()
  assert.equal((await getPublic()).models[0].tiers[0].input, 7)
  await click('发布历史')
  await click('回滚')
  await click('确认')
  await page.getByText(/回滚 1 项/).waitFor()
  assert.equal((await getPublic()).models[0].tiers[0].input, 8)
  for (const [index, name] of themes.entries()) {
    await theme(name)
    await click('修改密码')
    for (const width of sizes) {
      await resize(width)
      await geometry(`password dialog ${name} ${width}`)
      if (width === 320 || width === 1280)
        await page.screenshot({ path: `${dir}/password-${index}-${width}.png` })
    }
    await click('取消')
  }
  await resize(375)
  await click('修改密码')
  const next = randomBytes(18).toString('base64url')
  await field('currentPassword').fill(password)
  await field('newPassword').fill(next)
  await field('confirmPassword').fill(next + 'x')
  await click('保存新密码')
  await page.getByText('两次输入的新密码不一致').waitFor()
  await field('confirmPassword').fill(next)
  await click('保存新密码')
  await button('登录').waitFor()
  assert.equal((await context.request.get(base + '/api/admin/config')).status(), 401)
  assert.equal((await context.request.post(base + '/api/admin/login', { data: { password } })).status(), 401)
  await field('password').fill(next)
  await click('登录')
  await button('修改密码').waitFor()
  await click('退出登录')
  await button('登录').waitFor()
  assert.equal((await context.request.get(base + '/api/admin/config')).status(), 401)
  assert.deepEqual(issues, [])
  console.log(
    'Calculator, clipboard, persistence, station sorting, admin CRUD, publish, rollback, password change (4 themes × 8 widths), logout passed.',
  )
} catch (e) {
  await page.screenshot({ path: `${dir}/failure.png` })
  console.error(
    await page
      .locator('body')
      .innerText()
      .then((s) => s.slice(-540)),
    issues,
  )
  throw e
} finally {
  await browser.close()
  server.close()
  app.locals.close()
}
