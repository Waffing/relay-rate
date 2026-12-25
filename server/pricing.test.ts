import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fetchPrices, normalize, parsePrices } from './pricing'
import { seedConfig } from '../shared/seed'
const priceText =
  'Opus 5.6 Prompt caching Read $0.20 / MTok Write $5 / MTok Input $4 / MTok Output $20 / MTok'
test('price parsing requires all fields and named model', () => {
  assert.deepEqual(parsePrices(normalize(priceText), 'claude-opus-5-6', 'standard'), {
    cache: 0.2,
    write: 5,
    input: 4,
    output: 20,
  })
  assert.throws(() => parsePrices(priceText, 'claude-opus-5-5', 'standard'))
  assert.throws(() => parsePrices(priceText.slice(0, -14), 'claude-opus-5-6', 'standard'))
})
test('fetch deduplicates, isolates unavailable sources, previews changes without mutating seed', async () => {
  let requests = 0
  const preview = await fetchPrices(seedConfig.models, async (url) => {
    requests++
    if (!url.includes('claude.com')) throw Error('offline')
    return priceText.replace('$4 ', '$6 ')
  })
  assert.equal(requests, 4)
  assert.equal(preview.checked, 1)
  assert.equal(preview.changes[0].after.input, 6)
  assert.equal(preview.errors.length, 6)
  assert.equal(seedConfig.models[3].tiers[0].input, 4)
})
test('DeepSeek provider order and peak periods must match the comparison table', () => {
  const page =
    'MODEL deepseek-flash (1) deepseek-v4-pro BASE URL https://api.deepseek.com 1M INPUT TOKENS (CACHE MISS) OFF-PEAK $0.15 $0.66 PEAK $0.30 $1.32 1M INPUT TOKENS (CACHE HIT) OFF-PEAK $0.003 $0.022 PEAK $0.006 $0.044 1M OUTPUT TOKENS OFF-PEAK $0.60 $1.98 PEAK $1.20 $3.96 END'
  assert.deepEqual(parsePrices(page, 'deepseek-v4-pro', 'peak'), { input: 1.32, cache: 0.044, output: 3.96 })
  assert.deepEqual(parsePrices(page, 'deepseek-flash', 'offpeak'), { input: 0.15, cache: 0.003, output: 0.6 })
  assert.throws(() => parsePrices(page.replace('deepseek-flash', 'other'), 'deepseek-flash', 'peak'))
})
test('OpenAI standard rates are scoped to model and price group', () => {
  const card =
    '"children":"GPT-6.3 Astra","descriptions":[{"current":"Input: $8 / 1M tokens Cached input: $0.40 / 1M tokens Output: $40 / 1M tokens"}]'
  assert.deepEqual(parsePrices(card, 'gpt-6.3-astra', 'standard'), { input: 8, cache: 0.4, output: 40 })
  assert.throws(() => parsePrices(card, 'gpt-6.2-sol', 'standard'))
  assert.throws(() => parsePrices(card.replace('Cached input', 'Write'), 'gpt-6.3-astra', 'standard'))
})
