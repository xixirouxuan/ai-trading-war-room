import type {
  ActionableInsight,
  BiasType,
  BollingerPoint,
  Candle,
  CapitalFlowSnapshot,
  ElliottWaveResult,
  FibRetracement,
  FvgZone,
  HarmonicPattern,
  HarmonicPoint,
  KeyLevel,
  MacdPoint,
  MacroTrend,
  ResonanceFactor,
  ResonanceResult,
  SeriesPoint,
  SwingPoint,
  Timeframe,
  VolumeSpike,
  WyckoffSignal,
} from '../types'

export const DEFAULT_SYMBOLS: string[] = ['BTCUSDT', 'ETHUSDT', 'SUIUSDT', 'SOLUSDT']

export const TIMEFRAMES: Timeframe[] = ['15m', '1h', '4h', '1d', '1w', '1M']

export const TIMEFRAME_SECONDS: Record<Timeframe, number> = {
  '15m': 900,
  '1h': 3600,
  '4h': 14400,
  '1d': 86400,
  '1w': 604800,
  '1M': 2592000,
}

export const DEFAULT_KEY_LEVELS: Record<string, KeyLevel[]> = {
  BTCUSDT: [
    { id: 'btc-58097', price: 58097, label: '關鍵支撐' },
    { id: 'btc-53043', price: 53043, label: '強防守位' },
  ],
  ETHUSDT: [
    { id: 'eth-2800', price: 2800, label: '關鍵壓力' },
    { id: 'eth-2450', price: 2450, label: '關鍵支撐' },
  ],
  SUIUSDT: [
    { id: 'sui-210', price: 2.1, label: '關鍵壓力' },
    { id: 'sui-165', price: 1.65, label: '關鍵支撐' },
  ],
  SOLUSDT: [
    { id: 'sol-165', price: 165, label: '關鍵壓力' },
    { id: 'sol-132', price: 132, label: '關鍵支撐' },
  ],
}

export function getPrecisionForPrice(price: number): number {
  const abs = Math.abs(price)
  if (!Number.isFinite(abs) || abs === 0) return 2
  if (abs < 0.01) return 6
  if (abs < 1) return 4
  if (abs < 100) return 3
  return 2
}

export function formatPrice(value: number | null | undefined, refPrice?: number): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  const precision = getPrecisionForPrice(refPrice ?? value)
  return value.toLocaleString('en-US', {
    minimumFractionDigits: precision,
    maximumFractionDigits: precision,
  })
}

export function formatVolume(vol: number | null | undefined): string {
  if (vol === null || vol === undefined || !Number.isFinite(vol)) return '—'
  if (vol >= 1_000_000_000) return `${(vol / 1_000_000_000).toFixed(2)}B`
  if (vol >= 1_000_000) return `${(vol / 1_000_000).toFixed(2)}M`
  if (vol >= 1_000) return `${(vol / 1_000).toFixed(2)}K`
  return vol.toFixed(2)
}

export function formatUsdtFlow(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—'
  const sign = val > 0 ? '+' : val < 0 ? '-' : ''
  const abs = Math.abs(val)
  if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`
  return `${sign}$${abs.toFixed(0)}`
}

export function formatTaipeiDate(unixSec: number, withTime = false): string {
  const d = new Date((unixSec + 8 * 3600) * 1000)
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  if (!withTime) return `${y}-${m}-${day}`
  const hh = String(d.getUTCHours()).padStart(2, '0')
  const mm = String(d.getUTCMinutes()).padStart(2, '0')
  return `${y}-${m}-${day} ${hh}:${mm}`
}

export function formatTaipeiYearMonth(unixSec: number): string {
  const d = new Date((unixSec + 8 * 3600) * 1000)
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  return `${y}-${m}`
}

export function calculateEMA(candles: Candle[], period: number): SeriesPoint[] {
  if (candles.length < period) return []
  const k = 2 / (period + 1)
  const result: SeriesPoint[] = []

  let sum = 0
  for (let i = 0; i < period; i++) {
    sum += candles[i].close
  }
  let ema = sum / period
  if (Number.isFinite(ema)) {
    result.push({ time: candles[period - 1].time, value: ema })
  }

  for (let i = period; i < candles.length; i++) {
    ema = candles[i].close * k + ema * (1 - k)
    if (Number.isFinite(ema)) {
      result.push({ time: candles[i].time, value: ema })
    }
  }
  return result
}

export function calculateVolumeSMA(candles: Candle[], period = 20): SeriesPoint[] {
  if (candles.length < period) return []
  const result: SeriesPoint[] = []
  let sum = 0

  for (let i = 0; i < candles.length; i++) {
    sum += candles[i].volume
    if (i >= period) {
      sum -= candles[i - period].volume
    }
    if (i >= period - 1) {
      const avg = sum / period
      if (Number.isFinite(avg)) {
        result.push({ time: candles[i].time, value: avg })
      }
    }
  }
  return result
}

export function calculateATR(candles: Candle[], period = 14): SeriesPoint[] {
  if (candles.length <= period) return []
  const trs: number[] = []
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i]
    const prevClose = candles[i - 1].close
    const tr = Math.max(
      c.high - c.low,
      Math.abs(c.high - prevClose),
      Math.abs(c.low - prevClose)
    )
    trs.push(tr)
  }

  let atr = trs.slice(0, period).reduce((a, b) => a + b, 0) / period
  const result: SeriesPoint[] = []
  if (Number.isFinite(atr)) {
    result.push({ time: candles[period].time, value: atr })
  }

  for (let i = period; i < trs.length; i++) {
    atr = (atr * (period - 1) + trs[i]) / period
    if (Number.isFinite(atr)) {
      result.push({ time: candles[i + 1].time, value: atr })
    }
  }
  return result
}

export function calculateRSISeries(candles: Candle[], period = 14): SeriesPoint[] {
  if (candles.length <= period) return []
  let gains = 0
  let losses = 0

  for (let i = 1; i <= period; i++) {
    const diff = candles[i].close - candles[i - 1].close
    if (diff >= 0) gains += diff
    else losses += Math.abs(diff)
  }

  let avgGain = gains / period
  let avgLoss = losses / period
  const result: SeriesPoint[] = []

  const firstRsi = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss)
  if (Number.isFinite(firstRsi)) {
    result.push({ time: candles[period].time, value: firstRsi })
  }

  for (let i = period + 1; i < candles.length; i++) {
    const diff = candles[i].close - candles[i - 1].close
    const gain = diff > 0 ? diff : 0
    const loss = diff < 0 ? Math.abs(diff) : 0
    avgGain = (avgGain * (period - 1) + gain) / period
    avgLoss = (avgLoss * (period - 1) + loss) / period
    const rsi = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss)
    if (Number.isFinite(rsi)) {
      result.push({ time: candles[i].time, value: rsi })
    }
  }
  return result
}

export function calculateMACDSeries(
  candles: Candle[],
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9
): MacdPoint[] {
  if (candles.length < slowPeriod + signalPeriod) return []
  const fastEma = calculateEMA(candles, fastPeriod)
  const slowEma = calculateEMA(candles, slowPeriod)

  const fastMap = new Map<number, number>()
  for (const p of fastEma) fastMap.set(p.time, p.value)

  const macdLine: SeriesPoint[] = []
  for (const s of slowEma) {
    const f = fastMap.get(s.time)
    if (f !== undefined && Number.isFinite(f - s.value)) {
      macdLine.push({ time: s.time, value: f - s.value })
    }
  }

  if (macdLine.length < signalPeriod) return []

  const k = 2 / (signalPeriod + 1)
  let signal =
    macdLine.slice(0, signalPeriod).reduce((acc, p) => acc + p.value, 0) / signalPeriod

  const result: MacdPoint[] = []
  for (let i = signalPeriod - 1; i < macdLine.length; i++) {
    if (i > signalPeriod - 1) {
      signal = macdLine[i].value * k + signal * (1 - k)
    }
    const macd = macdLine[i].value
    const histogram = macd - signal
    if (Number.isFinite(macd) && Number.isFinite(signal) && Number.isFinite(histogram)) {
      result.push({
        time: macdLine[i].time,
        macd,
        signal,
        histogram,
      })
    }
  }
  return result
}

export function evaluateDailyMacroTrend(dailyCandles: Candle[]): {
  trend: MacroTrend
  detail: string
} {
  if (dailyCandles.length < 25) {
    return { trend: 'neutral', detail: '日線樣本不足，暫以中性看待' }
  }
  const ema20 = calculateEMA(dailyCandles, 20)
  const ema50 = calculateEMA(dailyCandles, 50)
  const lastClose = dailyCandles[dailyCandles.length - 1].close
  const e20 = ema20[ema20.length - 1]?.value
  const e50 = ema50[ema50.length - 1]?.value

  if (e20 !== undefined && e50 !== undefined) {
    if (lastClose > e20 && e20 > e50) {
      return { trend: 'bullish', detail: '日線多頭排列 (Price > 1D EMA20 > EMA50)' }
    }
    if (lastClose < e20 && e20 < e50) {
      return { trend: 'bearish', detail: '日線空頭排列 (Price < 1D EMA20 < EMA50)' }
    }
  } else if (e20 !== undefined) {
    if (lastClose > e20 * 1.005) {
      return { trend: 'bullish', detail: '日線站穩 1D EMA20 上方' }
    }
    if (lastClose < e20 * 0.995) {
      return { trend: 'bearish', detail: '日線承壓於 1D EMA20 下方' }
    }
  }
  return { trend: 'neutral', detail: '日線處於均線震盪整理區' }
}

export function detectUnmitigatedFVGs(candles: Candle[], lookback = 60): FvgZone[] {
  if (candles.length < 3) return []
  const startIdx = Math.max(2, candles.length - lookback)
  const fvgs: FvgZone[] = []

  for (let i = startIdx; i < candles.length; i++) {
    const cPrev2 = candles[i - 2]
    const cCurr = candles[i]

    if (cCurr.low > cPrev2.high) {
      const bottom = cPrev2.high
      const top = cCurr.low
      if ((top - bottom) / bottom >= 0.0005) {
        let mitigated = false
        for (let j = i + 1; j < candles.length; j++) {
          if (candles[j].low <= bottom) {
            mitigated = true
            break
          }
        }
        if (!mitigated) {
          fvgs.push({
            id: `bull-${cCurr.time}`,
            type: 'bullish',
            top,
            bottom,
            time: cCurr.time,
            barIndex: i,
          })
        }
      }
    }

    if (cCurr.high < cPrev2.low) {
      const top = cPrev2.low
      const bottom = cCurr.high
      if ((top - bottom) / top >= 0.0005) {
        let mitigated = false
        for (let j = i + 1; j < candles.length; j++) {
          if (candles[j].high >= top) {
            mitigated = true
            break
          }
        }
        if (!mitigated) {
          fvgs.push({
            id: `bear-${cCurr.time}`,
            type: 'bearish',
            top,
            bottom,
            time: cCurr.time,
            barIndex: i,
          })
        }
      }
    }
  }
  return fvgs
}

export function calculateFib618(candles: Candle[], lookback = 100): FibRetracement | null {
  if (candles.length < 10) return null
  const slice = candles.slice(-lookback)
  let swingHigh = -Infinity
  let swingLow = Infinity
  let highIdx = 0
  let lowIdx = 0

  for (let i = 0; i < slice.length; i++) {
    if (slice[i].high > swingHigh) {
      swingHigh = slice[i].high
      highIdx = i
    }
    if (slice[i].low < swingLow) {
      swingLow = slice[i].low
      lowIdx = i
    }
  }

  if (swingHigh <= swingLow) return null
  const range = swingHigh - swingLow
  const direction: 'up' | 'down' = lowIdx < highIdx ? 'up' : 'down'
  const level618 = direction === 'up' ? swingHigh - range * 0.618 : swingLow + range * 0.618

  return {
    swingHigh,
    swingLow,
    level618,
    direction,
    highTime: slice[highIdx].time,
    lowTime: slice[lowIdx].time,
  }
}

export function detectVolumeSpikes(candles: Candle[], period = 20, threshold = 2.0): VolumeSpike[] {
  const spikes: VolumeSpike[] = []
  if (candles.length <= period) return spikes

  for (let i = period; i < candles.length; i++) {
    let sum = 0
    for (let j = i - period; j < i; j++) {
      sum += candles[j].volume
    }
    const avg = sum / period
    if (avg > 0) {
      const mult = candles[i].volume / avg
      if (mult >= threshold) {
        spikes.push({
          time: candles[i].time,
          multiple: mult,
          isBullish: candles[i].close >= candles[i].open,
        })
      }
    }
  }
  return spikes
}

/**
 * Compute Bollinger Bands (20, 2) matching TradingView ta.bb(close, 20, 2)
 * Uses population standard deviation and flags Squeeze when bandwidth is in the bottom 20% of the last 60 bars.
 */
export function calculateBollingerBands(
  candles: Candle[],
  period = 20,
  mult = 2
): BollingerPoint[] {
  if (candles.length < period) return []
  const raw: Array<Omit<BollingerPoint, 'isSqueeze'>> = []

  for (let i = period - 1; i < candles.length; i++) {
    let sum = 0
    for (let j = i - period + 1; j <= i; j++) {
      sum += candles[j].close
    }
    const middle = sum / period
    let sqDiffSum = 0
    for (let j = i - period + 1; j <= i; j++) {
      const diff = candles[j].close - middle
      sqDiffSum += diff * diff
    }
    const std = Math.sqrt(sqDiffSum / period)
    const upper = middle + mult * std
    const lower = Math.max(0, middle - mult * std)
    const width = upper - lower
    const bandwidthPct = middle > 0 ? (width / middle) * 100 : 0
    const percentB = width > 0 ? (candles[i].close - lower) / width : 0.5

    if (Number.isFinite(upper) && Number.isFinite(middle) && Number.isFinite(lower)) {
      raw.push({
        time: candles[i].time,
        upper,
        middle,
        lower,
        bandwidthPct,
        percentB,
      })
    }
  }

  return raw.map((pt, idx) => {
    const start = Math.max(0, idx - 59)
    const windowBw = raw.slice(start, idx + 1).map((x) => x.bandwidthPct).sort((a, b) => a - b)
    const p20Threshold = windowBw[Math.floor(windowBw.length * 0.2)] ?? pt.bandwidthPct
    return {
      ...pt,
      isSqueeze: windowBw.length >= 20 && pt.bandwidthPct <= p20Threshold,
    }
  })
}

/**
 * Adaptive ZigZag using ATR(14) * atrMult reversal threshold
 */
export function calculateAdaptiveZigZag(
  candles: Candle[],
  atrSeries: SeriesPoint[],
  atrMult = 2.0
): SwingPoint[] {
  if (candles.length < 20) return []
  const atrMap = new Map<number, number>()
  for (const a of atrSeries) atrMap.set(a.time, a.value)
  const fallbackAtr = atrSeries[atrSeries.length - 1]?.value ?? candles[candles.length - 1].close * 0.015

  const swings: SwingPoint[] = []
  let direction: 1 | -1 | 0 = 0
  let candidateHigh: SwingPoint = {
    time: candles[0].time,
    price: candles[0].high,
    barIndex: 0,
    type: 'high',
  }
  let candidateLow: SwingPoint = {
    time: candles[0].time,
    price: candles[0].low,
    barIndex: 0,
    type: 'low',
  }

  for (let i = 1; i < candles.length; i++) {
    const c = candles[i]
    const atr = atrMap.get(c.time) ?? fallbackAtr
    const threshold = Math.max(atr * atrMult, c.close * 0.003)

    if (direction === 0) {
      if (c.high > candidateHigh.price) {
        candidateHigh = { time: c.time, price: c.high, barIndex: i, type: 'high' }
      }
      if (c.low < candidateLow.price) {
        candidateLow = { time: c.time, price: c.low, barIndex: i, type: 'low' }
      }
      if (candidateHigh.price - c.low >= threshold && candidateHigh.barIndex < i) {
        swings.push(candidateHigh)
        direction = -1
        candidateLow = { time: c.time, price: c.low, barIndex: i, type: 'low' }
      } else if (c.high - candidateLow.price >= threshold && candidateLow.barIndex < i) {
        swings.push(candidateLow)
        direction = 1
        candidateHigh = { time: c.time, price: c.high, barIndex: i, type: 'high' }
      }
    } else if (direction === 1) {
      if (c.high >= candidateHigh.price) {
        candidateHigh = { time: c.time, price: c.high, barIndex: i, type: 'high' }
      } else if (candidateHigh.price - c.low >= threshold) {
        swings.push(candidateHigh)
        direction = -1
        candidateLow = { time: c.time, price: c.low, barIndex: i, type: 'low' }
      }
    } else {
      if (c.low <= candidateLow.price) {
        candidateLow = { time: c.time, price: c.low, barIndex: i, type: 'low' }
      } else if (c.high - candidateLow.price >= threshold) {
        swings.push(candidateLow)
        direction = 1
        candidateHigh = { time: c.time, price: c.high, barIndex: i, type: 'high' }
      }
    }
  }

  // Append active extreme so recent leg is visible
  if (direction === 1) {
    swings.push(candidateHigh)
  } else if (direction === -1) {
    swings.push(candidateLow)
  }

  return swings
}

/**
 * Wyckoff Spring / UTAD detection on the last 3 completed candles against prior ZigZag swings.
 * Validates that the latest live close has NOT invalidated the reclaimed/rejected reference level.
 */
export function detectWyckoffSignal(candles: Candle[], swings: SwingPoint[]): WyckoffSignal | null {
  if (candles.length < 10 || swings.length < 2) return null
  const completedEnd = candles.length - 1
  const checkStart = Math.max(0, completedEnd - 3)
  const latestClose = candles[candles.length - 1].close

  const priorLows = swings.filter((s) => s.type === 'low' && s.barIndex < checkStart)
  const priorHighs = swings.filter((s) => s.type === 'high' && s.barIndex < checkStart)
  const refLow = priorLows[priorLows.length - 1]
  const refHigh = priorHighs[priorHighs.length - 1]

  for (let i = completedEnd - 1; i >= checkStart; i--) {
    const c = candles[i]
    if (
      refLow &&
      c.low < refLow.price &&
      c.close > refLow.price &&
      latestClose >= refLow.price
    ) {
      return {
        type: 'spring',
        time: c.time,
        price: c.low,
        referenceLevel: refLow.price,
        description: `威科夫 Spring 假跌破 ${formatPrice(refLow.price, c.close)} 後強勢收復`,
      }
    }
    if (
      refHigh &&
      c.high > refHigh.price &&
      c.close < refHigh.price &&
      latestClose <= refHigh.price
    ) {
      return {
        type: 'utad',
        time: c.time,
        price: c.high,
        referenceLevel: refHigh.price,
        description: `威科夫 UTAD 假突破 ${formatPrice(refHigh.price, c.close)} 後遭壓回`,
      }
    }
  }
  return null
}

interface HarmonicRule {
  name: HarmonicPattern['name']
  nameZh: string
  abMin: number
  abMax: number
  bcMin: number
  bcMax: number
  adMin: number
  adMax: number
  adIdeal: number
}

const HARMONIC_RULES: HarmonicRule[] = [
  { name: 'Gartley', nameZh: '加特利', abMin: 0.56, abMax: 0.68, bcMin: 0.35, bcMax: 0.92, adMin: 0.72, adMax: 0.85, adIdeal: 0.786 },
  { name: 'Bat', nameZh: '蝙蝠', abMin: 0.34, abMax: 0.55, bcMin: 0.35, bcMax: 0.92, adMin: 0.83, adMax: 0.94, adIdeal: 0.886 },
  { name: 'Butterfly', nameZh: '蝴蝶', abMin: 0.72, abMax: 0.85, bcMin: 0.35, bcMax: 0.95, adMin: 1.2, adMax: 1.68, adIdeal: 1.272 },
  { name: 'Crab', nameZh: '螃蟹', abMin: 0.34, abMax: 0.66, bcMin: 0.35, bcMax: 0.95, adMin: 1.52, adMax: 1.72, adIdeal: 1.618 },
  { name: 'Cypher', nameZh: '賽福', abMin: 0.35, abMax: 0.65, bcMin: 1.1, bcMax: 1.48, adMin: 0.72, adMax: 0.85, adIdeal: 0.786 },
]

/**
 * Multi-Scale X-A-B-C-D Harmonic Pattern Detector.
 * Scans both primary (ATR*2.0) and sensitive (ATR*1.35) ZigZag swing sequences across
 * the last 4 sliding windows, verifying strict alternating X-A-B-C-D geometry and
 * detecting both completed patterns and actively forming PRZ setups.
 */
export function detectHarmonicPattern(
  candles: Candle[],
  primarySwings: SwingPoint[],
  sensitiveSwings: SwingPoint[] = []
): HarmonicPattern | null {
  if (candles.length === 0) return null
  const lastCandle = candles[candles.length - 1]
  const scales = [primarySwings, sensitiveSwings].filter((s) => s.length >= 4)

  const matchFive = (
    x: SwingPoint,
    a: SwingPoint,
    b: SwingPoint,
    c: SwingPoint,
    d: { time: number; price: number; barIndex: number },
    status: 'completed' | 'forming'
  ): HarmonicPattern | null => {
    const isBullish = a.price > x.price
    // Verify strict alternating geometry: X->A->B->C->D
    if (isBullish) {
      if (!(b.price < a.price && c.price > b.price && d.price < c.price)) return null
    } else {
      if (!(b.price > a.price && c.price < b.price && d.price > c.price)) return null
    }

    const xa = Math.abs(a.price - x.price)
    const ab = Math.abs(b.price - a.price)
    const bc = Math.abs(c.price - b.price)
    const ad = Math.abs(d.price - a.price)
    if (xa <= 0 || ab <= 0) return null

    const abXa = ab / xa
    const bcAb = bc / ab
    const adXa = ad / xa

    for (const rule of HARMONIC_RULES) {
      const abMatch = abXa >= rule.abMin && abXa <= rule.abMax
      const bcMatch = bcAb >= rule.bcMin && bcAb <= rule.bcMax
      const adMatch = adXa >= rule.adMin && adXa <= rule.adMax

      if (abMatch && bcMatch && adMatch) {
        const idealD = isBullish ? a.price - xa * rule.adIdeal : a.price + xa * rule.adIdeal
        const band = xa * 0.04
        const pts: HarmonicPoint[] = [
          { label: 'X', time: x.time, price: x.price, barIndex: x.barIndex },
          { label: 'A', time: a.time, price: a.price, barIndex: a.barIndex },
          { label: 'B', time: b.time, price: b.price, barIndex: b.barIndex },
          { label: 'C', time: c.time, price: c.price, barIndex: c.barIndex },
          { label: 'D', time: d.time, price: d.price, barIndex: d.barIndex },
        ]
        return {
          name: rule.name,
          nameZh: rule.nameZh,
          direction: isBullish ? 'bullish' : 'bearish',
          status,
          points: pts,
          przLow: idealD - band,
          przHigh: idealD + band,
          ratios: {
            abXa: Number(abXa.toFixed(3)),
            bcAb: Number(bcAb.toFixed(3)),
            adXa: Number(adXa.toFixed(3)),
          },
        }
      }
    }
    return null
  }

  for (const swings of scales) {
    // 1. Scan up to 4 most recent completed 5-pivot windows
    if (swings.length >= 5) {
      const maxOffset = Math.min(3, swings.length - 5)
      for (let off = 0; off <= maxOffset; off++) {
        const end = swings.length - off
        const [x, a, b, c, d] = swings.slice(end - 5, end)
        // Only keep recent patterns whose D point is within last 65 candles
        if (candles.length - 1 - d.barIndex > 65) continue
        const found = matchFive(x, a, b, c, d, 'completed')
        if (found) return found
      }
    }

    // 2. Check actively forming X-A-B-C with current live close approaching PRZ
    const [x, a, b, c] = swings.slice(-4)
    const forming = matchFive(
      x,
      a,
      b,
      c,
      { time: lastCandle.time, price: lastCandle.close, barIndex: candles.length - 1 },
      'forming'
    )
    if (forming) return forming

    // 3. Check early forming X-A-B-C where D leg is 50%+ on the way to ideal PRZ
    const xa = Math.abs(a.price - x.price)
    const ab = Math.abs(b.price - a.price)
    const bc = Math.abs(c.price - b.price)
    if (xa > 0 && ab > 0) {
      const isBullish = a.price > x.price
      const abXa = ab / xa
      const bcAb = bc / ab
      const movingTowardD = isBullish ? lastCandle.close < c.price : lastCandle.close > c.price
      if (movingTowardD) {
        for (const rule of HARMONIC_RULES) {
          if (abXa >= rule.abMin && abXa <= rule.abMax && bcAb >= rule.bcMin && bcAb <= rule.bcMax) {
            const idealD = isBullish ? a.price - xa * rule.adIdeal : a.price + xa * rule.adIdeal
            const progress = Math.abs(lastCandle.close - c.price) / Math.max(Math.abs(idealD - c.price), 1e-8)
            if (progress >= 0.45 && progress <= 1.15) {
              const band = xa * 0.04
              return {
                name: rule.name,
                nameZh: rule.nameZh,
                direction: isBullish ? 'bullish' : 'bearish',
                status: 'forming',
                points: [
                  { label: 'X', time: x.time, price: x.price, barIndex: x.barIndex },
                  { label: 'A', time: a.time, price: a.price, barIndex: a.barIndex },
                  { label: 'B', time: b.time, price: b.price, barIndex: b.barIndex },
                  { label: 'C', time: c.time, price: c.price, barIndex: c.barIndex },
                  { label: 'D', time: lastCandle.time, price: idealD, barIndex: candles.length - 1 },
                ],
                przLow: idealD - band,
                przHigh: idealD + band,
                ratios: {
                  abXa: Number(abXa.toFixed(3)),
                  bcAb: Number(bcAb.toFixed(3)),
                  adXa: rule.adIdeal,
                },
              }
            }
          }
        }
      }
    }
  }

  return null
}

/**
 * Multi-Scale Elliott Wave Detector (W1~W5 Impulse across primary & sensitive swings, or Wave A-B-C Correction)
 */
export function detectElliottWave(
  primarySwings: SwingPoint[],
  sensitiveSwings: SwingPoint[] = []
): ElliottWaveResult | null {
  const scales = [primarySwings, sensitiveSwings].filter((s) => s.length >= 4)
  if (scales.length === 0) return null

  for (const swings of scales) {
    if (swings.length >= 6) {
      const p = swings.slice(-6)
      const isBull = p[1].price > p[0].price
      const w1 = Math.abs(p[1].price - p[0].price)
      const w3 = Math.abs(p[3].price - p[2].price)
      const w5 = Math.abs(p[5].price - p[4].price)

      const validDirection = isBull
        ? p[1].price > p[0].price && p[2].price > p[0].price && p[3].price > p[1].price && p[4].price > p[1].price && p[5].price > p[3].price
        : p[1].price < p[0].price && p[2].price < p[0].price && p[3].price < p[1].price && p[4].price < p[1].price && p[5].price < p[3].price

      const w3NotShortest = w3 >= Math.min(w1, w5)

      if (validDirection && w3NotShortest) {
        return {
          kind: 'impulse',
          direction: isBull ? 'bullish' : 'bearish',
          points: [
            { label: '0', time: p[0].time, price: p[0].price, barIndex: p[0].barIndex },
            { label: 'W1', time: p[1].time, price: p[1].price, barIndex: p[1].barIndex },
            { label: 'W2', time: p[2].time, price: p[2].price, barIndex: p[2].barIndex },
            { label: 'W3', time: p[3].time, price: p[3].price, barIndex: p[3].barIndex },
            { label: 'W4', time: p[4].time, price: p[4].price, barIndex: p[4].barIndex },
            { label: 'W5', time: p[5].time, price: p[5].price, barIndex: p[5].barIndex },
          ],
          summary: `${isBull ? '上升' : '下跌'}五浪推動結構 (W1~W5，浪3非最短且浪4不重疊浪1)`,
        }
      }
    }
  }

  // Fallback to 4 pivots -> Wave A-B-C correction
  const p = primarySwings.length >= 4 ? primarySwings.slice(-4) : scales[0].slice(-4)
  const isBullC = p[1].price > p[0].price
  const lenA = Math.abs(p[1].price - p[0].price)
  const cTarget100 = isBullC ? p[2].price + lenA : p[2].price - lenA
  const cTarget1618 = isBullC ? p[2].price + lenA * 1.618 : p[2].price - lenA * 1.618

  return {
    kind: 'correction',
    direction: isBullC ? 'bullish' : 'bearish',
    points: [
      { label: '0', time: p[0].time, price: p[0].price, barIndex: p[0].barIndex },
      { label: 'A', time: p[1].time, price: p[1].price, barIndex: p[1].barIndex },
      { label: 'B', time: p[2].time, price: p[2].price, barIndex: p[2].barIndex },
      { label: 'C', time: p[3].time, price: p[3].price, barIndex: p[3].barIndex },
    ],
    cTarget100,
    cTarget1618,
    summary: `${isBullC ? '反彈' : '回調'} A-B-C 修正結構 (C 浪 1.0=${formatPrice(cTarget100, p[3].price)}, 1.618=${formatPrice(cTarget1618, p[3].price)})`,
  }
}

/**
 * Reality-Aligned 9-Factor Resonance Engine (includes Bollinger Bands, Spot & BlackRock ETF flow verification, and Double-Trend Falling Knife Guard)
 */
export function analyzeResonance(
  candles: Candle[],
  keyLevels: KeyLevel[],
  macroTrend: MacroTrend,
  macroDetail: string,
  symbol = 'BTCUSDT',
  capitalFlow?: CapitalFlowSnapshot
): ResonanceResult {
  const ema20Series = calculateEMA(candles, 20)
  const ema50Series = calculateEMA(candles, 50)
  const ema200Series = calculateEMA(candles, 200)
  const bbSeries = calculateBollingerBands(candles, 20, 2)
  const atrSeries = calculateATR(candles, 14)
  const volSma20Series = calculateVolumeSMA(candles, 20)
  const rsiSeries = calculateRSISeries(candles, 14)
  const macdSeries = calculateMACDSeries(candles, 12, 26, 9)

  const allUnmitigatedFvgs = detectUnmitigatedFVGs(candles, 60)
  const activeFvgs = allUnmitigatedFvgs.slice(-2)
  const fib = calculateFib618(candles, 100)
  const volumeSpikes = detectVolumeSpikes(candles, 20, 2.0)

  // Multi-scale ZigZag swings: primary (2.0*ATR) + sensitive (1.35*ATR) for accurate harmonic/wave detection
  const swings = calculateAdaptiveZigZag(candles, atrSeries, 2.0)
  const sensitiveSwings = calculateAdaptiveZigZag(candles, atrSeries, 1.35)

  const wyckoff = detectWyckoffSignal(candles, swings)
  const harmonic = detectHarmonicPattern(candles, swings, sensitiveSwings)
  const elliottWave = detectElliottWave(swings, sensitiveSwings)

  // Build lookup map for crosshair HUD
  const hudMap = new Map<
    number,
    {
      ema20?: number
      ema50?: number
      ema200?: number
      volMult?: number
      rsi?: number
      macd?: number
      macdSignal?: number
      macdHist?: number
      bbUpper?: number
      bbMiddle?: number
      bbLower?: number
      bbPercentB?: number
      bbSqueeze?: boolean
    }
  >()

  const upsertHud = (time: number, patch: Record<string, number | boolean>) => {
    hudMap.set(time, { ...(hudMap.get(time) ?? {}), ...patch })
  }
  for (const p of ema20Series) upsertHud(p.time, { ema20: p.value })
  for (const p of ema50Series) upsertHud(p.time, { ema50: p.value })
  for (const p of ema200Series) upsertHud(p.time, { ema200: p.value })
  for (const b of bbSeries) {
    upsertHud(b.time, {
      bbUpper: b.upper,
      bbMiddle: b.middle,
      bbLower: b.lower,
      bbPercentB: b.percentB,
      bbSqueeze: b.isSqueeze,
    })
  }
  for (const p of rsiSeries) upsertHud(p.time, { rsi: p.value })
  for (const p of macdSeries) {
    upsertHud(p.time, { macd: p.macd, macdSignal: p.signal, macdHist: p.histogram })
  }
  for (let i = 20; i < candles.length; i++) {
    let sum = 0
    for (let j = i - 20; j < i; j++) sum += candles[j].volume
    const avg = sum / 20
    if (avg > 0) upsertHud(candles[i].time, { volMult: candles[i].volume / avg })
  }

  const latestCandle = candles[candles.length - 1]
  const prevClosedCandle = candles.length >= 2 ? candles[candles.length - 2] : latestCandle
  const currentPrice = latestCandle?.close ?? 0
  const isLatestBull = latestCandle ? latestCandle.close >= latestCandle.open : false

  const ema20 = ema20Series[ema20Series.length - 1]?.value ?? null
  const ema50 = ema50Series[ema50Series.length - 1]?.value ?? null
  const ema200 = ema200Series[ema200Series.length - 1]?.value ?? null
  const bbLatest = bbSeries[bbSeries.length - 1] ?? null
  const bbPrev = bbSeries.length >= 2 ? bbSeries[bbSeries.length - 2] : null
  const atr14 = atrSeries[atrSeries.length - 1]?.value ?? (currentPrice > 0 ? currentPrice * 0.015 : 1)
  const rsi14 = rsiSeries[rsiSeries.length - 1]?.value ?? null
  const rsiPrev = rsiSeries.length >= 2 ? rsiSeries[rsiSeries.length - 2].value : null
  const macdLatest = macdSeries[macdSeries.length - 1] ?? null

  const latestVolMult = latestCandle ? (hudMap.get(latestCandle.time)?.volMult ?? null) : null
  const prevVolMult = prevClosedCandle ? (hudMap.get(prevClosedCandle.time)?.volMult ?? null) : null

  const factors: ResonanceFactor[] = []
  let rawScore = 50
  let emaState: 'bullish' | 'bearish' | 'neutral' = 'neutral'

  // 1. Daily Macro Direction (±10)
  if (macroTrend === 'bullish') {
    rawScore += 10
    factors.push({
      id: 'macro',
      name: '日線宏觀方向',
      status: 'bullish',
      scoreDelta: 10,
      maxDelta: 10,
      triggered: true,
      detail: macroDetail,
    })
  } else if (macroTrend === 'bearish') {
    rawScore -= 10
    factors.push({
      id: 'macro',
      name: '日線宏觀方向',
      status: 'bearish',
      scoreDelta: -10,
      maxDelta: 10,
      triggered: true,
      detail: macroDetail,
    })
  } else {
    factors.push({
      id: 'macro',
      name: '日線宏觀方向',
      status: 'neutral',
      scoreDelta: 0,
      maxDelta: 10,
      triggered: false,
      detail: macroDetail,
    })
  }

  // 2. EMA Trend Alignment (±10)
  if (ema20 !== null && ema50 !== null) {
    if (currentPrice > ema20 && ema20 > ema50) {
      emaState = 'bullish'
      rawScore += 10
      factors.push({
        id: 'ema',
        name: 'EMA 趨勢排列',
        status: 'bullish',
        scoreDelta: 10,
        maxDelta: 10,
        triggered: true,
        detail: `站上 EMA20 (${formatPrice(ema20, currentPrice)}) 且多頭排列`,
      })
    } else if (currentPrice < ema20 && ema20 < ema50) {
      emaState = 'bearish'
      rawScore -= 10
      factors.push({
        id: 'ema',
        name: 'EMA 趨勢排列',
        status: 'bearish',
        scoreDelta: -10,
        maxDelta: 10,
        triggered: true,
        detail: `跌破 EMA20 (${formatPrice(ema20, currentPrice)}) 且空頭排列`,
      })
    } else {
      factors.push({
        id: 'ema',
        name: 'EMA 趨勢排列',
        status: 'neutral',
        scoreDelta: 0,
        maxDelta: 10,
        triggered: false,
        detail: '均線糾結震盪，尚未形成單邊排列',
      })
    }
  } else {
    factors.push({
      id: 'ema',
      name: 'EMA 趨勢排列',
      status: 'neutral',
      scoreDelta: 0,
      maxDelta: 10,
      triggered: false,
      detail: 'K 線樣本不足以計算 EMA50',
    })
  }

  // 3. Unmitigated FVG Retest (±15)
  const hitBullFvg = allUnmitigatedFvgs.find(
    (f) => f.type === 'bullish' && currentPrice >= f.bottom && currentPrice <= f.top
  )
  const hitBearFvg = allUnmitigatedFvgs.find(
    (f) => f.type === 'bearish' && currentPrice >= f.bottom && currentPrice <= f.top
  )
  if (hitBullFvg) {
    rawScore += 15
    factors.push({
      id: 'fvg',
      name: 'FVG 缺口回踩',
      status: 'bullish',
      scoreDelta: 15,
      maxDelta: 15,
      triggered: true,
      detail: `回踩看漲 FVG (${formatPrice(hitBullFvg.bottom, currentPrice)}~${formatPrice(hitBullFvg.top, currentPrice)})`,
    })
  } else if (hitBearFvg) {
    rawScore -= 15
    factors.push({
      id: 'fvg',
      name: 'FVG 缺口回踩',
      status: 'bearish',
      scoreDelta: -15,
      maxDelta: 15,
      triggered: true,
      detail: `反彈測試看跌 FVG (${formatPrice(hitBearFvg.bottom, currentPrice)}~${formatPrice(hitBearFvg.top, currentPrice)})`,
    })
  } else {
    const nearest = activeFvgs[activeFvgs.length - 1]
    factors.push({
      id: 'fvg',
      name: 'FVG 缺口回踩',
      status: 'neutral',
      scoreDelta: 0,
      maxDelta: 15,
      triggered: false,
      detail: nearest
        ? `未觸及缺口，最近 ${nearest.type === 'bullish' ? '看漲' : '看跌'} FVG @ ${formatPrice(nearest.bottom, currentPrice)}`
        : '近 60 根無未回補 FVG',
    })
  }

  // 4. 2.0x Volume Spike (±10)
  const latestSpike =
    latestVolMult !== null && latestVolMult >= 2.0
      ? { candle: latestCandle, mult: latestVolMult }
      : null
  const prevSpike =
    prevVolMult !== null && prevVolMult >= 2.0
      ? { candle: prevClosedCandle, mult: prevVolMult }
      : null
  const activeSpike = latestSpike ?? prevSpike

  if (activeSpike && activeSpike.candle) {
    const isBull = activeSpike.candle.close >= activeSpike.candle.open
    rawScore += isBull ? 10 : -10
    factors.push({
      id: 'volume',
      name: '2 倍爆量異動',
      status: isBull ? 'bullish' : 'bearish',
      scoreDelta: isBull ? 10 : -10,
      maxDelta: 10,
      triggered: true,
      detail: `${isBull ? '陽線' : '陰線'}爆量 ${activeSpike.mult.toFixed(2)}x (20均量基準)`,
    })
  } else {
    factors.push({
      id: 'volume',
      name: '2 倍爆量異動',
      status: 'neutral',
      scoreDelta: 0,
      maxDelta: 10,
      triggered: false,
      detail: `量能溫和 (${(latestVolMult ?? 1).toFixed(2)}x，未達 2.0x 門檻)`,
    })
  }

  // 5. RSI(14) Momentum Zone (±10) — Reality check: require turn-up / turn-down to avoid catching falling knives
  if (rsi14 !== null) {
    const rsiTurningUp = rsiPrev !== null ? rsi14 > rsiPrev : isLatestBull
    const rsiTurningDown = rsiPrev !== null ? rsi14 < rsiPrev : !isLatestBull
    if (rsi14 < 32) {
      if (rsiTurningUp || isLatestBull) {
        rawScore += 10
        factors.push({
          id: 'rsi',
          name: 'RSI(14) 動能位階',
          status: 'bullish',
          scoreDelta: 10,
          maxDelta: 10,
          triggered: true,
          detail: `RSI ${rsi14.toFixed(1)} 超賣勾頭回升，具反彈動能`,
        })
      } else {
        factors.push({
          id: 'rsi',
          name: 'RSI(14) 動能位階',
          status: 'neutral',
          scoreDelta: 0,
          maxDelta: 10,
          triggered: false,
          detail: `RSI ${rsi14.toFixed(1)} 超賣但仍在下探，尚未勾頭止跌（防接刀）`,
        })
      }
    } else if (rsi14 > 68) {
      if (rsiTurningDown || !isLatestBull) {
        rawScore -= 10
        factors.push({
          id: 'rsi',
          name: 'RSI(14) 動能位階',
          status: 'bearish',
          scoreDelta: -10,
          maxDelta: 10,
          triggered: true,
          detail: `RSI ${rsi14.toFixed(1)} 超買轉弱承壓`,
        })
      } else {
        factors.push({
          id: 'rsi',
          name: 'RSI(14) 動能位階',
          status: 'neutral',
          scoreDelta: 0,
          maxDelta: 10,
          triggered: false,
          detail: `RSI ${rsi14.toFixed(1)} 強勢鈍化上行，尚未見頂回落`,
        })
      }
    } else {
      factors.push({
        id: 'rsi',
        name: 'RSI(14) 動能位階',
        status: 'neutral',
        scoreDelta: 0,
        maxDelta: 10,
        triggered: false,
        detail: `RSI ${rsi14.toFixed(1)} 位於中性區間 (32~68)`,
      })
    }
  } else {
    factors.push({
      id: 'rsi',
      name: 'RSI(14) 動能位階',
      status: 'neutral',
      scoreDelta: 0,
      maxDelta: 10,
      triggered: false,
      detail: 'RSI 暖機計算中',
    })
  }

  // 6. Fib 0.618 / Custom Key Level Resonance (<1.2%, ±15)
  const candidates: { label: string; price: number }[] = []
  if (fib) candidates.push({ label: 'Fib 0.618', price: fib.level618 })
  for (const kl of keyLevels) {
    candidates.push({
      label: kl.label ? `${kl.label} ${formatPrice(kl.price, currentPrice)}` : `關鍵位 ${formatPrice(kl.price, currentPrice)}`,
      price: kl.price,
    })
  }

  let closest: { label: string; price: number; distPct: number } | null = null
  for (const item of candidates) {
    if (item.price <= 0 || currentPrice <= 0) continue
    const distPct = (Math.abs(currentPrice - item.price) / item.price) * 100
    if (!closest || distPct < closest.distPct) {
      closest = { ...item, distPct }
    }
  }

  if (closest && closest.distPct <= 1.2) {
    const isAbove = currentPrice >= closest.price
    rawScore += isAbove ? 15 : -15
    factors.push({
      id: 'keylevel',
      name: '0.618 / 關鍵位共振',
      status: isAbove ? 'bullish' : 'bearish',
      scoreDelta: isAbove ? 15 : -15,
      maxDelta: 15,
      triggered: true,
      detail: `距 ${closest.label} 僅 ${closest.distPct.toFixed(2)}% (${isAbove ? '支撐上方' : '壓力下方'})`,
    })
  } else {
    factors.push({
      id: 'keylevel',
      name: '0.618 / 關鍵位共振',
      status: 'neutral',
      scoreDelta: 0,
      maxDelta: 15,
      triggered: false,
      detail: closest
        ? `最近關鍵位 ${closest.label}，距離 ${closest.distPct.toFixed(2)}% (>1.2%)`
        : '尚未觸及關鍵價位區',
    })
  }

  // 7. Wyckoff Spring/UTAD or Harmonic PRZ / Wave Resonance (±15)
  const inHarmonicPrz =
    harmonic !== null &&
    currentPrice >= harmonic.przLow * 0.992 &&
    currentPrice <= harmonic.przHigh * 1.008

  if (wyckoff) {
    const isBull = wyckoff.type === 'spring'
    rawScore += isBull ? 15 : -15
    factors.push({
      id: 'structure',
      name: '威科夫 / 諧波共振',
      status: isBull ? 'bullish' : 'bearish',
      scoreDelta: isBull ? 15 : -15,
      maxDelta: 15,
      triggered: true,
      detail: wyckoff.description,
    })
  } else if (harmonic && inHarmonicPrz) {
    const isBull = harmonic.direction === 'bullish'
    rawScore += isBull ? 15 : -15
    factors.push({
      id: 'structure',
      name: '威科夫 / 諧波共振',
      status: isBull ? 'bullish' : 'bearish',
      scoreDelta: isBull ? 15 : -15,
      maxDelta: 15,
      triggered: true,
      detail: `${isBull ? '看漲' : '看跌'}${harmonic.nameZh}型態${harmonic.status === 'forming' ? '(潛在成型中)' : ''} 進入 PRZ 反轉區`,
    })
  } else {
    factors.push({
      id: 'structure',
      name: '威科夫 / 諧波共振',
      status: 'neutral',
      scoreDelta: 0,
      maxDelta: 15,
      triggered: false,
      detail: harmonic
        ? `偵測到${harmonic.direction === 'bullish' ? '看漲' : '看跌'}${harmonic.nameZh} (${harmonic.status === 'forming' ? '成型中' : '已成型'}) PRZ @ ${formatPrice(harmonic.przLow, currentPrice)}`
        : elliottWave
          ? elliottWave.summary
          : '近期無明顯 Spring/UTAD 或諧波 PRZ 觸發',
    })
  }

  // 8. Bollinger Bands (20, 2) Structural Validation (±10)
  if (bbLatest) {
    const wasSqueeze = Boolean(bbPrev?.isSqueeze || bbLatest.isSqueeze)
    if (wasSqueeze && currentPrice > bbLatest.upper) {
      rawScore += 10
      factors.push({
        id: 'bb',
        name: '布林通道 BB(20,2)',
        status: 'bullish',
        scoreDelta: 10,
        maxDelta: 10,
        triggered: true,
        detail: `布林收口後向上突破上軌 (${formatPrice(bbLatest.upper, currentPrice)})，多頭擴張`,
      })
    } else if (wasSqueeze && currentPrice < bbLatest.lower) {
      rawScore -= 10
      factors.push({
        id: 'bb',
        name: '布林通道 BB(20,2)',
        status: 'bearish',
        scoreDelta: -10,
        maxDelta: 10,
        triggered: true,
        detail: `布林收口後向下跌破下軌 (${formatPrice(bbLatest.lower, currentPrice)})，空頭破位`,
      })
    } else if (bbLatest.percentB <= 0.05 && isLatestBull) {
      rawScore += 10
      factors.push({
        id: 'bb',
        name: '布林通道 BB(20,2)',
        status: 'bullish',
        scoreDelta: 10,
        maxDelta: 10,
        triggered: true,
        detail: `回踩布林下軌收紅 (%B=${(bbLatest.percentB * 100).toFixed(0)}%)，均值回歸支撐`,
      })
    } else if (bbLatest.percentB >= 0.95 && !isLatestBull) {
      rawScore -= 10
      factors.push({
        id: 'bb',
        name: '布林通道 BB(20,2)',
        status: 'bearish',
        scoreDelta: -10,
        maxDelta: 10,
        triggered: true,
        detail: `觸及布林上軌收黑 (%B=${(bbLatest.percentB * 100).toFixed(0)}%)，乖離承壓`,
      })
    } else {
      factors.push({
        id: 'bb',
        name: '布林通道 BB(20,2)',
        status: 'neutral',
        scoreDelta: 0,
        maxDelta: 10,
        triggered: false,
        detail: bbLatest.isSqueeze
          ? `布林帶寬收窄至 ${bbLatest.bandwidthPct.toFixed(1)}%（變盤前夕收口中）`
          : `位於通道內 (%B=${(bbLatest.percentB * 100).toFixed(0)}%，中軌 ${formatPrice(bbLatest.middle, currentPrice)})`,
      })
    }
  } else {
    factors.push({
      id: 'bb',
      name: '布林通道 BB(20,2)',
      status: 'neutral',
      scoreDelta: 0,
      maxDelta: 10,
      triggered: false,
      detail: '布林通道暖機計算中',
    })
  }

  // 9. Spot Active Flow + BlackRock ETF (IBIT / ETHA) Institutional Verification (±10)
  const isEthSymbol = symbol.toUpperCase().startsWith('ETH')
  const rawSpotFlow = isEthSymbol ? capitalFlow?.eth : capitalFlow?.btc
  const rawEtfFlow = isEthSymbol ? capitalFlow?.etha : capitalFlow?.ibit
  const spotFlow = rawSpotFlow && !rawSpotFlow.error ? rawSpotFlow : null
  const etfFlow = rawEtfFlow && !rawEtfFlow.error ? rawEtfFlow : null
  const etfTicker = isEthSymbol ? 'ETHA' : 'IBIT'

  if (spotFlow || etfFlow) {
    const spotDir =
      spotFlow ? (spotFlow.net4h > 0 ? 1 : spotFlow.net4h < 0 ? -1 : 0) : 0
    const etfDir =
      etfFlow ? (etfFlow.status === 'inflow' ? 1 : etfFlow.status === 'outflow' ? -1 : 0) : 0

    if (spotDir === 1 && etfDir === 1) {
      rawScore += 10
      factors.push({
        id: 'capital_flow',
        name: `資金流 / 貝萊德 ${etfTicker}`,
        status: 'bullish',
        scoreDelta: 10,
        maxDelta: 10,
        triggered: true,
        detail: `現貨 4H (${formatUsdtFlow(spotFlow?.net4h)}) 與貝萊德 ${etfTicker} (${formatUsdtFlow(etfFlow?.netIntraday)}) 同步淨流入`,
      })
    } else if (spotDir === -1 && etfDir === -1) {
      rawScore -= 10
      factors.push({
        id: 'capital_flow',
        name: `資金流 / 貝萊德 ${etfTicker}`,
        status: 'bearish',
        scoreDelta: -10,
        maxDelta: 10,
        triggered: true,
        detail: `現貨 4H (${formatUsdtFlow(spotFlow?.net4h)}) 與貝萊德 ${etfTicker} (${formatUsdtFlow(etfFlow?.netIntraday)}) 同步淨流出`,
      })
    } else if (etfFlow?.isLargeAlert) {
      const delta = etfFlow.netIntraday >= 0 ? 5 : -5
      rawScore += delta
      factors.push({
        id: 'capital_flow',
        name: `資金流 / 貝萊德 ${etfTicker}`,
        status: delta > 0 ? 'bullish' : 'bearish',
        scoreDelta: delta,
        maxDelta: 10,
        triggered: true,
        detail: `貝萊德 ${etfTicker} 觸發大額${delta > 0 ? '流入' : '流出'}警報 (${formatUsdtFlow(etfFlow.netIntraday)})`,
      })
    } else {
      factors.push({
        id: 'capital_flow',
        name: `資金流 / 貝萊德 ${etfTicker}`,
        status: 'neutral',
        scoreDelta: 0,
        maxDelta: 10,
        triggered: false,
        detail: `現貨 4H ${spotFlow ? formatUsdtFlow(spotFlow.net4h) : '連線失敗'} / 貝萊德 ${etfTicker} ${etfFlow ? formatUsdtFlow(etfFlow.netIntraday) : '連線失敗'}（尚未同向共振）`,
      })
    }
  } else {
    const hasErr = Boolean(rawSpotFlow?.error || rawEtfFlow?.error)
    factors.push({
      id: 'capital_flow',
      name: `資金流 / 貝萊德 ${etfTicker}`,
      status: 'neutral',
      scoreDelta: 0,
      maxDelta: 10,
      triggered: false,
      detail: hasErr
        ? '資金流來源連線失敗（不計分，不使用模擬數據）'
        : '即時現貨與貝萊德 ETF 資金流同步中',
    })
  }

  // Reality Alignment Guard: prevent double-bearish falling knife from falsely scoring bullish (>58) unless confirmed Spring
  if (macroTrend === 'bearish' && emaState === 'bearish' && wyckoff?.type !== 'spring' && rawScore > 58) {
    rawScore = 58
  }
  if (macroTrend === 'bullish' && emaState === 'bullish' && wyckoff?.type !== 'utad' && rawScore < 42) {
    rawScore = 42
  }

  // Strictly clamp final score to [0, 100]
  const score = Math.max(0, Math.min(100, rawScore))

  let biasLabel: ResonanceResult['biasLabel']
  let biasType: BiasType
  if (score >= 75) {
    biasLabel = '強力看多'
    biasType = 'strong-bull'
  } else if (score >= 60) {
    biasLabel = '偏多觀察'
    biasType = 'bull'
  } else if (score >= 41) {
    biasLabel = '震盪觀望'
    biasType = 'neutral'
  } else if (score >= 26) {
    biasLabel = '偏空警戒'
    biasType = 'bear'
  } else {
    biasLabel = '強力看空'
    biasType = 'strong-bear'
  }

  // Foolproof Actionable Insight Card (strict directional sanity + 1.5*ATR / 3.0*ATR safety net)
  const safeAtr = Number.isFinite(atr14) && atr14 > 0 ? atr14 : Math.max(currentPrice * 0.015, 0.0001)
  const recent20 = candles.slice(-20)
  const recent60 = candles.slice(-60)
  const swingLow20 = recent20.length ? Math.min(...recent20.map((c) => c.low)) : currentPrice - safeAtr * 1.5
  const swingHigh20 = recent20.length ? Math.max(...recent20.map((c) => c.high)) : currentPrice + safeAtr * 1.5
  const swingHigh60 = recent60.length ? Math.max(...recent60.map((c) => c.high)) : currentPrice + safeAtr * 3
  const swingLow60 = recent60.length ? Math.min(...recent60.map((c) => c.low)) : currentPrice - safeAtr * 3

  let insight: ActionableInsight

  if (score >= 60) {
    const bullFvg = [...allUnmitigatedFvgs].reverse().find((f) => f.type === 'bullish')
    let entryLow = bullFvg ? Math.min(bullFvg.bottom, currentPrice) : currentPrice - safeAtr * 0.4
    let entryHigh = bullFvg ? Math.min(bullFvg.top, currentPrice * 1.003) : currentPrice
    if (entryLow > entryHigh) [entryLow, entryHigh] = [entryHigh, entryLow]
    const entryMid = (entryLow + entryHigh) / 2

    let stopLoss = Math.min(swingLow20, entryLow) * 0.992
    if (!Number.isFinite(stopLoss) || stopLoss >= entryMid || stopLoss <= 0) {
      stopLoss = Math.max(entryMid - safeAtr * 1.5, entryMid * 0.5)
    }

    let target = swingHigh60
    if (!Number.isFinite(target) || target <= entryMid * 1.004) {
      target = entryMid + safeAtr * 3.0
    }

    const risk = Math.max(entryMid - stopLoss, safeAtr * 0.25)
    const reward = Math.max(target - entryMid, safeAtr * 0.5)
    const rr = Number((reward / risk).toFixed(2))

    insight = {
      action: score >= 75 ? '順勢做多 / 回踩分批建倉' : '左側分批試單 / 回踩做多',
      bias: 'bullish',
      entryZone: `${formatPrice(entryLow, currentPrice)} ~ ${formatPrice(entryHigh, currentPrice)}`,
      entryMid,
      invalidationPrice: stopLoss,
      invalidationReason: '近 20 根波段低點外側 / 1.5x ATR 防守',
      targetPrice: target,
      riskRewardRatio: Number.isFinite(rr) && rr > 0 ? rr : 2.0,
      summary:
        rr >= 2
          ? '多方共振優勢明確，盈虧比達實戰標準 (≥2:1)，可依回踩區間分批布局並嚴守止損。'
          : '偏多結構浮現但前高距離偏近 (R:R < 2:1)，建議等待更深回踩優化盈虧比後再出手。',
    }
  } else if (score <= 40) {
    const bearFvg = [...allUnmitigatedFvgs].reverse().find((f) => f.type === 'bearish')
    let entryLow = bearFvg ? Math.max(bearFvg.bottom, currentPrice * 0.997) : currentPrice
    let entryHigh = bearFvg ? Math.max(bearFvg.top, currentPrice) : currentPrice + safeAtr * 0.4
    if (entryLow > entryHigh) [entryLow, entryHigh] = [entryHigh, entryLow]
    const entryMid = (entryLow + entryHigh) / 2

    let stopLoss = Math.max(swingHigh20, entryHigh) * 1.008
    if (!Number.isFinite(stopLoss) || stopLoss <= entryMid) {
      stopLoss = entryMid + safeAtr * 1.5
    }

    let target = swingLow60
    if (!Number.isFinite(target) || target >= entryMid * 0.996 || target <= 0) {
      target = Math.max(entryMid - safeAtr * 3.0, entryMid * 0.1)
    }

    const risk = Math.max(stopLoss - entryMid, safeAtr * 0.25)
    const reward = Math.max(entryMid - target, safeAtr * 0.5)
    const rr = Number((reward / risk).toFixed(2))

    insight = {
      action: score <= 25 ? '順勢偏空 / 反彈破位做空' : '反彈減倉 / 順勢偏空',
      bias: 'bearish',
      entryZone: `${formatPrice(entryLow, currentPrice)} ~ ${formatPrice(entryHigh, currentPrice)}`,
      entryMid,
      invalidationPrice: stopLoss,
      invalidationReason: '近 20 根波段高點外側 / 1.5x ATR 防守',
      targetPrice: target,
      riskRewardRatio: Number.isFinite(rr) && rr > 0 ? rr : 2.0,
      summary:
        rr >= 2
          ? '空頭結構共振成立，反彈測試壓力區具高盈虧比機會，務必設定結構失效止損。'
          : '空頭警戒但下方支撐逼近 (R:R < 2:1)，嚴禁低位盲目追空，宜等待反彈測試。',
    }
  } else {
    const entryMid = currentPrice
    let stopLoss = swingLow20 * 0.992
    if (!Number.isFinite(stopLoss) || stopLoss >= entryMid || stopLoss <= 0) {
      stopLoss = Math.max(entryMid - safeAtr * 1.5, entryMid * 0.5)
    }
    let target = swingHigh20
    if (!Number.isFinite(target) || target <= entryMid * 1.004) {
      target = entryMid + safeAtr * 3.0
    }
    const risk = Math.max(entryMid - stopLoss, safeAtr * 0.25)
    const reward = Math.max(target - entryMid, safeAtr * 0.5)
    const rr = Number((reward / risk).toFixed(2))

    insight = {
      action: '結構混沌 / 空倉觀望',
      bias: 'neutral',
      entryZone: `箱體觀察 ${formatPrice(swingLow20, currentPrice)} ~ ${formatPrice(swingHigh20, currentPrice)}`,
      entryMid,
      invalidationPrice: stopLoss,
      invalidationReason: '箱體下緣外側 / 1.5x ATR 破位基準',
      targetPrice: target,
      riskRewardRatio: Number.isFinite(rr) && rr > 0 ? rr : 2.0,
      summary: '多空因子相互抵銷（或逆勢超跌尚未收復均線），建議保留倉位等待結構突破或極端流動性獵殺。',
    }
  }

  return {
    score,
    biasLabel,
    biasType,
    macroTrend,
    macroDetail,
    factors,
    insight,
    ema20,
    ema50,
    ema200,
    atr14: safeAtr,
    rsi14,
    macdLatest,
    bbLatest,
    bbSqueeze: Boolean(bbLatest?.isSqueeze),
    volMultiple: latestVolMult,
    activeFvgs,
    allUnmitigatedFvgs,
    fib,
    volumeSpikes,
    swings,
    wyckoff,
    harmonic,
    elliottWave,
    ema20Series,
    ema50Series,
    ema200Series,
    bbSeries,
    volSma20Series,
    rsiSeries,
    macdSeries,
    hudMap,
  }
}

/**
 * Automatically derive dynamic structural Support/Resistance key levels from recent swing highs & lows.
 * Never hardcoded — adapts automatically to any symbol and timeframe.
 */
export function computeAutoKeyLevels(candles: Candle[], symbol: string): KeyLevel[] {
  if (candles.length < 30) return []
  const recent = candles.slice(-180)
  const currentPrice = recent[recent.length - 1].close
  if (!Number.isFinite(currentPrice) || currentPrice <= 0) return []

  const precision = getPrecisionForPrice(currentPrice)
  const roundPrice = (p: number) => Number(p.toFixed(precision))

  // Collect structural pivot highs and lows (window=5 each side)
  const swingHighs: number[] = []
  const swingLows: number[] = []
  const win = 5

  for (let i = win; i < recent.length - win; i++) {
    const h = recent[i].high
    const l = recent[i].low
    let isH = true
    let isL = true
    for (let j = i - win; j <= i + win; j++) {
      if (j === i) continue
      if (recent[j].high > h) isH = false
      if (recent[j].low < l) isL = false
      if (!isH && !isL) break
    }
    if (isH) swingHighs.push(h)
    if (isL) swingLows.push(l)
  }

  // Fallback to 60-bar extremes if too few pivots
  const last60 = recent.slice(-60)
  const hi60 = Math.max(...last60.map((c) => c.high))
  const lo60 = Math.min(...last60.map((c) => c.low))
  if (swingHighs.length === 0) swingHighs.push(hi60)
  if (swingLows.length === 0) swingLows.push(lo60)

  // Deduplicate levels within 1.5% of each other
  const dedupe = (arr: number[]) => {
    const out: number[] = []
    for (const p of arr) {
      if (!out.some((existing) => Math.abs(existing - p) / Math.max(existing, 1e-9) < 0.015)) {
        out.push(p)
      }
    }
    return out
  }

  const supports = dedupe(
    swingLows
      .filter((p) => p < currentPrice * 0.995)
      .sort((a, b) => b - a) // nearest below price first
  ).slice(0, 2)

  const resistances = dedupe(
    swingHighs
      .filter((p) => p > currentPrice * 1.005)
      .sort((a, b) => a - b) // nearest above price first
  ).slice(0, 2)

  const result: KeyLevel[] = []
  resistances.forEach((p, idx) => {
    result.push({
      id: `auto-res-${symbol}-${idx + 1}`,
      price: roundPrice(p),
      label: idx === 0 ? '自動壓力 R1 (近波段高)' : '自動壓力 R2 (前波段高)',
      isAuto: true,
    })
  })
  supports.forEach((p, idx) => {
    result.push({
      id: `auto-sup-${symbol}-${idx + 1}`,
      price: roundPrice(p),
      label: idx === 0 ? '自動支撐 S1 (近波段低)' : '自動支撐 S2 (前波段低)',
      isAuto: true,
    })
  })

  return result
}

export function buildMarketSnapshotText(params: {
  symbol: string
  timeframe: Timeframe
  currentPrice: number
  priceChange24h: number | null
  analysis: ResonanceResult
  keyLevels: KeyLevel[]
  capitalFlow?: CapitalFlowSnapshot
}): string {
  const { symbol, timeframe, currentPrice, priceChange24h, analysis, keyLevels, capitalFlow } = params
  const fvgDesc =
    analysis.activeFvgs.length > 0
      ? analysis.activeFvgs
          .map(
            (f) =>
              `${f.type === 'bullish' ? '看漲FVG' : '看跌FVG'}[${formatPrice(f.bottom, currentPrice)}~${formatPrice(f.top, currentPrice)}]`
          )
          .join('；')
      : '無'

  const factorLines = analysis.factors
    .map((f) => `- ${f.name}: ${f.scoreDelta > 0 ? `+${f.scoreDelta}` : f.scoreDelta}分 (${f.detail})`)
    .join('\n')

  const bbLine = analysis.bbLatest
    ? `布林帶 BB(20,2): 上軌=${formatPrice(analysis.bbLatest.upper, currentPrice)}, 中軌=${formatPrice(analysis.bbLatest.middle, currentPrice)}, 下軌=${formatPrice(analysis.bbLatest.lower, currentPrice)} | %B=${(analysis.bbLatest.percentB * 100).toFixed(0)}% | 帶寬=${analysis.bbLatest.bandwidthPct.toFixed(1)}%${analysis.bbSqueeze ? ' (收口變盤)' : ''}`
    : '布林帶 BB(20,2): N/A'

  const btcOk = capitalFlow?.btc && !capitalFlow.btc.error ? capitalFlow.btc : null
  const ethOk = capitalFlow?.eth && !capitalFlow.eth.error ? capitalFlow.eth : null
  const flowLine =
    btcOk || ethOk
      ? `BTC/ETH 現貨主動資金流 [來源: ${btcOk?.source ?? ethOk?.source ?? 'Binance'} | 更新: ${btcOk?.updatedAt ?? ethOk?.updatedAt ?? '—'}]: BTC[1H=${btcOk ? formatUsdtFlow(btcOk.net1h) : '失敗'}, 4H=${btcOk ? formatUsdtFlow(btcOk.net4h) : '失敗'}, 24H=${btcOk ? formatUsdtFlow(btcOk.net24h) : '失敗'}] | ETH[1H=${ethOk ? formatUsdtFlow(ethOk.net1h) : '失敗'}, 4H=${ethOk ? formatUsdtFlow(ethOk.net4h) : '失敗'}, 24H=${ethOk ? formatUsdtFlow(ethOk.net24h) : '失敗'}]`
      : 'BTC/ETH 現貨主動資金流: 暫時無法取得（不使用模擬數據）'

  const ibitOk = capitalFlow?.ibit && !capitalFlow.ibit.error ? capitalFlow.ibit : null
  const ethaOk = capitalFlow?.etha && !capitalFlow.etha.error ? capitalFlow.etha : null
  const etfLine =
    ibitOk || ethaOk
      ? `貝萊德 ETF 盤中資金流 [來源: ${ibitOk?.source ?? ethaOk?.source ?? 'Yahoo Finance'} | 更新: ${ibitOk?.updatedAt ?? ethaOk?.updatedAt ?? '—'}]: IBIT(${ibitOk ? `$${ibitOk.price.toFixed(2)}, 盤中淨流=${formatUsdtFlow(ibitOk.netIntraday)}, 5日=${formatUsdtFlow(ibitOk.net5d)}` : '連線失敗'}) | ETHA(${ethaOk ? `$${ethaOk.price.toFixed(2)}, 盤中淨流=${formatUsdtFlow(ethaOk.netIntraday)}, 5日=${formatUsdtFlow(ethaOk.net5d)}` : '連線失敗'})`
      : '貝萊德 ETF 盤中資金流: 暫時無法取得（不使用模擬數據）'

  return [
    `【即時盤面快照】`,
    `標的: ${symbol} | 週期: ${timeframe} | 現價: ${formatPrice(currentPrice, currentPrice)} | 24H: ${priceChange24h !== null ? `${priceChange24h >= 0 ? '+' : ''}${priceChange24h.toFixed(2)}%` : 'N/A'}`,
    `日線大方向: ${analysis.macroTrend} (${analysis.macroDetail})`,
    `綜合共振: ${analysis.score}/100 (${analysis.biasLabel})`,
    `EMA: 20=${formatPrice(analysis.ema20, currentPrice)}, 50=${formatPrice(analysis.ema50, currentPrice)}, 200=${formatPrice(analysis.ema200, currentPrice)} | ATR14=${formatPrice(analysis.atr14, currentPrice)}`,
    bbLine,
    flowLine,
    etfLine,
    `RSI14: ${analysis.rsi14 !== null ? analysis.rsi14.toFixed(1) : 'N/A'} | MACD: ${analysis.macdLatest ? `${analysis.macdLatest.macd.toFixed(2)}/${analysis.macdLatest.signal.toFixed(2)}` : 'N/A'} | 量倍數: ${analysis.volMultiple !== null ? `${analysis.volMultiple.toFixed(2)}x` : 'N/A'}`,
    `未回補FVG: ${fvgDesc}`,
    `Fib 0.618: ${analysis.fib ? formatPrice(analysis.fib.level618, currentPrice) : 'N/A'}`,
    `威科夫: ${analysis.wyckoff ? analysis.wyckoff.description : '無明確訊號'}`,
    `諧波/波浪: ${analysis.harmonic ? `${analysis.harmonic.direction === 'bullish' ? '看漲' : '看跌'}${analysis.harmonic.nameZh}(${analysis.harmonic.status}) PRZ[${formatPrice(analysis.harmonic.przLow, currentPrice)}~${formatPrice(analysis.harmonic.przHigh, currentPrice)}]` : '無成型諧波'} | ${analysis.elliottWave ? analysis.elliottWave.summary : '無波浪標記'}`,
    `關鍵支撐/壓力: ${keyLevels.length > 0 ? keyLevels.map((k) => `${k.label ?? '關鍵位'}=${formatPrice(k.price, currentPrice)}`).join(', ') : '無'}`,
    `系統建議操作: ${analysis.insight.action} | 進場區: ${analysis.insight.entryZone} | 止損: ${formatPrice(analysis.insight.invalidationPrice, currentPrice)} | 目標: ${formatPrice(analysis.insight.targetPrice, currentPrice)} | R:R=${analysis.insight.riskRewardRatio}:1`,
    `【九維共振清單】`,
    factorLines,
  ].join('\n')
}

export function generateMonitorBotScript(
  symbol: string,
  timeframe: Timeframe,
  keyLevels: KeyLevel[]
): string {
  const levelNums = keyLevels.map((k) => k.price)
  const okxBarMap: Record<Timeframe, string> = {
    '15m': '15m',
    '1h': '1H',
    '4h': '4H',
    '1d': '1D',
    '1w': '1W',
    '1M': '1M',
  }
  return `#!/usr/bin/env python3
"""
AI 代理操盤員戰情室 — 自動盯盤推播腳本 (monitor_bot.py)
標的: ${symbol} | 週期: ${timeframe}

=== GitHub Actions 每 15 分鐘自動執行 YAML (.github/workflows/monitor_bot.yml) ===
name: AI Trading Monitor Bot
on:
  schedule:
    - cron: '*/15 * * * *'
  workflow_dispatch:
jobs:
  monitor:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: '3.11'
      - run: pip install requests
      - env:
          WEBHOOK_URL: \${{ secrets.WEBHOOK_URL }}
        run: python monitor_bot.py
===============================================================================
"""

import os
import json
import requests
from typing import List, Dict, Optional

SYMBOL = "${symbol}"
OKX_INST_ID = SYMBOL[:-4] + "-USDT" if SYMBOL.endswith("USDT") else SYMBOL
INTERVAL = "${timeframe}"
OKX_BAR = "${okxBarMap[timeframe]}"
KEY_LEVELS = ${JSON.stringify(levelNums)}
ALERT_HIGH = 75
ALERT_LOW = 25


def fetch_klines() -> List[Dict]:
    # 1. Binance primary
    try:
        r = requests.get(
            "https://data-api.binance.vision/api/v3/klines",
            params={"symbol": SYMBOL, "interval": INTERVAL, "limit": 250},
            timeout=12,
        )
        r.raise_for_status()
        data = r.json()
        if isinstance(data, list) and len(data) > 0:
            return [
                {
                    "time": int(k[0]) // 1000,
                    "open": float(k[1]),
                    "high": float(k[2]),
                    "low": float(k[3]),
                    "close": float(k[4]),
                    "volume": float(k[5]),
                }
                for k in data
            ]
    except Exception as exc:
        print(f"[WARN] Binance failed, switching to OKX: {exc}")

    # 2. OKX fallback
    r = requests.get(
        "https://www.okx.com/api/v5/market/candles",
        params={"instId": OKX_INST_ID, "bar": OKX_BAR, "limit": 250},
        timeout=12,
    )
    r.raise_for_status()
    rows = r.json().get("data", [])
    rows.reverse()
    return [
        {
            "time": int(row[0]) // 1000,
            "open": float(row[1]),
            "high": float(row[2]),
            "low": float(row[3]),
            "close": float(row[4]),
            "volume": float(row[5]),
        }
        for row in rows
    ]


def calc_ema(values: List[float], period: int) -> Optional[float]:
    if len(values) < period:
        return None
    k = 2 / (period + 1)
    ema = sum(values[:period]) / period
    for v in values[period:]:
        ema = v * k + ema * (1 - k)
    return ema


def calc_rsi(closes: List[float], period: int = 14) -> Optional[float]:
    if len(closes) <= period:
        return None
    gains = sum(max(closes[i] - closes[i - 1], 0.0) for i in range(1, period + 1)) / period
    losses = sum(max(closes[i - 1] - closes[i], 0.0) for i in range(1, period + 1)) / period
    for i in range(period + 1, len(closes)):
        diff = closes[i] - closes[i - 1]
        gains = (gains * (period - 1) + max(diff, 0.0)) / period
        losses = (losses * (period - 1) + max(-diff, 0.0)) / period
    return 100.0 if losses == 0 else 100.0 - 100.0 / (1.0 + gains / losses)


def run_check() -> None:
    candles = fetch_klines()
    closes = [c["close"] for c in candles]
    price = closes[-1]
    score = 50
    notes = []

    ema20, ema50 = calc_ema(closes, 20), calc_ema(closes, 50)
    if ema20 and ema50:
        if price > ema20 > ema50:
            score += 15
            notes.append("✅ EMA 多頭排列")
        elif price < ema20 < ema50:
            score -= 15
            notes.append("❌ EMA 空頭排列")

    rsi = calc_rsi(closes, 14)
    if rsi is not None:
        if rsi < 32:
            score += 10
            notes.append(f"✅ RSI 超賣 ({rsi:.1f})")
        elif rsi > 68:
            score -= 10
            notes.append(f"❌ RSI 超買 ({rsi:.1f})")

    if len(candles) > 21:
        avg_vol = sum(c["volume"] for c in candles[-21:-1]) / 20
        if avg_vol > 0 and candles[-1]["volume"] >= avg_vol * 2.0:
            is_bull = candles[-1]["close"] >= candles[-1]["open"]
            score += 10 if is_bull else -10
            notes.append(f"{'✅ 陽線' if is_bull else '❌ 陰線'}爆量 ({candles[-1]['volume']/avg_vol:.2f}x)")

    near = [lv for lv in KEY_LEVELS if lv > 0 and abs(price - lv) / lv <= 0.012]
    if near:
        nearest = min(near, key=lambda lv: abs(price - lv))
        score += 15 if price >= nearest else -15
        notes.append(f"🎯 逼近關鍵價位 {nearest}")

    score = max(0, min(100, score))
    msg = f"🚨 [{SYMBOL} {INTERVAL}] 現價: {price} | 共振分數: {score}/100\\n" + "\\n".join(notes)
    print(msg)

    webhook_url = os.getenv("WEBHOOK_URL", "").strip()
    if webhook_url and (score >= ALERT_HIGH or score <= ALERT_LOW or near):
        # 支援 Make.com / LINE Notify Gateway / Discord / Slack Webhook
        requests.post(
            webhook_url,
            json={"symbol": SYMBOL, "interval": INTERVAL, "price": price, "score": score, "text": msg, "content": msg},
            timeout=10,
        )


if __name__ == "__main__":
    run_check()
`
}
