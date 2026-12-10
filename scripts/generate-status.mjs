#!/usr/bin/env node
/**
 * AI 代理操盤員戰情室 — 機器可讀狀態出口生成器 & Webhook 推播引擎
 * 產出: public/status.json（部署後可於 https://<user>.github.io/ai-trading-war-room/status.json 讀取）
 *
 * 使用方式:
 *   node scripts/generate-status.mjs
 *   WEBHOOK_URL="https://..." node scripts/generate-status.mjs
 *
 * 鐵律:
 *   - 僅使用真實行情（Binance 優先，OKX 備援，Yahoo Finance 15m 抓取貝萊德 IBIT/ETHA）。
 *   - 若雙源皆失敗，明確標記 status: "error" 與 dataSource: "unavailable"，嚴禁混充模擬假數據。
 */

import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const PUBLIC_DIR = path.join(ROOT, 'public')
const KEY_LEVELS_PATH = path.join(PUBLIC_DIR, 'key-levels.json')
const STATUS_OUT_PATH = path.join(PUBLIC_DIR, 'status.json')

const SYMBOLS = ['BTCUSDT', 'ETHUSDT', 'SUIUSDT', 'SOLUSDT']
const TIMEFRAME = '4h'
const OKX_BAR = '4H'

function formatTaipeiTime(date = new Date()) {
  return date.toLocaleString('zh-TW', {
    timeZone: 'Asia/Taipei',
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

function getPrecision(price) {
  if (!Number.isFinite(price) || price <= 0) return 2
  if (price < 0.01) return 6
  if (price < 1) return 4
  if (price < 100) return 3
  return 2
}

function fmtPrice(val, refPrice) {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'N/A'
  const p = getPrecision(refPrice ?? val)
  return val.toFixed(p)
}

function fmtUsdtFlow(val) {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'N/A'
  const sign = val > 0 ? '+' : val < 0 ? '-' : ''
  const abs = Math.abs(val)
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(1)}K`
  return `${sign}$${abs.toFixed(0)}`
}

async function fetchJson(url, headers = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 10000)
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; AITradingWarRoom/2.0)',
        ...headers,
      },
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

async function loadKeyLevelsConfig() {
  try {
    const raw = await fs.readFile(KEY_LEVELS_PATH, 'utf8')
    const json = JSON.parse(raw)
    const out = {}
    for (const [sym, val] of Object.entries(json)) {
      if (sym.startsWith('_') || !Array.isArray(val)) continue
      out[sym.toUpperCase()] = val
        .map((entry, idx) => {
          if (typeof entry === 'number' && Number.isFinite(entry) && entry > 0) {
            return { id: `cfg-${sym}-${idx}`, price: entry, label: '設定檔關鍵位', isAuto: false }
          }
          if (entry && typeof entry.price === 'number' && entry.price > 0) {
            return {
              id: `cfg-${sym}-${idx}`,
              price: entry.price,
              label: entry.label || '設定檔關鍵位',
              isAuto: false,
            }
          }
          return null
        })
        .filter(Boolean)
    }
    return out
  } catch {
    return {}
  }
}

function parseBinanceKlines(rows) {
  return rows.map((k) => ({
    time: Math.floor(Number(k[0]) / 1000),
    open: Number.parseFloat(String(k[1])),
    high: Number.parseFloat(String(k[2])),
    low: Number.parseFloat(String(k[3])),
    close: Number.parseFloat(String(k[4])),
    volume: Number.parseFloat(String(k[5])),
  }))
}

function parseOkxCandles(rows) {
  return [...rows].reverse().map((r) => ({
    time: Math.floor(Number(r[0]) / 1000),
    open: Number.parseFloat(String(r[1])),
    high: Number.parseFloat(String(r[2])),
    low: Number.parseFloat(String(r[3])),
    close: Number.parseFloat(String(r[4])),
    volume: Number.parseFloat(String(r[5])),
  }))
}

function calcEma(candles, period) {
  if (candles.length < period) return []
  const k = 2 / (period + 1)
  let sum = 0
  for (let i = 0; i < period; i++) sum += candles[i].close
  let ema = sum / period
  const out = [{ time: candles[period - 1].time, value: ema }]
  for (let i = period; i < candles.length; i++) {
    ema = candles[i].close * k + ema * (1 - k)
    out.push({ time: candles[i].time, value: ema })
  }
  return out
}

function calcAtr(candles, period = 14) {
  if (candles.length <= period) return []
  const trs = []
  for (let i = 1; i < candles.length; i++) {
    const cur = candles[i]
    const prevClose = candles[i - 1].close
    trs.push(Math.max(cur.high - cur.low, Math.abs(cur.high - prevClose), Math.abs(cur.low - prevClose)))
  }
  let sum = 0
  for (let i = 0; i < period; i++) sum += trs[i]
  let atr = sum / period
  const out = [{ time: candles[period].time, value: atr }]
  for (let i = period; i < trs.length; i++) {
    atr = (atr * (period - 1) + trs[i]) / period
    out.push({ time: candles[i + 1].time, value: atr })
  }
  return out
}

function calcRsi(candles, period = 14) {
  if (candles.length <= period) return []
  let gains = 0
  let losses = 0
  for (let i = 1; i <= period; i++) {
    const diff = candles[i].close - candles[i - 1].close
    if (diff >= 0) gains += diff
    else losses -= diff
  }
  let avgGain = gains / period
  let avgLoss = losses / period
  const out = [
    {
      time: candles[period].time,
      value: avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss),
    },
  ]
  for (let i = period + 1; i < candles.length; i++) {
    const diff = candles[i].close - candles[i - 1].close
    avgGain = (avgGain * (period - 1) + Math.max(diff, 0)) / period
    avgLoss = (avgLoss * (period - 1) + Math.max(-diff, 0)) / period
    out.push({
      time: candles[i].time,
      value: avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss),
    })
  }
  return out
}

function calcBollinger(candles, period = 20, mult = 2) {
  if (candles.length < period) return []
  const out = []
  const bws = []
  for (let i = period - 1; i < candles.length; i++) {
    let sum = 0
    for (let j = i - period + 1; j <= i; j++) sum += candles[j].close
    const mean = sum / period
    let varSum = 0
    for (let j = i - period + 1; j <= i; j++) {
      const d = candles[j].close - mean
      varSum += d * d
    }
    const std = Math.sqrt(varSum / period)
    const upper = mean + mult * std
    const lower = mean - mult * std
    const bw = mean > 0 ? ((upper - lower) / mean) * 100 : 0
    bws.push(bw)
    const recentBws = bws.slice(-20)
    const minBw = Math.min(...recentBws)
    const pctB = upper > lower ? (candles[i].close - lower) / (upper - lower) : 0.5
    out.push({
      time: candles[i].time,
      upper,
      middle: mean,
      lower,
      bandwidthPct: bw,
      percentB: pctB,
      isSqueeze: bws.length >= 10 && bw <= minBw * 1.15 && bw < 6.5,
    })
  }
  return out
}

function computeAutoKeyLevels(candles, symbol) {
  if (candles.length < 30) return []
  const recent = candles.slice(-180)
  const price = recent[recent.length - 1].close
  const prec = getPrecision(price)
  const round = (p) => Number(p.toFixed(prec))
  const swingHighs = []
  const swingLows = []
  const win = 5
  for (let i = win; i < recent.length - win; i++) {
    let isH = true
    let isL = true
    for (let j = i - win; j <= i + win; j++) {
      if (j === i) continue
      if (recent[j].high > recent[i].high) isH = false
      if (recent[j].low < recent[i].low) isL = false
      if (!isH && !isL) break
    }
    if (isH) swingHighs.push(recent[i].high)
    if (isL) swingLows.push(recent[i].low)
  }
  const dedupe = (arr) => {
    const out = []
    for (const p of arr) {
      if (!out.some((e) => Math.abs(e - p) / Math.max(e, 1e-9) < 0.015)) out.push(p)
    }
    return out
  }
  const res = dedupe(swingHighs.filter((p) => p > price * 1.005).sort((a, b) => a - b)).slice(0, 2)
  const sup = dedupe(swingLows.filter((p) => p < price * 0.995).sort((a, b) => b - a)).slice(0, 2)
  return [
    ...res.map((p, idx) => ({
      id: `auto-res-${symbol}-${idx + 1}`,
      price: round(p),
      label: idx === 0 ? '自動壓力 R1 (近波段高)' : '自動壓力 R2 (前波段高)',
      isAuto: true,
    })),
    ...sup.map((p, idx) => ({
      id: `auto-sup-${symbol}-${idx + 1}`,
      price: round(p),
      label: idx === 0 ? '自動支撐 S1 (近波段低)' : '自動支撐 S2 (前波段低)',
      isAuto: true,
    })),
  ]
}

function detectUnmitigatedFvgs(candles, lookback = 60) {
  const start = Math.max(2, candles.length - lookback)
  const fvgs = []
  for (let i = start; i < candles.length; i++) {
    const prev2 = candles[i - 2]
    const cur = candles[i]
    if (cur.low > prev2.high) {
      let mitigated = false
      for (let j = i + 1; j < candles.length; j++) {
        if (candles[j].low <= prev2.high) {
          mitigated = true
          break
        }
      }
      if (!mitigated) fvgs.push({ type: 'bullish', bottom: prev2.high, top: cur.low, time: cur.time })
    } else if (cur.high < prev2.low) {
      let mitigated = false
      for (let j = i + 1; j < candles.length; j++) {
        if (candles[j].high >= prev2.low) {
          mitigated = true
          break
        }
      }
      if (!mitigated) fvgs.push({ type: 'bearish', bottom: cur.high, top: prev2.low, time: cur.time })
    }
  }
  return fvgs
}

function evaluateMacro(dailyCandles) {
  const ema20 = calcEma(dailyCandles, 20)
  const ema50 = calcEma(dailyCandles, 50)
  if (!ema20.length || !ema50.length || !dailyCandles.length) {
    return { trend: 'neutral', detail: '日線樣本不足' }
  }
  const price = dailyCandles[dailyCandles.length - 1].close
  const e20 = ema20[ema20.length - 1].value
  const e50 = ema50[ema50.length - 1].value
  if (price > e20 && e20 > e50) {
    return { trend: 'bullish', detail: '日線多頭排列 (Price > 1D EMA20 > EMA50)' }
  }
  if (price < e20 && e20 < e50) {
    return { trend: 'bearish', detail: '日線空頭排列 (Price < 1D EMA20 < EMA50)' }
  }
  return { trend: 'neutral', detail: '日線震盪整理 (1D 均線尚未單邊發散)' }
}

async function fetchCapitalFlows() {
  const nowStr = formatTaipeiTime()
  const loadSpot = async (sym) => {
    try {
      const [raw1h, raw15m] = await Promise.all([
        fetchJson(`https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=1h&limit=24`),
        fetchJson(`https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=15m&limit=4`),
      ])
      const parse = (k) => {
        const quoteVol = Number.parseFloat(String(k[7] ?? '0'))
        const buyQuote = Number.parseFloat(String(k[10] ?? '0'))
        return { quoteVol, buyQuote, net: buyQuote - Math.max(0, quoteVol - buyQuote) }
      }
      const r1h = raw1h.map(parse)
      const r15m = raw15m.map(parse)
      const latest1h = r1h[r1h.length - 1]
      const net15m = r15m[r15m.length - 1]?.net ?? 0
      const net1h = latest1h?.net ?? 0
      const net4h = r1h.slice(-4).reduce((a, b) => a + b.net, 0)
      const net24h = r1h.reduce((a, b) => a + b.net, 0)
      const buyRatio1h = latest1h && latest1h.quoteVol > 0 ? (latest1h.buyQuote / latest1h.quoteVol) * 100 : 50
      const thr = sym === 'BTCUSDT' ? 2_000_000 : 800_000
      return {
        symbol: sym,
        status: 'ok',
        direction: net1h > thr ? 'inflow' : net1h < -thr ? 'outflow' : 'neutral',
        net15mUsd: Math.round(net15m),
        net1hUsd: Math.round(net1h),
        net4hUsd: Math.round(net4h),
        net24hUsd: Math.round(net24h),
        buyRatio1hPct: Number(buyRatio1h.toFixed(1)),
        source: 'Binance 現貨 K 線 (data-api.binance.vision)',
        methodology: '主動買盤淨額 = TakerBuyQuoteVol - TakerSellQuoteVol（15m 含未收盤滾動 K 線；共振驗證採 4H）',
        updatedAtUTC8: nowStr,
      }
    } catch (err) {
      return {
        symbol: sym,
        status: 'error',
        error: err instanceof Error ? err.message : 'fetch failed',
        source: 'Binance 現貨 K 線 (data-api.binance.vision)',
        updatedAtUTC8: nowStr,
      }
    }
  }

  const loadEtf = async (ticker) => {
    try {
      const json = await fetchJson(
        `https://query1.finance.yahoo.com/v8/finance/chart/${ticker}?interval=15m&range=5d`
      )
      const res = json?.chart?.result?.[0]
      const meta = res?.meta
      const ts = res?.timestamp ?? []
      const q = res?.indicators?.quote?.[0]
      const bars = []
      for (let i = 0; i < ts.length; i++) {
        const o = q?.open?.[i]
        const h = q?.high?.[i]
        const l = q?.low?.[i]
        const c = q?.close?.[i]
        const v = q?.volume?.[i]
        if ([o, h, l, c, v].some((x) => typeof x !== 'number' || !Number.isFinite(x)) || v <= 0) continue
        const dv = c * v
        const mfm = h > l ? ((c - l) - (h - c)) / (h - l) : c >= o ? 0.5 : -0.5
        bars.push({ net: dv * mfm, dv })
      }
      const dayBars = bars.slice(-26)
      const netIntraday = dayBars.reduce((a, b) => a + b.net, 0)
      const dollarVolume1d = dayBars.reduce((a, b) => a + b.dv, 0)
      const net5d = bars.reduce((a, b) => a + b.net, 0)
      const price = meta?.regularMarketPrice ?? 0
      const prevClose = meta?.chartPreviousClose ?? price
      const changePct = prevClose > 0 ? ((price - prevClose) / prevClose) * 100 : 0
      const dirThr = ticker === 'IBIT' ? 8_000_000 : 2_500_000
      const largeThr = ticker === 'IBIT' ? 50_000_000 : 15_000_000
      return {
        ticker,
        underlying: ticker === 'IBIT' ? 'BTC' : 'ETH',
        status: 'ok',
        direction: netIntraday > dirThr ? 'inflow' : netIntraday < -dirThr ? 'outflow' : 'neutral',
        price: Number(price.toFixed(2)),
        changePct: Number(changePct.toFixed(2)),
        netIntradayUsd: Math.round(netIntraday),
        net5dUsd: Math.round(net5d),
        dollarVolume1dUsd: Math.round(dollarVolume1d),
        isLargeAlert: Math.abs(netIntraday) >= largeThr,
        source: 'Yahoo Finance 15m (query1.finance.yahoo.com)',
        methodology: '美股 15m 盤中 Chaikin Money Flow 量價定向資金流估算（非官方 T+1 申贖淨流入）',
        updatedAtUTC8: nowStr,
      }
    } catch (err) {
      return {
        ticker,
        underlying: ticker === 'IBIT' ? 'BTC' : 'ETH',
        status: 'error',
        error: err instanceof Error ? err.message : 'fetch failed',
        source: 'Yahoo Finance 15m (query1.finance.yahoo.com)',
        updatedAtUTC8: nowStr,
      }
    }
  }

  const [btc, eth, ibit, etha] = await Promise.all([
    loadSpot('BTCUSDT'),
    loadSpot('ETHUSDT'),
    loadEtf('IBIT'),
    loadEtf('ETHA'),
  ])
  return { btc, eth, ibit, etha }
}

async function analyzeSymbol(symbol, configLevels, capitalFlow) {
  let candles = []
  let dailyCandles = []
  let ticker = null
  let dataSource = 'unavailable'

  try {
    const [rawK, rawT, rawD] = await Promise.all([
      fetchJson(`https://data-api.binance.vision/api/v3/klines?symbol=${symbol}&interval=${TIMEFRAME}&limit=250`),
      fetchJson(`https://data-api.binance.vision/api/v3/ticker/24hr?symbol=${symbol}`).catch(() => null),
      fetchJson(`https://data-api.binance.vision/api/v3/klines?symbol=${symbol}&interval=1d&limit=60`).catch(() => null),
    ])
    candles = parseBinanceKlines(rawK)
    dailyCandles = rawD ? parseBinanceKlines(rawD) : candles
    if (rawT) {
      ticker = {
        change24hPct: Number.parseFloat(rawT.priceChangePercent),
        high24h: Number.parseFloat(rawT.highPrice),
        low24h: Number.parseFloat(rawT.lowPrice),
      }
    }
    dataSource = 'binance'
  } catch {
    try {
      const okxId = symbol.replace(/USDT$/, '-USDT')
      const [rawOkx, rawOkxT, rawOkxD] = await Promise.all([
        fetchJson(`https://www.okx.com/api/v5/market/candles?instId=${okxId}&bar=${OKX_BAR}&limit=250`),
        fetchJson(`https://www.okx.com/api/v5/market/ticker?instId=${okxId}`).catch(() => null),
        fetchJson(`https://www.okx.com/api/v5/market/candles?instId=${okxId}&bar=1D&limit=60`).catch(() => null),
      ])
      candles = parseOkxCandles(rawOkx.data ?? [])
      dailyCandles = rawOkxD?.data ? parseOkxCandles(rawOkxD.data) : candles
      const t = rawOkxT?.data?.[0]
      if (t) {
        const last = Number.parseFloat(t.last)
        const open = Number.parseFloat(t.open24h)
        ticker = {
          change24hPct: open > 0 ? ((last - open) / open) * 100 : 0,
          high24h: Number.parseFloat(t.high24h),
          low24h: Number.parseFloat(t.low24h),
        }
      }
      dataSource = 'okx'
    } catch (err) {
      return {
        symbol,
        timeframe: TIMEFRAME,
        status: 'error',
        dataSource: 'unavailable',
        error: `Binance 與 OKX 皆無法取得真實數據 (${err instanceof Error ? err.message : 'unknown'})`,
        lastRealDataAtUTC8: null,
      }
    }
  }

  const nowStr = formatTaipeiTime()
  const latest = candles[candles.length - 1]
  const prev = candles[candles.length - 2] ?? latest
  const price = latest.close
  const isBullBar = latest.close >= latest.open
  const macro = evaluateMacro(dailyCandles)

  const ema20s = calcEma(candles, 20)
  const ema50s = calcEma(candles, 50)
  const ema200s = calcEma(candles, 200)
  const atrs = calcAtr(candles, 14)
  const rsis = calcRsi(candles, 14)
  const bbs = calcBollinger(candles, 20, 2)
  const fvgs = detectUnmitigatedFvgs(candles, 60)

  const ema20 = ema20s[ema20s.length - 1]?.value ?? null
  const ema50 = ema50s[ema50s.length - 1]?.value ?? null
  const ema200 = ema200s[ema200s.length - 1]?.value ?? null
  const atr14 = atrs[atrs.length - 1]?.value ?? price * 0.015
  const rsi14 = rsis[rsis.length - 1]?.value ?? null
  const rsiPrev = rsis[rsis.length - 2]?.value ?? null
  const bb = bbs[bbs.length - 1] ?? null
  const bbPrev = bbs[bbs.length - 2] ?? null

  const avgVol20 =
    candles.length > 21
      ? candles.slice(-21, -1).reduce((a, c) => a + c.volume, 0) / 20
      : latest.volume
  const volMult = avgVol20 > 0 ? latest.volume / avgVol20 : 1
  const prevVolMult = avgVol20 > 0 ? prev.volume / avgVol20 : 1

  const slice100 = candles.slice(-100)
  const hi100 = Math.max(...slice100.map((c) => c.high))
  const lo100 = Math.min(...slice100.map((c) => c.low))
  const hiIdx = slice100.findIndex((c) => c.high === hi100)
  const loIdx = slice100.findIndex((c) => c.low === lo100)
  const fib618 = hiIdx > loIdx ? hi100 - (hi100 - lo100) * 0.618 : lo100 + (hi100 - lo100) * 0.618

  const keyLevels = configLevels.length > 0 ? configLevels : computeAutoKeyLevels(candles, symbol)

  const factors = []
  let rawScore = 50
  let emaState = 'neutral'

  // 1. Macro (±10)
  const macroDelta = macro.trend === 'bullish' ? 10 : macro.trend === 'bearish' ? -10 : 0
  rawScore += macroDelta
  factors.push({
    id: 'macro',
    name: '日線宏觀方向',
    triggered: macroDelta !== 0,
    scoreDelta: macroDelta,
    maxDelta: 10,
    detail: macro.detail,
  })

  // 2. EMA (±10)
  let emaDelta = 0
  let emaDetail = '均線糾結震盪'
  if (ema20 !== null && ema50 !== null) {
    if (price > ema20 && ema20 > ema50) {
      emaState = 'bullish'
      emaDelta = 10
      emaDetail = `站上 EMA20 (${fmtPrice(ema20, price)}) 多頭排列`
    } else if (price < ema20 && ema20 < ema50) {
      emaState = 'bearish'
      emaDelta = -10
      emaDetail = `跌破 EMA20 (${fmtPrice(ema20, price)}) 空頭排列`
    }
  }
  rawScore += emaDelta
  factors.push({
    id: 'ema',
    name: 'EMA 趨勢排列',
    triggered: emaDelta !== 0,
    scoreDelta: emaDelta,
    maxDelta: 10,
    detail: emaDetail,
  })

  // 3. FVG (±15)
  const hitBullFvg = fvgs.find((f) => f.type === 'bullish' && price >= f.bottom && price <= f.top)
  const hitBearFvg = fvgs.find((f) => f.type === 'bearish' && price >= f.bottom && price <= f.top)
  const fvgDelta = hitBullFvg ? 15 : hitBearFvg ? -15 : 0
  rawScore += fvgDelta
  factors.push({
    id: 'fvg',
    name: 'FVG 缺口回踩',
    triggered: fvgDelta !== 0,
    scoreDelta: fvgDelta,
    maxDelta: 15,
    detail: hitBullFvg
      ? `回踩看漲 FVG (${fmtPrice(hitBullFvg.bottom, price)}~${fmtPrice(hitBullFvg.top, price)})`
      : hitBearFvg
        ? `反彈測試看跌 FVG (${fmtPrice(hitBearFvg.bottom, price)}~${fmtPrice(hitBearFvg.top, price)})`
        : '未觸及未回補 FVG',
  })

  // 4. Volume Spike (±10)
  let volDelta = 0
  let volDetail = `量能溫和 (${volMult.toFixed(2)}x)`
  const spikeBar = volMult >= 2.0 ? { c: latest, m: volMult } : prevVolMult >= 2.0 ? { c: prev, m: prevVolMult } : null
  if (spikeBar) {
    const bull = spikeBar.c.close >= spikeBar.c.open
    volDelta = bull ? 10 : -10
    volDetail = `${bull ? '陽線' : '陰線'}爆量 ${spikeBar.m.toFixed(2)}x`
  }
  rawScore += volDelta
  factors.push({
    id: 'volume',
    name: '2 倍爆量異動',
    triggered: volDelta !== 0,
    scoreDelta: volDelta,
    maxDelta: 10,
    detail: volDetail,
  })

  // 5. RSI (±10 with turn check)
  let rsiDelta = 0
  let rsiDetail = rsi14 !== null ? `RSI ${rsi14.toFixed(1)} 位於中性區` : 'RSI 暖機中'
  if (rsi14 !== null) {
    const up = rsiPrev !== null ? rsi14 > rsiPrev : isBullBar
    const dn = rsiPrev !== null ? rsi14 < rsiPrev : !isBullBar
    if (rsi14 < 32 && (up || isBullBar)) {
      rsiDelta = 10
      rsiDetail = `RSI ${rsi14.toFixed(1)} 超賣勾頭回升`
    } else if (rsi14 > 68 && (dn || !isBullBar)) {
      rsiDelta = -10
      rsiDetail = `RSI ${rsi14.toFixed(1)} 超買轉弱承壓`
    }
  }
  rawScore += rsiDelta
  factors.push({
    id: 'rsi',
    name: 'RSI(14) 動能位階',
    triggered: rsiDelta !== 0,
    scoreDelta: rsiDelta,
    maxDelta: 10,
    detail: rsiDetail,
  })

  // 6. Fib 0.618 / Key Level (±15)
  const levelCandidates = [
    { label: 'Fib 0.618', price: fib618 },
    ...keyLevels.map((k) => ({ label: k.label || '關鍵位', price: k.price })),
  ]
  let closest = null
  for (const item of levelCandidates) {
    const dist = (Math.abs(price - item.price) / item.price) * 100
    if (!closest || dist < closest.dist) closest = { ...item, dist }
  }
  let klDelta = 0
  if (closest && closest.dist <= 1.2) {
    klDelta = price >= closest.price ? 15 : -15
  }
  rawScore += klDelta
  factors.push({
    id: 'keylevel',
    name: '0.618 / 關鍵位共振',
    triggered: klDelta !== 0,
    scoreDelta: klDelta,
    maxDelta: 15,
    detail: closest
      ? `距 ${closest.label} (${fmtPrice(closest.price, price)}) ${closest.dist.toFixed(2)}%`
      : '無關鍵位',
  })

  // 7. Wyckoff Spring/UTAD (±15)
  const recent30 = candles.slice(-34, -4)
  const priorLow = recent30.length ? Math.min(...recent30.map((c) => c.low)) : price
  const priorHigh = recent30.length ? Math.max(...recent30.map((c) => c.high)) : price
  let wyckoffDelta = 0
  let wyckoffDetail = '無明顯 Spring/UTAD 觸發'
  for (const c of candles.slice(-3)) {
    if (c.low < priorLow && c.close > priorLow && price >= priorLow) {
      wyckoffDelta = 15
      wyckoffDetail = `Wyckoff Spring 假跌破站回 ${fmtPrice(priorLow, price)}`
      break
    }
    if (c.high > priorHigh && c.close < priorHigh && price <= priorHigh) {
      wyckoffDelta = -15
      wyckoffDetail = `Wyckoff UTAD 假突破跌回 ${fmtPrice(priorHigh, price)}`
      break
    }
  }
  rawScore += wyckoffDelta
  factors.push({
    id: 'structure',
    name: '威科夫 / 諧波共振',
    triggered: wyckoffDelta !== 0,
    scoreDelta: wyckoffDelta,
    maxDelta: 15,
    detail: wyckoffDetail,
  })

  // 8. Bollinger Bands (±10)
  let bbDelta = 0
  let bbDetail = bb ? `通道內 (%B=${(bb.percentB * 100).toFixed(0)}%)` : 'BB 暖機中'
  if (bb) {
    const sq = Boolean(bb.isSqueeze || bbPrev?.isSqueeze)
    if (sq && price > bb.upper) {
      bbDelta = 10
      bbDetail = '布林收口後突破上軌'
    } else if (sq && price < bb.lower) {
      bbDelta = -10
      bbDetail = '布林收口後跌破下軌'
    } else if (bb.percentB <= 0.05 && isBullBar) {
      bbDelta = 10
      bbDetail = `回踩下軌收紅 (%B=${(bb.percentB * 100).toFixed(0)}%)`
    } else if (bb.percentB >= 0.95 && !isBullBar) {
      bbDelta = -10
      bbDetail = `觸及上軌收黑 (%B=${(bb.percentB * 100).toFixed(0)}%)`
    }
  }
  rawScore += bbDelta
  factors.push({
    id: 'bb',
    name: '布林通道 BB(20,2)',
    triggered: bbDelta !== 0,
    scoreDelta: bbDelta,
    maxDelta: 10,
    detail: bbDetail,
  })

  // 9. Spot + BlackRock ETF Flow (±10)
  const isEth = symbol.startsWith('ETH')
  const spotF = isEth ? capitalFlow.eth : capitalFlow.btc
  const etfF = isEth ? capitalFlow.etha : capitalFlow.ibit
  const etfTicker = isEth ? 'ETHA' : 'IBIT'
  let flowDelta = 0
  let flowDetail = '資金流尚未同向共振'
  const spotOk = spotF?.status === 'ok'
  const etfOk = etfF?.status === 'ok'
  if (spotOk || etfOk) {
    const sDir = spotOk ? (spotF.net4hUsd > 0 ? 1 : spotF.net4hUsd < 0 ? -1 : 0) : 0
    const eDir = etfOk ? (etfF.direction === 'inflow' ? 1 : etfF.direction === 'outflow' ? -1 : 0) : 0
    if (sDir === 1 && eDir === 1) {
      flowDelta = 10
      flowDetail = `現貨 4H (${fmtUsdtFlow(spotF.net4hUsd)}) 與貝萊德 ${etfTicker} (${fmtUsdtFlow(etfF.netIntradayUsd)}) 同步淨流入`
    } else if (sDir === -1 && eDir === -1) {
      flowDelta = -10
      flowDetail = `現貨 4H (${fmtUsdtFlow(spotF.net4hUsd)}) 與貝萊德 ${etfTicker} (${fmtUsdtFlow(etfF.netIntradayUsd)}) 同步淨流出`
    } else if (etfOk && etfF.isLargeAlert) {
      flowDelta = etfF.netIntradayUsd >= 0 ? 5 : -5
      flowDetail = `貝萊德 ${etfTicker} 大額${flowDelta > 0 ? '流入' : '流出'} (${fmtUsdtFlow(etfF.netIntradayUsd)})`
    }
  } else {
    flowDetail = '資金流來源連線失敗（不計分）'
  }
  rawScore += flowDelta
  factors.push({
    id: 'capital_flow',
    name: `資金流 / 貝萊德 ${etfTicker}`,
    triggered: flowDelta !== 0,
    scoreDelta: flowDelta,
    maxDelta: 10,
    detail: flowDetail,
  })

  // Double-Trend Falling Knife Guard
  if (macro.trend === 'bearish' && emaState === 'bearish' && wyckoffDelta <= 0 && rawScore > 58) rawScore = 58
  if (macro.trend === 'bullish' && emaState === 'bullish' && wyckoffDelta >= 0 && rawScore < 42) rawScore = 42

  const score = Math.max(0, Math.min(100, rawScore))
  const biasLabel =
    score >= 75 ? '強力看多' : score >= 60 ? '偏多觀察' : score >= 41 ? '震盪觀望' : score >= 26 ? '偏空警戒' : '強力看空'

  // Tactical Plan
  const recent20 = candles.slice(-20)
  const recent60 = candles.slice(-60)
  const low20 = Math.min(...recent20.map((c) => c.low))
  const high20 = Math.max(...recent20.map((c) => c.high))
  const high60 = Math.max(...recent60.map((c) => c.high))
  const low60 = Math.min(...recent60.map((c) => c.low))

  let tacticalPlan
  if (score >= 60) {
    const entryLow = price - atr14 * 0.4
    const entryHigh = price
    const entryMid = (entryLow + entryHigh) / 2
    let sl = Math.min(low20, entryLow) * 0.992
    if (sl >= entryMid || sl <= 0) sl = entryMid - atr14 * 1.5
    let tp = high60 > entryMid * 1.004 ? high60 : entryMid + atr14 * 3.0
    const rr = Number(((tp - entryMid) / Math.max(entryMid - sl, atr14 * 0.25)).toFixed(2))
    tacticalPlan = {
      action: score >= 75 ? '順勢做多 / 回踩分批建倉' : '左側分批試單 / 回踩做多',
      bias: 'bullish',
      entryZone: `${fmtPrice(entryLow, price)} ~ ${fmtPrice(entryHigh, price)}`,
      entryMid: Number(fmtPrice(entryMid, price)),
      stopLoss: Number(fmtPrice(sl, price)),
      target: Number(fmtPrice(tp, price)),
      riskRewardRatio: rr,
    }
  } else if (score <= 40) {
    const entryLow = price
    const entryHigh = price + atr14 * 0.4
    const entryMid = (entryLow + entryHigh) / 2
    let sl = Math.max(high20, entryHigh) * 1.008
    if (sl <= entryMid) sl = entryMid + atr14 * 1.5
    let tp = low60 < entryMid * 0.996 && low60 > 0 ? low60 : Math.max(entryMid - atr14 * 3.0, entryMid * 0.1)
    const rr = Number(((entryMid - tp) / Math.max(sl - entryMid, atr14 * 0.25)).toFixed(2))
    tacticalPlan = {
      action: score <= 25 ? '順勢偏空 / 反彈破位做空' : '反彈減倉 / 順勢偏空',
      bias: 'bearish',
      entryZone: `${fmtPrice(entryLow, price)} ~ ${fmtPrice(entryHigh, price)}`,
      entryMid: Number(fmtPrice(entryMid, price)),
      stopLoss: Number(fmtPrice(sl, price)),
      target: Number(fmtPrice(tp, price)),
      riskRewardRatio: rr,
    }
  } else {
    const sl = low20 < price ? low20 * 0.992 : price - atr14 * 1.5
    const tp = high20 > price * 1.004 ? high20 : price + atr14 * 3.0
    const rr = Number(((tp - price) / Math.max(price - sl, atr14 * 0.25)).toFixed(2))
    tacticalPlan = {
      action: '結構混沌 / 空倉觀望',
      bias: 'neutral',
      entryZone: `箱體觀察 ${fmtPrice(low20, price)} ~ ${fmtPrice(high20, price)}`,
      entryMid: Number(fmtPrice(price, price)),
      stopLoss: Number(fmtPrice(sl, price)),
      target: Number(fmtPrice(tp, price)),
      riskRewardRatio: rr,
    }
  }

  const summaryText = `[${symbol} ${TIMEFRAME}] 現價 ${fmtPrice(price, price)} | 共振 ${score}/100 (${biasLabel}) | 來源: ${dataSource} | 建議: ${tacticalPlan.action} | 進場: ${tacticalPlan.entryZone} | 止損: ${tacticalPlan.stopLoss} | 目標: ${tacticalPlan.target} | R:R=${tacticalPlan.riskRewardRatio}:1`

  return {
    symbol,
    timeframe: TIMEFRAME,
    status: 'ok',
    dataSource,
    lastRealDataAtUTC8: nowStr,
    price: Number(fmtPrice(price, price)),
    change24hPct: ticker ? Number(ticker.change24hPct.toFixed(2)) : null,
    high24h: ticker ? Number(fmtPrice(ticker.high24h, price)) : null,
    low24h: ticker ? Number(fmtPrice(ticker.low24h, price)) : null,
    macroTrend: macro.trend,
    macroDetail: macro.detail,
    indicators: {
      ema20: ema20 !== null ? Number(fmtPrice(ema20, price)) : null,
      ema50: ema50 !== null ? Number(fmtPrice(ema50, price)) : null,
      ema200: ema200 !== null ? Number(fmtPrice(ema200, price)) : null,
      rsi14: rsi14 !== null ? Number(rsi14.toFixed(1)) : null,
      atr14: Number(fmtPrice(atr14, price)),
      bbPercentB: bb ? Number((bb.percentB * 100).toFixed(1)) : null,
      fib618: Number(fmtPrice(fib618, price)),
    },
    resonanceScore: score,
    biasLabel,
    factors,
    tacticalPlan,
    keyLevels,
    summaryText,
  }
}

async function main() {
  const keyLevelsConfig = await loadKeyLevelsConfig()
  const capitalFlow = await fetchCapitalFlows()

  const results = await Promise.all(
    SYMBOLS.map((sym) => analyzeSymbol(sym, keyLevelsConfig[sym] ?? [], capitalFlow))
  )

  const symbolsMap = {}
  const alerts = []
  for (const r of results) {
    symbolsMap[r.symbol] = r
    if (r.status === 'ok' && (r.resonanceScore >= 72 || r.resonanceScore <= 28)) {
      alerts.push({
        type: 'resonance',
        symbol: r.symbol,
        score: r.resonanceScore,
        biasLabel: r.biasLabel,
        message: r.summaryText,
      })
    }
  }

  if (capitalFlow.ibit?.status === 'ok' && capitalFlow.ibit.isLargeAlert) {
    alerts.push({
      type: 'etf_flow',
      source: 'IBIT',
      amountUsd: capitalFlow.ibit.netIntradayUsd,
      message: `貝萊德 IBIT 盤中大額資金流 ${fmtUsdtFlow(capitalFlow.ibit.netIntradayUsd)}`,
    })
  }
  if (capitalFlow.etha?.status === 'ok' && capitalFlow.etha.isLargeAlert) {
    alerts.push({
      type: 'etf_flow',
      source: 'ETHA',
      amountUsd: capitalFlow.etha.netIntradayUsd,
      message: `貝萊德 ETHA 盤中大額資金流 ${fmtUsdtFlow(capitalFlow.etha.netIntradayUsd)}`,
    })
  }

  const now = new Date()
  const statusPayload = {
    schemaVersion: '2.0',
    generatedAt: now.toISOString(),
    generatedAtUTC8: formatTaipeiTime(now),
    note: '機器可讀即時監控出口（僅真實數據，雙源失敗時標記 status=error 不混充模擬數據）',
    paperTradingDefaults: {
      initialBalanceUsdt: 10000,
      marginPercent: 25,
      leverage: 3,
      longThreshold: 72,
      shortThreshold: 28,
      minRR: 2.0,
      feeRatePerSide: 0.0005,
    },
    symbols: symbolsMap,
    capitalFlow,
    alerts,
  }

  await fs.mkdir(PUBLIC_DIR, { recursive: true })
  await fs.writeFile(STATUS_OUT_PATH, JSON.stringify(statusPayload, null, 2), 'utf8')
  console.log(`[OK] Wrote ${STATUS_OUT_PATH} (${statusPayload.generatedAtUTC8}), alerts=${alerts.length}`)

  const webhookUrl = (process.env.WEBHOOK_URL || '').trim()
  if (webhookUrl && alerts.length > 0) {
    const text = [
      `🚨 **AI 代理操盤員戰情室警報** (${statusPayload.generatedAtUTC8})`,
      ...alerts.map((a) => `• ${a.message}`),
    ].join('\n')
    try {
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: text,
          text,
          generatedAtUTC8: statusPayload.generatedAtUTC8,
          alerts,
          symbols: symbolsMap,
        }),
      })
      console.log(`[WEBHOOK] Sent ${alerts.length} alert(s), HTTP ${res.status}`)
    } catch (err) {
      console.error('[WEBHOOK] Failed:', err)
    }
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
