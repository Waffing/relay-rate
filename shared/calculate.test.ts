import { test } from 'node:test'
import assert from 'node:assert/strict'
import { seedConfig } from './seed'
import { calculate, fixed } from './calculate'
const p = { ...seedConfig.settings, write: 0 }
const tier = seedConfig.models[0].tiers[0]
for (const [k, cost, eq] of [
  [100, '0.006000', '0.1250'],
  [150, '0.008880', '0.1306'],
  [200, '0.011760', '0.1336'],
] as const) {
  test(`${k}k preset`, () => {
    const r = calculate({ ...p, inputK: k }, tier)
    assert.equal(fixed(r.total), cost)
    assert.equal(fixed(r.equivalent, 4), eq)
    assert.ok(
      Object.values(r.parts)
        .reduce((a, b) => a.plus(b))
        .eq(r.total),
    )
  })
}
test('Recharge cost scales price and equivalent, fixed full-cache benchmark', () => {
  const r = calculate({ ...p, exchange: 2 }, tier)
  assert.equal(fixed(r.total), '0.017760')
  assert.equal(fixed(r.equivalent, 4), '0.2612')
  assert.equal(fixed(calculate({ ...p, hit: 100, exchange: 2 }, tier).equivalent, 4), '0.0600')
  assert.equal(calculate({ ...p, hit: 0 }, tier).official.toString(), '1.208')
  assert.equal(calculate({ ...p, inputK: 0, output: 0 }, tier).equivalent, null)
})
test('Write replaces regular input, cannot exceed missed tokens', () => {
  const t = seedConfig.models[3].tiers[0]
  assert.equal(fixed(calculate({ ...p, write: 10000 }, t).total), '0.004740')
  assert.throws(() => calculate({ ...p, write: 30001 }, t))
  assert.throws(() => calculate({ ...p, write: 1 }, tier))
})
test('Rates, decimal precision and out-of-range guard', () => {
  const [peak, off] = seedConfig.models[5].tiers
  assert.ok(calculate(p, peak).total.eq(calculate(p, off).total.mul(2)))
  assert.ok(calculate({ ...p, inputK: 272 }, tier).outside)
  assert.equal(fixed(calculate({ ...p, rate: 0 }, tier).total), '0.000000')
  for (const entry of [{ hit: 101 }, { exchange: 0 }, { output: 1.1 }, { inputK: 0.0001 }, { rate: NaN }])
    assert.throws(() => calculate({ ...p, ...entry }, tier))
})
