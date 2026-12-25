import type { Model, SiteConfig, Tier } from './types'

export const sources = {
  openai: 'https://openai.com/business/pricing/#api',
  astra: 'https://openai.com/index/introducing-gpt-6-3-astra/',
  gpt62: 'https://openai.com/index/introducing-gpt-6-2-astra-sol/',
  claude: 'https://claude.com/pricing',
  deepseek: 'https://api-docs.deepseek.com/quick_start/pricing/',
  retired: 'https://api-docs.deepseek.com/news/news260424/',
}
const verifiedAt = '2026-12-25T05:20:45.479Z'
const base = (input: number, cache: number, output: number, extra: Partial<Tier> = {}): Tier => ({
  id: 'standard',
  name: '标准',
  input,
  cache,
  output,
  ...extra,
})
const openai = (id: string, name: string, sort: number, source: string, sol = false): Model => ({
  id,
  name,
  sort,
  provider: 'OpenAI',
  enabled: true,
  verifiedAt,
  source,
  note: '标准处理费率适用于 272K 以下的上下文。输出量请计入付费推理 tokens。',
  tiers: [base(sol ? 2 : 8, sol ? 0.1 : 0.4, sol ? 10 : 40, { maxInput: 271999 })],
})
const claude = (version: string, sort: number): Model => ({
  id: `claude-opus-${version.replace('.', '-')}`,
  name: `Claude Opus ${version}`,
  provider: 'Anthropic',
  sort,
  enabled: true,
  verifiedAt,
  source: sources.claude,
  note: '按标准模式计费。可选填 5 分钟缓存写入量，写入量从普通输入中扣除。',
  tiers: [base(4, 0.2, 20, { write: 5, maxInput: 1000000 })],
})
const deepseek = (pro: boolean): Model => ({
  id: pro ? 'deepseek-v4-pro' : 'deepseek-flash',
  name: pro ? 'DeepSeek V4 Pro' : 'DeepSeek V4.1 Flash',
  provider: 'DeepSeek',
  sort: pro ? 70 : 60,
  enabled: true,
  verifiedAt,
  source: sources.deepseek,
  note: '北京时间周一至周五 09:00–12:00、14:00–18:00 为峰时，中国法定节假日除外。其他时间为谷时。默认按峰时估算。',
  tiers: [
    base(pro ? 1.32 : 0.3, pro ? 0.044 : 0.006, pro ? 3.96 : 1.2, {
      id: 'peak',
      period: 'peak',
      name: '峰时',
      maxInput: 1000000,
    }),
    base(pro ? 0.66 : 0.15, pro ? 0.022 : 0.003, pro ? 1.98 : 0.6, {
      id: 'offpeak',
      period: 'offpeak',
      name: '谷时',
      maxInput: 1000000,
    }),
  ],
})
const legacy = (r1: boolean): Model => ({
  id: r1 ? 'deepseek-reasoner' : 'deepseek-chat',
  name: r1 ? 'DeepSeek R1 · deepseek-reasoner' : 'DeepSeek V3 · deepseek-chat',
  provider: 'DeepSeek',
  enabled: false,
  sort: r1 ? 90 : 80,
  source: sources.retired,
  verifiedAt: '',
  tiers: [],
  note: '历史接口已停用。启用前请录入适用的历史费率、价格来源和核验日期。',
})
export const seedConfig: SiteConfig = {
  settings: {
    title: '中转站实际价格倍率检测网',
    subtitle: '输入中转倍率和缓存命中率，换算单次费用与满缓等效倍率。',
    announcement: '',
    defaultModel: 'gpt-6.3-astra',
    rate: 0.03,
    hit: 80,
    exchange: 1,
    inputK: 150,
    output: 200,
    presets: [100, 150, 200],
    showBookmarks: true,
  },
  models: [
    openai('gpt-6.3-astra', 'GPT-6.3 Astra', 10, sources.astra),
    openai('gpt-6.2-astra', 'GPT-6.2 Astra', 20, sources.gpt62),
    openai('gpt-6.2-sol', 'GPT-6.2 Sol', 30, sources.gpt62, true),
    claude('5.6', 40),
    claude('5.5', 50),
    deepseek(false),
    deepseek(true),
    legacy(false),
    legacy(true),
  ],
  bookmarks: [],
}
