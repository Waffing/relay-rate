import Decimal from 'decimal.js'
import type { Tier } from './types'
const D = Decimal.clone({ precision: 48 })
export type Params = {
  rate: number
  hit: number
  exchange: number
  inputK: number
  output: number
  write: number
}
export function calculate(p: Params, t: Tier) {
  const { rate, hit, exchange, inputK, output, write } = p
  if (
    ![rate, hit, exchange, inputK, output, write].every(Number.isFinite) ||
    rate < 0 ||
    rate > 1e6 ||
    exchange <= 0 ||
    exchange > 1e6 ||
    hit < 0 ||
    hit > 100 ||
    inputK < 0 ||
    inputK > 1e6 ||
    output < 0 ||
    output > 1e9 ||
    !Number.isInteger(output) ||
    !Number.isInteger(write) ||
    write < 0
  )
    throw new Error('请检查输入范围，命中率应为 0–100%，充值成本必须大于 0。')
  const tokens = new D(inputK).mul(1000)
  if (!tokens.isInteger()) throw new Error('输入量最多保留三位小数（精确到 1 token）。')
  const cached = tokens.mul(hit).div(100)
  const ordinary = tokens.minus(cached).minus(write)
  if (ordinary.isNegative() && !ordinary.isZero()) throw new Error('缓存写入量不能超过未命中输入量。')
  if (write && t.write == null) throw new Error('当前费率未配置缓存写入单价。')
  const input = ordinary.mul(t.input).div(1e6)
  const cache = cached.mul(t.cache).div(1e6)
  const written = new D(write).mul(t.write ?? 0).div(1e6)
  const out = new D(output).mul(t.output).div(1e6)
  const official = input.plus(cache).plus(out).plus(written)
  const baseline = tokens.mul(t.cache).div(1e6).plus(out)
  const factor = new D(rate).mul(exchange)
  const total = official.mul(factor)
  // The full-cache benchmark always uses 1 CNY per USD credit.
  const equivalent = baseline.isZero() ? null : total.div(baseline)
  const parts = {
    input: input.mul(factor),
    cache: cache.mul(factor),
    output: out.mul(factor),
    write: written.mul(factor),
  }
  const outside = tokens.gt(t.maxInput ?? Infinity) || tokens.lt(t.minInput ?? 0)
  return { total, equivalent, parts, official, baseline, outside }
}
export type Result = ReturnType<typeof calculate>
export const fixed = (v: Decimal | null, digits = 6) =>
  v == null
    ? '无法计算'
    : v.gt(0) && v.lt(new D(10).pow(-digits))
      ? v.toSignificantDigits(4).toFixed()
      : v.toFixed(digits)
export const yuan = (v: Decimal) => '¥' + fixed(v)
export const times = (v: Decimal | null) => (v == null ? '无法计算' : fixed(v, 4) + '×')
