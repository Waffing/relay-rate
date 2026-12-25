import { sources, seedConfig } from '../shared/seed'
import type { Prices, Model, Preview, Tier } from '../shared/types'

const urls: Record<string, string> = {
  'gpt-6.3-astra': sources.openai,
  'gpt-6.2-sol': sources.openai,
  'gpt-6.2-astra': sources.gpt62,
  'claude-opus-5-6': sources.claude,
  'claude-opus-5-5': sources.claude,
  'deepseek-flash': sources.deepseek,
  'deepseek-v4-pro': sources.deepseek,
}
async function readOfficial(url: string) {
  const response = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(14000),
    headers: { 'Accept-Language': 'en-US,en;q=0.9' },
  })
  if (!response.ok || !response.body) throw new Error(`官网返回 HTTP ${response.status}`)
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > 5 * 1024 * 1024) throw new Error('页面内容超出限制')
    chunks.push(Buffer.from(chunk))
  }
  return Buffer.concat(chunks).toString('utf8')
}
export function normalize(html: string) {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/\\+[nr]|&nbsp;|\u00a0/g, ' ')
    .replace(/\\/g, '')
    .replace(/[‑–]/g, '-')
    .replace(/\s+/g, ' ')
}
function priceGroup(match: RegExpMatchArray | null): number[] {
  const values = match?.slice(1).map(Number)
  if (!values || values.some((n) => !Number.isFinite(n) || n <= 0 || n > 1e6))
    throw new Error('未识别到完整单价')
  return values
}
export function parsePrices(text: string, id: string, tierId: string): Prices {
  if (id.startsWith('claude-')) {
    const version = id === 'claude-opus-5-6' ? '5\\.6' : '5\\.5'
    const [cache, write, input, output] = priceGroup(
      text.match(
        new RegExp(
          `Opus ${version} (?:[^$]{0,130})Prompt caching Read \\$([\\d.]+) / MTok Write \\$([\\d.]+) / MTok Input \\$([\\d.]+) / MTok Output \\$([\\d.]+) / MTok`,
          'i',
        ),
      ),
    )
    return { input, cache, output, write }
  }
  if (id.startsWith('deepseek-')) {
    if (!/MODEL deepseek-flash (?:\(1\) )?deepseek-v4-pro BASE URL/i.test(text))
      throw new Error('官网模型顺序已变化')
    const symbol = id === 'deepseek-flash' ? 0 : 1
    const col = symbol + (tierId === 'peak' ? 2 : 0)
    const row = (heading: string) =>
      priceGroup(
        text.match(
          new RegExp(
            `1M ${heading} OFF-PEAK \\$([\\d.]+) \\$([\\d.]+) PEAK \\$([\\d.]+) \\$([\\d.]+)(?= )`,
            'i',
          ),
        ),
      )[col]
    return {
      input: row('INPUT TOKENS \\(CACHE MISS\\)'),
      cache: row('INPUT TOKENS \\(CACHE HIT\\)'),
      output: row('OUTPUT TOKENS'),
    }
  }
  const model = id === 'gpt-6.3-astra' ? 'GPT-6\\.3 Astra' : 'GPT-6\\.2 Sol'
  const match =
    id === 'gpt-6.2-astra'
      ? text.match(
          /GPT-6\.2 Astra costs .{0,420}?Standard API rates per million tokens are \$([\d.]+) for input, \$([\d.]+) for cached input, and \$([\d.]+) for output/i,
        )
      : text.match(
          new RegExp(
            `"children":"${model}".{0,950}?"descriptions":\\[\\{"current":"Input: *\\$([\\d.]+) / 1M tokens Cached input: *\\$([\\d.]+) / 1M tokens Output: *\\$([\\d.]+) / 1M tokens`,
            'i',
          ),
        )
  const [input, cache, output] = priceGroup(match)
  return { input, cache, output }
}
function prices({ input, cache, output, write }: Tier): Prices {
  return write === undefined ? { input, cache, output } : { input, cache, output, write }
}
export async function fetchPrices(models: Model[], read = readOfficial): Promise<Omit<Preview, 'id'>> {
  const result: Omit<Preview, 'id'> = {
    changes: [],
    errors: [],
    checkedAt: new Date().toISOString(),
    checked: 0,
  }
  const tasks = new Map<string, Promise<string>>()
  await Promise.all(
    models.map(async (model) => {
      const reference = seedConfig.models.find((m) => m.id === model.id)
      if (!reference || !Object.hasOwn(urls, model.id) || !model.enabled) return
      const source = urls[model.id]
      if (!tasks.has(source)) tasks.set(source, read(source).then(normalize))
      try {
        const page = await tasks.get(source)!
        for (const tier of model.tiers) {
          if (!reference.tiers.some((t) => t.id === tier.id && t.period === tier.period) || tier.effort)
            continue
          const after = parsePrices(page, model.id, tier.id)
          const before = prices(tier)
          result.checked++
          if (JSON.stringify(before) !== JSON.stringify(after))
            result.changes.push({
              id: `${model.id}/${tier.id}`,
              modelId: model.id,
              tierId: tier.id,
              before,
              after,
              source,
            })
        }
      } catch (error) {
        const reason =
          error instanceof Error && error.name === 'TimeoutError'
            ? '访问超时'
            : error instanceof Error && /^(官网|未识别|页面内容)/.test(error.message)
              ? error.message
              : '无法连接到定价页'
        result.errors.push(`${model.name} 核验失败，${reason}。已保留原价。`)
      }
    }),
  )
  return result
}
