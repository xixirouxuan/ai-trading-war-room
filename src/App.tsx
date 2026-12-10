import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import {
  Activity,
  AlertTriangle,
  Bell,
  BellOff,
  Camera,
  Clock,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  X,
} from 'lucide-react'
import { ChartPanel, type ChartPanelHandle } from './components/ChartPanel'
import { CoPilotChat } from './components/CoPilotChat'
import { PaperTradingPanel } from './components/PaperTradingPanel'
import { ResonancePanel } from './components/ResonancePanel'
import type {
  AssetCapitalFlow,
  BlackRockEtfFlow,
  Candle,
  CapitalFlowSnapshot,
  DataSourceMode,
  DrawingItem,
  FlowAlertItem,
  IndicatorToggles,
  KeyLevel,
  MacroTrend,
  PaperAccountState,
  PaperConfig,
  PaperSide,
  ResonanceResult,
  Ticker24h,
  Timeframe,
} from './types'
import {
  analyzeResonance,
  DEFAULT_KEY_LEVELS,
  DEFAULT_SYMBOLS,
  evaluateDailyMacroTrend,
  formatPrice,
  formatUsdtFlow,
  TIMEFRAME_SECONDS,
  TIMEFRAMES,
} from './utils/indicators'
import {
  closePaperPosition,
  createDefaultPaperAccount,
  evaluateAutoEntry,
  evaluatePositionExitOnTick,
  loadPaperAccount,
  openPaperPosition,
  resolveProtectiveLevels,
  savePaperAccount,
} from './utils/paperTrading'

const STORAGE_SYMBOLS = 'tv_copilot_v2_symbols'
const STORAGE_DRAWINGS = 'tv_copilot_v2_drawings'

const IS_DEV = import.meta.env.DEV

const OKX_BAR_MAP: Record<Timeframe, string> = {
  '15m': '15m',
  '1h': '1H',
  '4h': '4H',
  '1d': '1D',
  '1w': '1W',
  '1M': '1M',
}

const SIM_BASE_PRICES: Record<string, number> = {
  BTCUSDT: 64000,
  ETHUSDT: 2650,
  SUIUSDT: 1.85,
  SOLUSDT: 145,
}

type SidebarTab = 'resonance' | 'copilot' | 'paper'

function loadStoredSymbols(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_SYMBOLS)
    if (!raw) return [...DEFAULT_SYMBOLS]
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return [...DEFAULT_SYMBOLS]
    const clean = parsed.filter((s): s is string => typeof s === 'string' && /^[A-Z0-9]{4,16}$/.test(s))
    return clean.length > 0 ? Array.from(new Set(clean)) : [...DEFAULT_SYMBOLS]
  } catch {
    return [...DEFAULT_SYMBOLS]
  }
}

function buildDefaultDrawings(): Record<string, DrawingItem[]> {
  const nowSec = Math.floor(Date.now() / 1000)
  const seeded: Record<string, DrawingItem[]> = {}
  for (const [sym, levels] of Object.entries(DEFAULT_KEY_LEVELS)) {
    seeded[sym] = levels.map((kl) => ({
      id: kl.id,
      type: 'hline',
      points: [{ time: nowSec, price: kl.price }],
      color: '#3b82f6',
      lineWidth: 1,
      lineStyle: 'dashed',
      text: kl.label,
    }))
  }
  return seeded
}

function loadStoredDrawings(): Record<string, DrawingItem[]> {
  const defaults = buildDefaultDrawings()
  try {
    const raw = localStorage.getItem(STORAGE_DRAWINGS)
    if (!raw) return defaults
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return defaults
    const out: Record<string, DrawingItem[]> = { ...defaults }
    for (const [sym, list] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(list)) {
        out[sym] = list.filter(
          (d): d is DrawingItem =>
            typeof d === 'object' &&
            d !== null &&
            typeof (d as DrawingItem).id === 'string' &&
            typeof (d as DrawingItem).type === 'string' &&
            Array.isArray((d as DrawingItem).points) &&
            (d as DrawingItem).points.length > 0 &&
            (d as DrawingItem).points.every(
              (pt) =>
                typeof pt?.time === 'number' &&
                Number.isFinite(pt.time) &&
                typeof pt?.price === 'number' &&
                Number.isFinite(pt.price)
            )
        )
      }
    }
    return out
  } catch {
    return defaults
  }
}

function normalizeSymbolInput(raw: string): string | null {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (!cleaned || cleaned.length < 2) return null
  if (cleaned.endsWith('USDT')) return cleaned
  return `${cleaned}USDT`
}

function toOkxInstId(symbol: string): string {
  return symbol.replace(/USDT$/, '-USDT')
}

function dedupeAndSortCandles(list: Candle[]): Candle[] {
  const map = new Map<number, Candle>()
  for (const c of list) {
    if (
      Number.isFinite(c.time) &&
      Number.isFinite(c.open) &&
      Number.isFinite(c.high) &&
      Number.isFinite(c.low) &&
      Number.isFinite(c.close)
    ) {
      map.set(c.time, c)
    }
  }
  return Array.from(map.values()).sort((a, b) => a.time - b.time)
}

async function fetchJsonCascade<T>(
  urls: string[],
  signal: AbortSignal,
  validator: (data: unknown) => data is T
): Promise<T> {
  let lastErr: unknown = null
  for (const url of urls) {
    try {
      const res = await fetch(url, { signal })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const ct = res.headers.get('content-type') ?? ''
      if (!ct.includes('application/json')) throw new Error('Non-JSON response')
      const json: unknown = await res.json()
      if (!validator(json)) throw new Error('Invalid JSON structure')
      return json
    } catch (err) {
      if (signal.aborted) throw err
      lastErr = err
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('All endpoints failed')
}

function getBinanceUrls(path: string): string[] {
  return IS_DEV
    ? [`/binance-api${path}`, `https://data-api.binance.vision${path}`]
    : [`https://data-api.binance.vision${path}`, `https://api.binance.com${path}`]
}

function getOkxUrls(path: string): string[] {
  return IS_DEV
    ? [`/okx-api${path}`, `https://www.okx.com${path}`]
    : [`https://www.okx.com${path}`]
}

function isBinanceKlines(data: unknown): data is unknown[][] {
  return Array.isArray(data) && data.length > 0 && Array.isArray(data[0])
}

function isBinanceTicker(
  data: unknown
): data is { lastPrice: string; priceChangePercent: string; highPrice: string; lowPrice: string; openPrice: string } {
  return typeof data === 'object' && data !== null && !Array.isArray(data) && 'openPrice' in data
}

function isOkxResponse(data: unknown): data is { code: string; data: string[][] } {
  return (
    typeof data === 'object' &&
    data !== null &&
    Array.isArray((data as { data?: unknown }).data) &&
    (data as { data: unknown[] }).data.length > 0
  )
}

function isOkxTickerResponse(
  data: unknown
): data is { code: string; data: Array<{ last: string; open24h: string; high24h: string; low24h: string }> } {
  return (
    typeof data === 'object' &&
    data !== null &&
    Array.isArray((data as { data?: unknown }).data) &&
    (data as { data: unknown[] }).data.length > 0
  )
}

function parseBinanceKlines(raw: unknown[][]): Candle[] {
  return raw.map((k) => ({
    time: Math.floor(Number(k[0]) / 1000),
    open: Number.parseFloat(String(k[1])),
    high: Number.parseFloat(String(k[2])),
    low: Number.parseFloat(String(k[3])),
    close: Number.parseFloat(String(k[4])),
    volume: Number.parseFloat(String(k[5])),
  }))
}

function parseOkxCandles(rows: string[][]): Candle[] {
  return [...rows].reverse().map((row) => ({
    time: Math.floor(Number(row[0]) / 1000),
    open: Number.parseFloat(row[1]),
    high: Number.parseFloat(row[2]),
    low: Number.parseFloat(row[3]),
    close: Number.parseFloat(row[4]),
    volume: Number.parseFloat(row[5]),
  }))
}

/**
 * Generate simulated candles (initial 300 bars or 200-bar historical prepend)
 */
function generateSimulatedCandles(
  symbol: string,
  timeframe: Timeframe,
  count: number,
  endBeforeTime?: number,
  targetClosePrice?: number
): Candle[] {
  const base = targetClosePrice ?? SIM_BASE_PRICES[symbol] ?? 100
  const stepSec = TIMEFRAME_SECONDS[timeframe]
  const nowSec = Math.floor(Date.now() / 1000)
  const lastBarTime =
    endBeforeTime !== undefined ? endBeforeTime - stepSec : nowSec - (nowSec % stepSec)

  let seed =
    symbol.split('').reduce((acc, ch) => acc + ch.charCodeAt(0) * 31, 1777) +
    (endBeforeTime ? Math.floor(endBeforeTime / stepSec) : 0)
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }

  let price = base * 0.93
  const baseVol =
    symbol === 'BTCUSDT' ? 2400 : symbol === 'ETHUSDT' ? 18000 : symbol === 'SOLUSDT' ? 65000 : 850000
  const candles: Candle[] = []

  for (let i = 0; i < count; i++) {
    const time = lastBarTime - (count - 1 - i) * stepSec
    const wave = Math.sin(i / 17) * 0.0065 + Math.cos(i / 39) * 0.0045
    const noise = (rand() - 0.485) * 0.014
    let deltaPct = wave + noise
    let volMult = 0.72 + rand() * 0.85

    if (endBeforeTime === undefined) {
      // Unmitigated bullish FVG impulse
      if (i === count - 32) {
        deltaPct = 0.025
        volMult = 2.75
      } else if (i === count - 31) {
        deltaPct = 0.013
        volMult = 1.6
      }
      // Unmitigated bearish FVG overhead
      if (i === count - 15) {
        deltaPct = -0.021
        volMult = 2.45
      }
      // Recent volume spike + Wyckoff Spring wick
      if (i === count - 3) {
        deltaPct = 0.014
        volMult = 2.6
      }
    }

    const open = price
    const close = Math.max(base * 0.35, open * (1 + deltaPct))
    const bodyHi = Math.max(open, close)
    const bodyLo = Math.min(open, close)
    const wickUp = bodyHi * (0.0018 + rand() * 0.0045)
    let wickDn = bodyLo * (0.0018 + rand() * 0.0045)

    // Inject Spring lower shadow on bar count - 3
    if (endBeforeTime === undefined && i === count - 3) {
      wickDn = bodyLo * 0.024
    }

    candles.push({
      time,
      open,
      high: bodyHi + wickUp,
      low: Math.max(base * 0.3, bodyLo - wickDn),
      close,
      volume: baseVol * volMult,
    })
    price = close
  }

  const scale = base / candles[candles.length - 1].close
  return candles.map((c) => ({
    time: c.time,
    open: c.open * scale,
    high: c.high * scale,
    low: c.low * scale,
    close: c.close * scale,
    volume: c.volume,
  }))
}

function playAlertChime(isBullish: boolean) {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const freqs = isBullish ? [587.33, 880] : [523.25, 392]
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.14)
      gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.14)
      gain.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + idx * 0.14 + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.14 + 0.28)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(ctx.currentTime + idx * 0.14)
      osc.stop(ctx.currentTime + idx * 0.14 + 0.3)
    })
    window.setTimeout(() => void ctx.close(), 700)
  } catch {
    // Ignore autoplay restriction if user hasn't interacted yet
  }
}

function computeCountdown(lastBarTime: number, timeframe: Timeframe): string {
  if (!lastBarTime || !Number.isFinite(lastBarTime)) return '--:--:--'
  const nowSec = Math.floor(Date.now() / 1000)
  let targetSec: number

  if (timeframe === '1M') {
    const d = new Date(nowSec * 1000)
    targetSec = Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, 0, 0, 0) / 1000)
  } else {
    const step = TIMEFRAME_SECONDS[timeframe]
    targetSec = lastBarTime + step
    while (targetSec <= nowSec) {
      targetSec += step
    }
  }

  const diff = Math.max(0, targetSec - nowSec)
  const days = Math.floor(diff / 86400)
  const hours = Math.floor((diff % 86400) / 3600)
  const mins = Math.floor((diff % 3600) / 60)
  const secs = diff % 60
  const hh = String(hours).padStart(2, '0')
  const mm = String(mins).padStart(2, '0')
  const ss = String(secs).padStart(2, '0')
  return days > 0 ? `${days}d ${hh}:${mm}:${ss}` : `${hh}:${mm}:${ss}`
}

function computeCapitalFlowFromKlines(
  symbol: 'BTCUSDT' | 'ETHUSDT',
  raw1h: unknown[][],
  raw15m: unknown[][]
): AssetCapitalFlow {
  const parseRow = (k: unknown[]) => {
    const time = Math.floor(Number(k[0]) / 1000)
    const quoteVol = Number.parseFloat(String(k[7] ?? '0'))
    const takerBuyQuote = Number.parseFloat(String(k[10] ?? '0'))
    const takerSellQuote = Math.max(0, quoteVol - takerBuyQuote)
    return { time, quoteVol, takerBuyQuote, net: takerBuyQuote - takerSellQuote }
  }

  const rows1h = raw1h.map(parseRow)
  const rows15m = raw15m.map(parseRow)

  const latest15m = rows15m[rows15m.length - 1]
  const latest1h = rows1h[rows1h.length - 1]
  const last4h = rows1h.slice(-4)

  const net15m = latest15m?.net ?? 0
  const net1h = latest1h?.net ?? 0
  const net4h = last4h.reduce((acc, r) => acc + r.net, 0)
  const net24h = rows1h.reduce((acc, r) => acc + r.net, 0)

  const buyRatio1h =
    latest1h && latest1h.quoteVol > 0 ? (latest1h.takerBuyQuote / latest1h.quoteVol) * 100 : 50
  const total24Quote = rows1h.reduce((acc, r) => acc + r.quoteVol, 0)
  const buy24Quote = rows1h.reduce((acc, r) => acc + r.takerBuyQuote, 0)
  const buyRatio24h = total24Quote > 0 ? (buy24Quote / total24Quote) * 100 : 50

  const threshold = symbol === 'BTCUSDT' ? 2_000_000 : 800_000
  const status: AssetCapitalFlow['status'] =
    net1h > threshold ? 'inflow' : net1h < -threshold ? 'outflow' : 'neutral'

  return {
    symbol,
    net15m,
    net1h,
    net4h,
    net24h,
    buyRatio1h,
    buyRatio24h,
    hourlyBars: rows1h.slice(-12).map((r) => ({ time: r.time, net: r.net })),
    status,
    updatedAt: new Date().toLocaleTimeString('zh-TW', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
    isSimulated: false,
  }
}

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: {
        regularMarketPrice?: number
        chartPreviousClose?: number
      }
      timestamp?: number[]
      indicators?: {
        quote?: Array<{
          open?: Array<number | null>
          high?: Array<number | null>
          low?: Array<number | null>
          close?: Array<number | null>
          volume?: Array<number | null>
        }>
      }
    }>
  }
}

function getYahooUrls(path: string): string[] {
  return IS_DEV
    ? [`/yahoo-api${path}`, `https://query1.finance.yahoo.com${path}`]
    : [`https://query1.finance.yahoo.com${path}`]
}

function isYahooChartResponse(data: unknown): data is YahooChartResponse {
  return (
    typeof data === 'object' &&
    data !== null &&
    Array.isArray((data as YahooChartResponse).chart?.result) &&
    ((data as YahooChartResponse).chart?.result?.length ?? 0) > 0
  )
}

function computeBlackRockEtfFlow(
  ticker: 'IBIT' | 'ETHA',
  json: YahooChartResponse
): BlackRockEtfFlow {
  const res = json.chart?.result?.[0]
  const meta = res?.meta
  const timestamps = res?.timestamp ?? []
  const quote = res?.indicators?.quote?.[0]
  const opens = quote?.open ?? []
  const highs = quote?.high ?? []
  const lows = quote?.low ?? []
  const closes = quote?.close ?? []
  const vols = quote?.volume ?? []

  const bars: Array<{ time: number; net: number; dv: number }> = []
  for (let i = 0; i < timestamps.length; i++) {
    const o = opens[i]
    const h = highs[i]
    const l = lows[i]
    const c = closes[i]
    const v = vols[i]
    if (
      typeof o !== 'number' ||
      typeof h !== 'number' ||
      typeof l !== 'number' ||
      typeof c !== 'number' ||
      typeof v !== 'number' ||
      !Number.isFinite(c) ||
      !Number.isFinite(v) ||
      v <= 0
    ) {
      continue
    }
    const dv = c * v
    // Chaikin Money Flow Multiplier (-1..+1): institutional accumulation vs distribution
    const mfm = h > l ? ((c - l) - (h - c)) / (h - l) : c >= o ? 0.5 : -0.5
    bars.push({ time: timestamps[i], net: dv * mfm, dv })
  }

  // Identify latest trading session (~last 26 bars of 15m = 6.5h US market session)
  const latestDayBars = bars.slice(-26)
  const netIntraday = latestDayBars.reduce((acc, b) => acc + b.net, 0)
  const dollarVolume1d = latestDayBars.reduce((acc, b) => acc + b.dv, 0)
  const net5d = bars.reduce((acc, b) => acc + b.net, 0)
  const flowStrengthPct = dollarVolume1d > 0 ? (netIntraday / dollarVolume1d) * 100 : 0

  const price = meta?.regularMarketPrice ?? (bars.length > 0 ? (closes[closes.length - 1] ?? 0) : 0)
  const prevClose = meta?.chartPreviousClose ?? price
  const changePct = prevClose > 0 ? ((price - prevClose) / prevClose) * 100 : 0

  const dirThreshold = ticker === 'IBIT' ? 8_000_000 : 2_500_000
  const largeThreshold = ticker === 'IBIT' ? 50_000_000 : 15_000_000
  const status: BlackRockEtfFlow['status'] =
    netIntraday > dirThreshold ? 'inflow' : netIntraday < -dirThreshold ? 'outflow' : 'neutral'

  return {
    ticker,
    underlying: ticker === 'IBIT' ? 'BTC' : 'ETH',
    price,
    changePct,
    netIntraday,
    net5d,
    dollarVolume1d,
    flowStrengthPct,
    recentBars: bars.slice(-12).map((b) => ({ time: b.time, net: b.net })),
    status,
    isLargeAlert: Math.abs(netIntraday) >= largeThreshold,
    updatedAt: new Date().toLocaleTimeString('zh-TW', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
    isSimulated: false,
  }
}

export function App() {
  const [symbols, setSymbols] = useState<string[]>(loadStoredSymbols)
  const [symbol, setSymbol] = useState<string>('BTCUSDT')
  const [timeframe, setTimeframe] = useState<Timeframe>('4h')
  const [newSymbolInput, setNewSymbolInput] = useState('')
  const [showAddSymbol, setShowAddSymbol] = useState(false)

  const [activeTab, setActiveTab] = useState<SidebarTab>('resonance')
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [soundEnabled, setSoundEnabled] = useState(false)

  const [toggles, setToggles] = useState<IndicatorToggles>({
    ema: true,
    bb: true,
    fvg: true,
    fib: true,
    wavesHarmonics: true,
    rsi: false,
    macd: false,
  })

  const [capitalFlow, setCapitalFlow] = useState<CapitalFlowSnapshot>({
    btc: null,
    eth: null,
    ibit: null,
    etha: null,
  })
  const [activeFlowAlert, setActiveFlowAlert] = useState<FlowAlertItem | null>(null)

  const [drawingsMap, setDrawingsMap] = useState<Record<string, DrawingItem[]>>(loadStoredDrawings)
  const [undoStacks, setUndoStacks] = useState<Record<string, DrawingItem[][]>>({})

  const [candles, setCandles] = useState<Candle[]>([])
  const [analysis, setAnalysis] = useState<ResonanceResult | null>(null)
  const [ticker, setTicker] = useState<Ticker24h | null>(null)
  const [dataSource, setDataSource] = useState<DataSourceMode>('binance')
  const [loading, setLoading] = useState(true)
  const [loadingMoreHistory, setLoadingMoreHistory] = useState(false)
  const [hasMoreHistory, setHasMoreHistory] = useState(true)
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null)
  const [liveReady, setLiveReady] = useState(false)
  const [countdown, setCountdown] = useState('--:--:--')

  // Refs to prevent stale closures and race conditions
  const chartRef = useRef<ChartPanelHandle | null>(null)
  const requestIdRef = useRef<number>(0)
  const liveCandlesRef = useRef<Candle[]>([])
  const dirtySinceLastCalcRef = useRef<boolean>(false)
  const isFetchingHistoryRef = useRef<boolean>(false)
  const dataSourceRef = useRef<DataSourceMode>('binance')
  const macroTrendRef = useRef<{ trend: MacroTrend; detail: string }>({
    trend: 'neutral',
    detail: '日線結構同步中',
  })
  const open24hRef = useRef<number | null>(null)
  const soundEnabledRef = useRef<boolean>(soundEnabled)
  const prevAlertZoneRef = useRef<'high' | 'low' | 'mid'>('mid')
  const flowAlertCooldownRef = useRef<Map<string, number>>(new Map())

  const livePriceRef = useRef<HTMLSpanElement | null>(null)
  const livePctRef = useRef<HTMLSpanElement | null>(null)

  const currentDrawings = drawingsMap[symbol] ?? []
  const currentKeyLevels: KeyLevel[] = currentDrawings
    .filter((d) => d.type === 'hline' && d.points.length > 0)
    .map((d) => ({
      id: d.id,
      price: d.points[0].price,
      label: d.text,
    }))
    .sort((a, b) => b.price - a.price)

  const [paperAccount, setPaperAccount] = useState<PaperAccountState>(loadPaperAccount)
  const [paperFeedback, setPaperFeedback] = useState<string | null>(null)
  const [pendingReviewPrompt, setPendingReviewPrompt] = useState<string | null>(null)

  const paperAccountRef = useRef<PaperAccountState>(paperAccount)
  const capitalFlowRef = useRef<CapitalFlowSnapshot>(capitalFlow)
  const symbolRef = useRef<string>(symbol)
  const timeframeRef = useRef<Timeframe>(timeframe)
  const loadingRef = useRef<boolean>(loading)
  const currentKeyLevelsRef = useRef<KeyLevel[]>(currentKeyLevels)
  const currentDrawingsRef = useRef<DrawingItem[]>(currentDrawings)

  useEffect(() => {
    soundEnabledRef.current = soundEnabled
    currentKeyLevelsRef.current = currentKeyLevels
    currentDrawingsRef.current = currentDrawings
    paperAccountRef.current = paperAccount
    capitalFlowRef.current = capitalFlow
    symbolRef.current = symbol
    timeframeRef.current = timeframe
    loadingRef.current = loading
  })

  const commitPaperAccount = useCallback((next: PaperAccountState) => {
    paperAccountRef.current = next
    setPaperAccount(next)
    savePaperAccount(next)
  }, [])

  const showPaperToast = useCallback((msg: string) => {
    setPaperFeedback(msg)
    window.setTimeout(() => {
      setPaperFeedback((prev) => (prev === msg ? null : prev))
    }, 3500)
  }, [])

  const handleUpdatePaperConfig = useCallback(
    (patch: Partial<PaperConfig>) => {
      const cur = paperAccountRef.current
      commitPaperAccount({
        ...cur,
        config: { ...cur.config, ...patch },
      })
    },
    [commitPaperAccount]
  )

  const handleManualPaperOrder = useCallback(
    (side: PaperSide) => {
      const bars = liveCandlesRef.current
      if (bars.length === 0) {
        showPaperToast('行情尚未就緒，請稍候再試')
        return
      }
      const lastBar = bars[bars.length - 1]
      const { stopLoss, takeProfit } = resolveProtectiveLevels(
        side,
        lastBar.close,
        analysis?.insight ?? null,
        analysis?.atr14 ?? null
      )
      const res = openPaperPosition(paperAccountRef.current, {
        symbol,
        timeframe,
        side,
        entryPrice: lastBar.close,
        stopLoss,
        takeProfit,
        entryScore: analysis?.score ?? 50,
        barTime: lastBar.time,
        isManual: true,
      })
      if (!res.opened) {
        showPaperToast(res.error ?? '無法建立模擬單')
        return
      }
      commitPaperAccount(res.next)
      if (soundEnabledRef.current) playAlertChime(side === 'long')
      showPaperToast(
        `已建立 ${symbol} ${side === 'long' ? '模擬多單' : '模擬空單'} @ ${formatPrice(lastBar.close, lastBar.close)}`
      )
    },
    [analysis, commitPaperAccount, showPaperToast, symbol, timeframe]
  )

  const handleManualPaperClose = useCallback(
    (targetSymbol: string) => {
      const cur = paperAccountRef.current
      const pos = cur.positions[targetSymbol]
      if (!pos) return
      const exitPrice =
        targetSymbol === symbolRef.current && liveCandlesRef.current.length > 0
          ? liveCandlesRef.current[liveCandlesRef.current.length - 1].close
          : (cur.markPrices[targetSymbol] ?? pos.entryPrice)
      const exitBarTime =
        targetSymbol === symbolRef.current && liveCandlesRef.current.length > 0
          ? liveCandlesRef.current[liveCandlesRef.current.length - 1].time
          : Math.floor(Date.now() / 1000)
      const res = closePaperPosition(cur, targetSymbol, exitPrice, exitBarTime, '手動平倉')
      if (res.closed && res.record) {
        commitPaperAccount(res.next)
        if (soundEnabledRef.current) playAlertChime(res.record.netPnl >= 0)
        showPaperToast(
          `已平倉 ${targetSymbol} (${res.record.netPnl >= 0 ? '+' : ''}${res.record.netPnl.toFixed(2)} U)`
        )
      }
    },
    [commitPaperAccount, showPaperToast]
  )

  const handleResetPaperAccount = useCallback(() => {
    const fresh = createDefaultPaperAccount()
    commitPaperAccount(fresh)
    showPaperToast('已重置模擬帳戶至 10,000 USDT')
  }, [commitPaperAccount, showPaperToast])

  const handleRequestAiReview = useCallback((promptText: string) => {
    setPendingReviewPrompt(promptText)
    setActiveTab('copilot')
  }, [])

  const recomputeAnalysis = useCallback(
    (sourceBars?: Candle[], overrideFlow?: CapitalFlowSnapshot) => {
      const list = sourceBars ?? liveCandlesRef.current
      if (list.length === 0) return

      const res = analyzeResonance(
        list,
        currentKeyLevelsRef.current,
        macroTrendRef.current.trend,
        macroTrendRef.current.detail,
        symbolRef.current,
        overrideFlow ?? capitalFlowRef.current
      )
      setAnalysis(res)

      // Sound alert trigger once when crossing into >=75 or <=25
      const nextZone: 'high' | 'low' | 'mid' =
        res.score >= 75 ? 'high' : res.score <= 25 ? 'low' : 'mid'
      if (soundEnabledRef.current && nextZone !== 'mid' && prevAlertZoneRef.current !== nextZone) {
        playAlertChime(nextZone === 'high')
      }
      prevAlertZoneRef.current = nextZone

      // Evaluate automatic paper trading entry (strictly verified against current symbol & cooldown)
      const autoRes = evaluateAutoEntry(paperAccountRef.current, {
        symbol: symbolRef.current,
        timeframe: timeframeRef.current,
        isLoading: loadingRef.current,
        bars: list,
        score: res.score,
        insight: res.insight,
      })
      if (autoRes.opened) {
        commitPaperAccount(autoRes.next)
        if (soundEnabledRef.current) {
          playAlertChime(res.score >= paperAccountRef.current.config.longThreshold)
        }
      }

      setLastUpdatedAt(
        new Date().toLocaleTimeString('zh-TW', {
          hour12: false,
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      )
      dirtySinceLastCalcRef.current = false
    },
    [commitPaperAccount]
  )

  // Persist drawings and immediately sync resonance when hline levels change
  const applyDrawingsForSymbol = useCallback(
    (updater: (prev: DrawingItem[]) => DrawingItem[]) => {
      setDrawingsMap((prev) => {
        const nextList = updater(prev[symbol] ?? [])
        const nextMap = { ...prev, [symbol]: nextList }
        try {
          localStorage.setItem(STORAGE_DRAWINGS, JSON.stringify(nextMap))
        } catch {
          // Ignore storage quota errors
        }
        const nextLevels: KeyLevel[] = nextList
          .filter((d) => d.type === 'hline' && d.points.length > 0)
          .map((d) => ({ id: d.id, price: d.points[0].price, label: d.text }))
          .sort((a, b) => b.price - a.price)
        currentKeyLevelsRef.current = nextLevels
        if (liveCandlesRef.current.length > 0) {
          setAnalysis(
            analyzeResonance(
              liveCandlesRef.current,
              nextLevels,
              macroTrendRef.current.trend,
              macroTrendRef.current.detail,
              symbol,
              capitalFlowRef.current
            )
          )
        }
        return nextMap
      })
    },
    [symbol]
  )

  // Save snapshot onto 20-step Undo stack before mutating drawings
  const handleCommitHistory = useCallback(() => {
    const snapshot = currentDrawingsRef.current.map((d) => ({
      ...d,
      points: d.points.map((pt) => ({ ...pt })),
    }))
    setUndoStacks((prev) => {
      const stack = prev[symbol] ?? []
      return {
        ...prev,
        [symbol]: [...stack.slice(-19), snapshot],
      }
    })
  }, [symbol])

  const handleUndo = useCallback(() => {
    setUndoStacks((prev) => {
      const stack = prev[symbol] ?? []
      if (stack.length === 0) return prev
      const previousSnapshot = stack[stack.length - 1]
      applyDrawingsForSymbol(() => previousSnapshot)
      return {
        ...prev,
        [symbol]: stack.slice(0, -1),
      }
    })
  }, [symbol, applyDrawingsForSymbol])

  // Add custom symbol
  const handleAddSymbol = (e: FormEvent) => {
    e.preventDefault()
    const normalized = normalizeSymbolInput(newSymbolInput)
    if (!normalized) return
    setSymbols((prev) => {
      const next = prev.includes(normalized) ? prev : [...prev, normalized]
      try {
        localStorage.setItem(STORAGE_SYMBOLS, JSON.stringify(next))
      } catch {
        // Ignore storage errors
      }
      return next
    })
    setSymbol(normalized)
    setNewSymbolInput('')
    setShowAddSymbol(false)
  }

  // Single-source Key Levels management (creates/deletes hline DrawingItem)
  const handleAddKeyLevel = useCallback(
    (price: number) => {
      handleCommitHistory()
      const nowSec = liveCandlesRef.current[liveCandlesRef.current.length - 1]?.time ?? Math.floor(Date.now() / 1000)
      applyDrawingsForSymbol((prev) => {
        if (prev.some((d) => d.type === 'hline' && Math.abs(d.points[0].price - price) < 1e-8)) {
          return prev
        }
        return [
          ...prev,
          {
            id: `kl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            type: 'hline',
            points: [{ time: nowSec, price }],
            color: '#3b82f6',
            lineWidth: 1,
            lineStyle: 'dashed',
            text: '關鍵價位',
          },
        ]
      })
    },
    [applyDrawingsForSymbol, handleCommitHistory]
  )

  const handleDeleteKeyLevel = useCallback(
    (id: string) => {
      handleCommitHistory()
      applyDrawingsForSymbol((prev) => prev.filter((d) => d.id !== id))
    },
    [applyDrawingsForSymbol, handleCommitHistory]
  )

  // Drawings CRUD
  const handleAddDrawing = useCallback(
    (item: DrawingItem) => {
      applyDrawingsForSymbol((prev) => [...prev, item])
    },
    [applyDrawingsForSymbol]
  )

  const handleUpdateDrawing = useCallback(
    (item: DrawingItem) => {
      applyDrawingsForSymbol((prev) => prev.map((d) => (d.id === item.id ? item : d)))
    },
    [applyDrawingsForSymbol]
  )

  const handleDeleteDrawing = useCallback(
    (id: string) => {
      applyDrawingsForSymbol((prev) => prev.filter((d) => d.id !== id))
    },
    [applyDrawingsForSymbol]
  )

  const handleClearDrawings = useCallback(() => {
    handleCommitHistory()
    applyDrawingsForSymbol(() => [])
  }, [applyDrawingsForSymbol, handleCommitHistory])

  // Infinite history backfill when user drags left
  const handleLoadMoreHistory = useCallback(async () => {
    if (isFetchingHistoryRef.current || !hasMoreHistory || liveCandlesRef.current.length === 0) {
      return
    }
    const oldest = liveCandlesRef.current[0]
    const reqId = requestIdRef.current
    const src = dataSourceRef.current

    isFetchingHistoryRef.current = true
    setLoadingMoreHistory(true)

    const controller = new AbortController()
    try {
      let olderBars: Candle[] = []

      if (src === 'binance') {
        const path = `/api/v3/klines?symbol=${symbol}&interval=${timeframe}&limit=1000&endTime=${oldest.time * 1000 - 1}`
        const raw = await fetchJsonCascade(getBinanceUrls(path), controller.signal, isBinanceKlines)
        olderBars = parseBinanceKlines(raw)
      } else if (src === 'okx') {
        const okxId = toOkxInstId(symbol)
        const okxBar = OKX_BAR_MAP[timeframe]
        const path = `/api/v5/market/history-candles?instId=${okxId}&bar=${okxBar}&after=${oldest.time * 1000}&limit=100`
        const raw = await fetchJsonCascade(getOkxUrls(path), controller.signal, isOkxResponse)
        olderBars = parseOkxCandles(raw.data)
      } else {
        olderBars = generateSimulatedCandles(symbol, timeframe, 200, oldest.time, oldest.open)
      }

      if (reqId !== requestIdRef.current) return

      const merged = dedupeAndSortCandles([...olderBars, ...liveCandlesRef.current])
      if (merged.length <= liveCandlesRef.current.length) {
        setHasMoreHistory(false)
      } else {
        liveCandlesRef.current = merged
        setCandles(merged)
        recomputeAnalysis(merged)
      }
    } catch {
      if (reqId === requestIdRef.current) {
        setHasMoreHistory(false)
      }
    } finally {
      if (reqId === requestIdRef.current) {
        isFetchingHistoryRef.current = false
        setLoadingMoreHistory(false)
      }
    }
  }, [symbol, timeframe, hasMoreHistory, recomputeAnalysis])

  // 1-second K-line close countdown timer
  useEffect(() => {
    const updateTimer = () => {
      const last = liveCandlesRef.current[liveCandlesRef.current.length - 1]
      setCountdown(last ? computeCountdown(last.time, timeframe) : '--:--:--')
    }
    updateTimer()
    const id = window.setInterval(updateTimer, 1000)
    return () => window.clearInterval(id)
  }, [timeframe, candles.length])

  // Real-time BTC & ETH Spot + BlackRock IBIT & ETHA ETF Capital Flow Monitor (every 15s)
  useEffect(() => {
    let disposed = false

    const makeSimSpot = (sym: 'BTCUSDT' | 'ETHUSDT'): AssetCapitalFlow => {
      const scale = sym === 'BTCUSDT' ? 28_000_000 : 11_000_000
      const nowSec = Math.floor(Date.now() / 1000)
      const hourlyBars = Array.from({ length: 12 }, (_, idx) => ({
        time: nowSec - (11 - idx) * 3600,
        net: Math.sin(idx * 0.7 + (sym === 'BTCUSDT' ? 0 : 1.3)) * scale * 0.65,
      }))
      const net1h = hourlyBars[hourlyBars.length - 1].net
      const net4h = hourlyBars.slice(-4).reduce((a, b) => a + b.net, 0)
      const net24h = hourlyBars.reduce((a, b) => a + b.net, 0) * 1.6
      const buyRatio1h = 50 + (net1h / scale) * 12
      return {
        symbol: sym,
        net15m: net1h * 0.28,
        net1h,
        net4h,
        net24h,
        buyRatio1h: Math.max(25, Math.min(75, buyRatio1h)),
        buyRatio24h: 50 + (net24h / (scale * 8)) * 10,
        hourlyBars,
        status: net1h > scale * 0.08 ? 'inflow' : net1h < -scale * 0.08 ? 'outflow' : 'neutral',
        updatedAt: new Date().toLocaleTimeString('zh-TW', {
          hour12: false,
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
        isSimulated: true,
      }
    }

    const makeSimEtf = (ticker: 'IBIT' | 'ETHA'): BlackRockEtfFlow => {
      const baseNet = ticker === 'IBIT' ? 62_000_000 : 18_500_000
      const nowSec = Math.floor(Date.now() / 1000)
      const recentBars = Array.from({ length: 12 }, (_, idx) => ({
        time: nowSec - (11 - idx) * 900,
        net: Math.cos(idx * 0.55 + (ticker === 'IBIT' ? 0 : 1.1)) * (baseNet * 0.14),
      }))
      return {
        ticker,
        underlying: ticker === 'IBIT' ? 'BTC' : 'ETH',
        price: ticker === 'IBIT' ? 36.4 : 24.8,
        changePct: ticker === 'IBIT' ? 1.85 : 1.12,
        netIntraday: baseNet,
        net5d: baseNet * 2.4,
        dollarVolume1d: baseNet * 5.2,
        flowStrengthPct: 19.2,
        recentBars,
        status: 'inflow',
        isLargeAlert: true,
        updatedAt: new Date().toLocaleTimeString('zh-TW', {
          hour12: false,
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
        isSimulated: true,
      }
    }

    const maybeTriggerLargeAlert = (snap: CapitalFlowSnapshot) => {
      const now = Date.now()
      const COOLDOWN_MS = 5 * 60 * 1000
      const candidates: Array<{ key: string; source: string; amount: number; threshold: number }> = []

      if (snap.ibit) {
        candidates.push({
          key: `IBIT_${snap.ibit.netIntraday >= 0 ? 'in' : 'out'}`,
          source: '貝萊德 IBIT (BTC ETF)',
          amount: snap.ibit.netIntraday,
          threshold: 50_000_000,
        })
      }
      if (snap.etha) {
        candidates.push({
          key: `ETHA_${snap.etha.netIntraday >= 0 ? 'in' : 'out'}`,
          source: '貝萊德 ETHA (ETH ETF)',
          amount: snap.etha.netIntraday,
          threshold: 15_000_000,
        })
      }
      if (snap.btc) {
        candidates.push({
          key: `BTC1H_${snap.btc.net1h >= 0 ? 'in' : 'out'}`,
          source: 'BTC 現貨 1H 主動買賣',
          amount: snap.btc.net1h,
          threshold: 25_000_000,
        })
      }
      if (snap.eth) {
        candidates.push({
          key: `ETH1H_${snap.eth.net1h >= 0 ? 'in' : 'out'}`,
          source: 'ETH 現貨 1H 主動買賣',
          amount: snap.eth.net1h,
          threshold: 10_000_000,
        })
      }

      for (const c of candidates) {
        if (Math.abs(c.amount) < c.threshold) continue
        const lastFired = flowAlertCooldownRef.current.get(c.key) ?? 0
        if (now - lastFired < COOLDOWN_MS) continue

        flowAlertCooldownRef.current.set(c.key, now)
        const dir: 'inflow' | 'outflow' = c.amount >= 0 ? 'inflow' : 'outflow'
        const alertItem: FlowAlertItem = {
          id: `fa-${now}-${c.key}`,
          source: c.source,
          direction: dir,
          amountUsd: c.amount,
          message: `${c.source} 出現大額${dir === 'inflow' ? '淨流入' : '淨流出'} ${formatUsdtFlow(c.amount)}`,
          timestamp: new Date().toLocaleTimeString('zh-TW', {
            hour12: false,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          }),
        }
        setActiveFlowAlert(alertItem)
        if (soundEnabledRef.current) {
          playAlertChime(dir === 'inflow')
        }
        break
      }
    }

    const fetchAllFlows = async () => {
      const controller = new AbortController()
      const loadSpot = async (sym: 'BTCUSDT' | 'ETHUSDT'): Promise<AssetCapitalFlow> => {
        try {
          const [raw1h, raw15m] = await Promise.all([
            fetchJsonCascade(
              getBinanceUrls(`/api/v3/klines?symbol=${sym}&interval=1h&limit=24`),
              controller.signal,
              isBinanceKlines
            ),
            fetchJsonCascade(
              getBinanceUrls(`/api/v3/klines?symbol=${sym}&interval=15m&limit=4`),
              controller.signal,
              isBinanceKlines
            ),
          ])
          return computeCapitalFlowFromKlines(sym, raw1h, raw15m)
        } catch {
          return makeSimSpot(sym)
        }
      }

      const loadEtf = async (ticker: 'IBIT' | 'ETHA'): Promise<BlackRockEtfFlow> => {
        try {
          const raw = await fetchJsonCascade(
            getYahooUrls(`/v8/finance/chart/${ticker}?interval=15m&range=5d`),
            controller.signal,
            isYahooChartResponse
          )
          return computeBlackRockEtfFlow(ticker, raw)
        } catch {
          return makeSimEtf(ticker)
        }
      }

      const [btc, eth, ibit, etha] = await Promise.all([
        loadSpot('BTCUSDT'),
        loadSpot('ETHUSDT'),
        loadEtf('IBIT'),
        loadEtf('ETHA'),
      ])

      if (!disposed) {
        const nextSnap: CapitalFlowSnapshot = { btc, eth, ibit, etha }
        capitalFlowRef.current = nextSnap
        setCapitalFlow(nextSnap)
        maybeTriggerLargeAlert(nextSnap)
        if (liveCandlesRef.current.length > 0) {
          recomputeAnalysis(undefined, nextSnap)
        }
      }
    }

    void fetchAllFlows()
    const timer = window.setInterval(() => {
      void fetchAllFlows()
    }, 15000)

    return () => {
      disposed = true
      window.clearInterval(timer)
    }
  }, [recomputeAnalysis])

  // Main 3-tier data loader (Binance -> OKX -> Simulated) + WS / 3s REST polling
  useEffect(() => {
    const reqId = ++requestIdRef.current
    const controller = new AbortController()
    let ws: WebSocket | null = null
    let pollTimer: number | null = null
    let wsTimeout: number | null = null
    let wsOpened = false
    let disposed = false

    setLoading(true)
    setLiveReady(false)
    setHasMoreHistory(true)
    isFetchingHistoryRef.current = false
    liveCandlesRef.current = []

    const applyLiveBar = (bar: Candle, isClosed = false) => {
      const arr = liveCandlesRef.current
      if (arr.length > 0 && bar.time < arr[arr.length - 1].time) return

      if (arr.length > 0 && arr[arr.length - 1].time === bar.time) {
        arr[arr.length - 1] = bar
      } else {
        arr.push(bar)
      }

      chartRef.current?.updateLiveCandle(bar)

      if (livePriceRef.current) {
        livePriceRef.current.textContent = formatPrice(bar.close, bar.close)
      }
      if (livePctRef.current && open24hRef.current && open24hRef.current > 0) {
        const pct = ((bar.close - open24hRef.current) / open24hRef.current) * 100
        livePctRef.current.textContent = `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`
        livePctRef.current.className = `text-xs font-mono-num font-semibold px-1.5 py-0.5 rounded ${
          pct >= 0 ? 'bg-[#26a69a]/15 text-[#26a69a]' : 'bg-[#ef5350]/15 text-[#ef5350]'
        }`
      }

      // Immediately update markPrices and evaluate SL/TP via paperAccountRef (no stale closures)
      const tickRes = evaluatePositionExitOnTick(
        paperAccountRef.current,
        symbol,
        bar.close,
        bar
      )
      if (tickRes.changed) {
        commitPaperAccount(tickRes.next)
        if (tickRes.closedRecord && soundEnabledRef.current) {
          playAlertChime(tickRes.closedRecord.netPnl >= 0)
        }
      }

      dirtySinceLastCalcRef.current = true
      if (isClosed) recomputeAnalysis()
    }

    const startRestPolling = (source: 'binance' | 'okx') => {
      if (disposed || reqId !== requestIdRef.current || pollTimer !== null) return
      setLiveReady(true)
      pollTimer = window.setInterval(async () => {
        if (disposed || reqId !== requestIdRef.current) return
        try {
          let latestBars: Candle[] = []
          if (source === 'binance') {
            const path = `/api/v3/klines?symbol=${symbol}&interval=${timeframe}&limit=2`
            const raw = await fetchJsonCascade(getBinanceUrls(path), controller.signal, isBinanceKlines)
            latestBars = parseBinanceKlines(raw)
          } else {
            const okxId = toOkxInstId(symbol)
            const okxBar = OKX_BAR_MAP[timeframe]
            const path = `/api/v5/market/candles?instId=${okxId}&bar=${okxBar}&limit=2`
            const raw = await fetchJsonCascade(getOkxUrls(path), controller.signal, isOkxResponse)
            latestBars = parseOkxCandles(raw.data)
          }
          if (disposed || reqId !== requestIdRef.current || latestBars.length === 0) return
          const bar = latestBars[latestBars.length - 1]
          const prevLast = liveCandlesRef.current[liveCandlesRef.current.length - 1]
          applyLiveBar(bar, Boolean(prevLast && bar.time > prevLast.time))
        } catch {
          // Silently ignore transient polling errors
        }
      }, 3000)
    }

    const loadAll = async () => {
      let loadedBars: Candle[] = []
      let loadedTicker: Ticker24h | null = null
      let loadedMacro = { trend: 'neutral' as MacroTrend, detail: '日線處於整理區' }
      let source: DataSourceMode = 'binance'

      // Tier 1: Binance
      try {
        const [rawKlines, rawTicker, rawDaily] = await Promise.all([
          fetchJsonCascade(
            getBinanceUrls(`/api/v3/klines?symbol=${symbol}&interval=${timeframe}&limit=1000`),
            controller.signal,
            isBinanceKlines
          ),
          fetchJsonCascade(
            getBinanceUrls(`/api/v3/ticker/24hr?symbol=${symbol}`),
            controller.signal,
            isBinanceTicker
          ).catch(() => null),
          fetchJsonCascade(
            getBinanceUrls(`/api/v3/klines?symbol=${symbol}&interval=1d&limit=60`),
            controller.signal,
            isBinanceKlines
          ).catch(() => null),
        ])

        loadedBars = dedupeAndSortCandles(parseBinanceKlines(rawKlines))
        if (rawTicker) {
          loadedTicker = {
            lastPrice: Number.parseFloat(rawTicker.lastPrice),
            priceChangePercent: Number.parseFloat(rawTicker.priceChangePercent),
            highPrice: Number.parseFloat(rawTicker.highPrice),
            lowPrice: Number.parseFloat(rawTicker.lowPrice),
            openPrice: Number.parseFloat(rawTicker.openPrice),
          }
        }
        if (rawDaily) {
          loadedMacro = evaluateDailyMacroTrend(dedupeAndSortCandles(parseBinanceKlines(rawDaily)))
        } else {
          loadedMacro = evaluateDailyMacroTrend(loadedBars)
        }
        source = 'binance'
      } catch {
        if (disposed || reqId !== requestIdRef.current) return

        // Tier 2: OKX automatic fallback
        try {
          const okxId = toOkxInstId(symbol)
          const okxBar = OKX_BAR_MAP[timeframe]
          const [rawOkx, rawOkxTicker, rawOkxDaily] = await Promise.all([
            fetchJsonCascade(
              getOkxUrls(`/api/v5/market/candles?instId=${okxId}&bar=${okxBar}&limit=300`),
              controller.signal,
              isOkxResponse
            ),
            fetchJsonCascade(
              getOkxUrls(`/api/v5/market/ticker?instId=${okxId}`),
              controller.signal,
              isOkxTickerResponse
            ).catch(() => null),
            fetchJsonCascade(
              getOkxUrls(`/api/v5/market/candles?instId=${okxId}&bar=1D&limit=60`),
              controller.signal,
              isOkxResponse
            ).catch(() => null),
          ])

          loadedBars = dedupeAndSortCandles(parseOkxCandles(rawOkx.data))
          if (rawOkxTicker?.data[0]) {
            const t = rawOkxTicker.data[0]
            const last = Number.parseFloat(t.last)
            const open = Number.parseFloat(t.open24h)
            loadedTicker = {
              lastPrice: last,
              openPrice: open,
              highPrice: Number.parseFloat(t.high24h),
              lowPrice: Number.parseFloat(t.low24h),
              priceChangePercent: open > 0 ? ((last - open) / open) * 100 : 0,
            }
          }
          if (rawOkxDaily) {
            loadedMacro = evaluateDailyMacroTrend(dedupeAndSortCandles(parseOkxCandles(rawOkxDaily.data)))
          } else {
            loadedMacro = evaluateDailyMacroTrend(loadedBars)
          }
          source = 'okx'
        } catch {
          if (disposed || reqId !== requestIdRef.current) return

          // Tier 3: Full-offline 300-bar dynamic simulated fallback (never show red error overlay)
          loadedBars = generateSimulatedCandles(symbol, timeframe, 300)
          const recentSlice = loadedBars.slice(-24)
          const latest = loadedBars[loadedBars.length - 1]
          const open24 = recentSlice[0].open
          loadedTicker = {
            lastPrice: latest.close,
            openPrice: open24,
            highPrice: Math.max(...recentSlice.map((c) => c.high)),
            lowPrice: Math.min(...recentSlice.map((c) => c.low)),
            priceChangePercent: open24 > 0 ? ((latest.close - open24) / open24) * 100 : 0,
          }
          loadedMacro = evaluateDailyMacroTrend(loadedBars)
          source = 'simulated'
        }
      }

      if (disposed || reqId !== requestIdRef.current) return

      // Ensure ticker fallback if 24hr endpoint failed
      if (!loadedTicker && loadedBars.length > 0) {
        const latest = loadedBars[loadedBars.length - 1]
        const slice = loadedBars.slice(-12)
        const open24 = slice[0].open
        loadedTicker = {
          lastPrice: latest.close,
          openPrice: open24,
          highPrice: Math.max(...slice.map((c) => c.high)),
          lowPrice: Math.min(...slice.map((c) => c.low)),
          priceChangePercent: open24 > 0 ? ((latest.close - open24) / open24) * 100 : 0,
        }
      }

      dataSourceRef.current = source
      setDataSource(source)
      macroTrendRef.current = loadedMacro
      liveCandlesRef.current = loadedBars
      setCandles(loadedBars)
      setTicker(loadedTicker)
      open24hRef.current = loadedTicker?.openPrice ?? null
      loadingRef.current = false
      setLoading(false)
      if (loadedBars.length > 0) {
        const latestBar = loadedBars[loadedBars.length - 1]
        const initTick = evaluatePositionExitOnTick(
          paperAccountRef.current,
          symbol,
          latestBar.close,
          latestBar
        )
        if (initTick.changed) {
          commitPaperAccount(initTick.next)
        }
      }
      recomputeAnalysis(loadedBars)

      // Start live feed matching the active tier
      if (source === 'simulated') {
        setLiveReady(true)
        pollTimer = window.setInterval(() => {
          if (disposed || reqId !== requestIdRef.current || liveCandlesRef.current.length === 0) return
          const last = liveCandlesRef.current[liveCandlesRef.current.length - 1]
          const jitter = (Math.random() - 0.495) * 0.0024
          const nextClose = Math.max(last.open * 0.85, last.close * (1 + jitter))
          applyLiveBar(
            {
              ...last,
              close: nextClose,
              high: Math.max(last.high, nextClose),
              low: Math.min(last.low, nextClose),
              volume: last.volume * (1 + Math.random() * 0.015),
            },
            false
          )
        }, 3000)
        return
      }

      if (source === 'okx') {
        startRestPolling('okx')
        return
      }

      // Binance: WebSocket first, degrade silently to 3s REST polling if blocked
      const wsUrls = [
        `wss://stream.binance.com:9443/ws/${symbol.toLowerCase()}@kline_${timeframe}`,
        `wss://data-stream.binance.vision/ws/${symbol.toLowerCase()}@kline_${timeframe}`,
      ]

      wsTimeout = window.setTimeout(() => {
        if (!disposed && reqId === requestIdRef.current && !wsOpened) {
          if (ws && ws.readyState === WebSocket.CONNECTING) {
            try {
              ws.close()
            } catch {
              // Ignore
            }
          }
          startRestPolling('binance')
        }
      }, 4000)

      const connectWs = (idx: number) => {
        if (disposed || reqId !== requestIdRef.current || idx >= wsUrls.length) {
          startRestPolling('binance')
          return
        }
        try {
          const socket = new WebSocket(wsUrls[idx])
          ws = socket

          socket.onopen = () => {
            if (disposed || reqId !== requestIdRef.current) return
            wsOpened = true
            if (wsTimeout !== null) {
              window.clearTimeout(wsTimeout)
              wsTimeout = null
            }
            setLiveReady(true)
          }

          socket.onmessage = (ev) => {
            if (disposed || reqId !== requestIdRef.current) return
            try {
              const payload = JSON.parse(ev.data as string) as {
                k?: { t: number; o: string; h: string; l: string; c: string; v: string; x: boolean }
              }
              const k = payload.k
              if (!k) return
              applyLiveBar(
                {
                  time: Math.floor(k.t / 1000),
                  open: Number.parseFloat(k.o),
                  high: Number.parseFloat(k.h),
                  low: Number.parseFloat(k.l),
                  close: Number.parseFloat(k.c),
                  volume: Number.parseFloat(k.v),
                },
                Boolean(k.x)
              )
            } catch {
              // Ignore malformed frames
            }
          }

          socket.onerror = () => {
            if (disposed || wsOpened) return
            try {
              socket.close()
            } catch {
              // Ignore
            }
            connectWs(idx + 1)
          }

          socket.onclose = () => {
            if (disposed || reqId !== requestIdRef.current) return
            if (!wsOpened && idx + 1 < wsUrls.length) {
              connectWs(idx + 1)
            } else if (!wsOpened) {
              startRestPolling('binance')
            }
          }
        } catch {
          connectWs(idx + 1)
        }
      }

      connectWs(0)
    }

    void loadAll()

    // Anti-jank: Recalculate indicators every 5s when dirty
    const recalcTimer = window.setInterval(() => {
      if (!disposed && dirtySinceLastCalcRef.current && liveCandlesRef.current.length > 0) {
        recomputeAnalysis()
      }
    }, 5000)

    return () => {
      disposed = true
      controller.abort()
      window.clearInterval(recalcTimer)
      if (pollTimer !== null) window.clearInterval(pollTimer)
      if (wsTimeout !== null) window.clearTimeout(wsTimeout)
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close()
      }
    }
  }, [symbol, timeframe, recomputeAnalysis])

  const toggleIndicator = (key: keyof IndicatorToggles) => {
    setToggles((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const latestClose = candles[candles.length - 1]?.close ?? ticker?.lastPrice ?? 0
  const pct24 = ticker?.priceChangePercent ?? null
  const is24hUp = (pct24 ?? 0) >= 0

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#131722] text-[#d1d4dc]">
      {/* Dual-Row Compact Top Bar (Total 78px = 42px + 36px) */}
      <header className="shrink-0 h-[78px] bg-[#1e222d] border-b border-[#2a2e39] flex flex-col">
        {/* Row 1 (42px): Title, Status, Symbols, Price/24H/Countdown, Tools */}
        <div className="h-[42px] px-3 border-b border-[#2a2e39]/70 flex items-center justify-between gap-2 overflow-x-auto toolbar-scroll">
          {/* Left: Brand + Status + Symbols + Add Symbol */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="w-6 h-6 rounded bg-[#26a69a]/15 border border-[#26a69a]/35 flex items-center justify-center shrink-0">
              <Activity className="w-3.5 h-3.5 text-[#26a69a]" />
            </div>
            <h1 className="text-xs sm:text-sm font-bold text-white tracking-tight whitespace-nowrap">
              AI 代理操盤員戰情室
            </h1>

            {dataSource === 'simulated' ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#f5c542]/15 border border-[#f5c542]/40 text-[10px] font-medium text-[#f5c542] whitespace-nowrap">
                <span className="w-1.5 h-1.5 rounded-full bg-[#f5c542]" />
                沙盒模擬數據（全功能可測）
              </span>
            ) : (
              <span className="hidden lg:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#131722] border border-[#2a2e39] text-[10px] whitespace-nowrap">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    liveReady ? 'bg-[#26a69a] live-dot' : 'bg-[#f5c542]'
                  }`}
                />
                <span className={liveReady ? 'text-[#26a69a] font-medium' : 'text-[#f5c542]'}>
                  {liveReady
                    ? dataSource === 'okx'
                      ? 'OKX 備援監控'
                      : '即時監控：啟用'
                    : '連線中'}
                </span>
              </span>
            )}

            {paperAccount.config.enabled && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#26a69a]/20 border border-[#26a69a]/45 text-[10px] font-semibold text-[#26a69a] whitespace-nowrap">
                <span className="w-1.5 h-1.5 rounded-full bg-[#26a69a] live-dot" />
                自動模擬 ON
              </span>
            )}

            <div className="flex items-center bg-[#131722] p-0.5 rounded border border-[#2a2e39]">
              {symbols.map((sym) => (
                <button
                  key={sym}
                  type="button"
                  onClick={() => setSymbol(sym)}
                  className={`px-2 py-0.5 rounded text-[11px] font-mono-num font-semibold transition-colors cursor-pointer ${
                    sym === symbol
                      ? 'bg-[#2962ff] text-white'
                      : 'text-[#848e9c] hover:text-white hover:bg-[#1e222d]'
                  }`}
                >
                  {sym.replace(/USDT$/, '')}
                </button>
              ))}
            </div>

            {showAddSymbol ? (
              <form onSubmit={handleAddSymbol} className="flex items-center gap-1">
                <input
                  type="text"
                  value={newSymbolInput}
                  onChange={(e) => setNewSymbolInput(e.target.value)}
                  placeholder="DOGE"
                  autoFocus
                  onBlur={() => {
                    if (!newSymbolInput.trim()) setShowAddSymbol(false)
                  }}
                  className="w-20 bg-[#131722] border border-[#2962ff] rounded px-1.5 py-0.5 text-[11px] font-mono-num text-white focus:outline-none"
                />
                <button
                  type="submit"
                  className="px-1.5 py-0.5 rounded bg-[#2962ff] text-white text-[11px] cursor-pointer"
                >
                  加入
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setShowAddSymbol(true)}
                title="新增自訂幣種（如 DOGE、PEPE）"
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#131722] hover:bg-[#2a2e39] border border-[#2a2e39] text-[11px] text-[#848e9c] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3 h-3" />
                幣種
              </button>
            )}
          </div>

          {/* Center-Right: Live Price + 24H % + 24H Hi/Lo + Countdown + 3 Tools */}
          <div className="flex items-center gap-3 shrink-0">
            <div className="flex items-center gap-2">
              <span
                ref={livePriceRef}
                className="text-base font-bold font-mono-num text-white tracking-tight"
              >
                {latestClose > 0 ? formatPrice(latestClose, latestClose) : '—'}
              </span>
              <span
                ref={livePctRef}
                className={`text-xs font-mono-num font-semibold px-1.5 py-0.5 rounded ${
                  pct24 === null
                    ? 'bg-[#2a2e39] text-[#848e9c]'
                    : is24hUp
                      ? 'bg-[#26a69a]/15 text-[#26a69a]'
                      : 'bg-[#ef5350]/15 text-[#ef5350]'
                }`}
              >
                {pct24 !== null ? `${pct24 >= 0 ? '+' : ''}${pct24.toFixed(2)}%` : '—'}
              </span>
            </div>

            {ticker && (
              <div className="hidden xl:flex items-center gap-2.5 text-[11px] font-mono-num text-[#848e9c] border-l border-[#2a2e39] pl-2.5">
                <span>
                  24H高 <span className="text-[#d1d4dc]">{formatPrice(ticker.highPrice, latestClose)}</span>
                </span>
                <span>
                  24H低 <span className="text-[#d1d4dc]">{formatPrice(ticker.lowPrice, latestClose)}</span>
                </span>
              </div>
            )}

            <div
              className="hidden md:flex items-center gap-1 px-2 py-0.5 rounded bg-[#131722] border border-[#2a2e39] text-[11px] font-mono-num text-[#d1d4dc]"
              title="距離本根 K 線收盤倒數"
            >
              <Clock className="w-3 h-3 text-[#848e9c]" />
              <span>{countdown}</span>
            </div>

            <div className="flex items-center gap-1 border-l border-[#2a2e39] pl-2">
              <button
                type="button"
                onClick={() => setSoundEnabled((v) => !v)}
                aria-pressed={soundEnabled}
                title={soundEnabled ? '共振音效警報：開啟 (>=75 或 <=25 響鈴)' : '共振音效警報：關閉'}
                className={`p-1.5 rounded transition-colors cursor-pointer ${
                  soundEnabled
                    ? 'bg-[#26a69a]/20 text-[#26a69a]'
                    : 'text-[#848e9c] hover:text-white hover:bg-[#2a2e39]'
                }`}
              >
                {soundEnabled ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => chartRef.current?.captureScreenshot()}
                title="截圖下載 PNG"
                aria-label="截圖下載"
                className="p-1.5 rounded text-[#848e9c] hover:text-white hover:bg-[#2a2e39] transition-colors cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setSidebarOpen((v) => !v)}
                title={sidebarOpen ? '收合右側面板' : '展開右側面板'}
                aria-label={sidebarOpen ? '收合右側面板' : '展開右側面板'}
                className="p-1.5 rounded text-[#848e9c] hover:text-white hover:bg-[#2a2e39] transition-colors cursor-pointer"
              >
                {sidebarOpen ? (
                  <PanelRightClose className="w-3.5 h-3.5" />
                ) : (
                  <PanelRightOpen className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Row 2 (36px): Timeframes (15m..1M) + Indicator Toggles */}
        <div className="h-[36px] px-3 flex items-center justify-between gap-3 overflow-x-auto toolbar-scroll">
          <div
            className="flex items-center gap-1 shrink-0"
            role="group"
            aria-label="時間週期切換"
          >
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTimeframe(tf)}
                className={`px-2 py-0.5 rounded text-xs font-mono-num font-medium transition-colors cursor-pointer ${
                  tf === timeframe
                    ? 'bg-[#2a2e39] text-white'
                    : 'text-[#848e9c] hover:text-white hover:bg-[#2a2e39]/60'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          <div
            className="flex items-center gap-1.5 shrink-0"
            role="group"
            aria-label="指標與副圖開關"
          >
            {(
              [
                { key: 'ema', label: 'EMA 20/50/200', dot: 'bg-[#f5c542]' },
                { key: 'bb', label: '布林通道 BB(20,2)', dot: 'bg-[#22d3ee]' },
                { key: 'fvg', label: '自動 FVG 缺口', dot: 'bg-[#26a69a]' },
                { key: 'fib', label: '費波那契 0.618', dot: 'bg-[#f59e0b]' },
                { key: 'wavesHarmonics', label: '自動波浪/諧波', dot: 'bg-[#38bdf8]' },
                { key: 'rsi', label: 'RSI(14) 副圖', dot: 'bg-[#ab47bc]' },
                { key: 'macd', label: 'MACD(12,26,9) 副圖', dot: 'bg-[#2962ff]' },
              ] as const
            ).map((item) => {
              const on = toggles[item.key]
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleIndicator(item.key)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                    on
                      ? 'bg-[#2a2e39] border-[#434959] text-white'
                      : 'bg-[#131722] border-[#2a2e39] text-[#848e9c] hover:text-[#d1d4dc]'
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${on ? item.dot : 'bg-[#4b5563]'}`} />
                  {item.label}
                </button>
              )
            })}
          </div>
        </div>
      </header>

      {/* Main Workspace: 75% (or 100% when collapsed) Chart + 25% Right Sidebar */}
      <main className="flex flex-1 min-h-0 w-full overflow-hidden">
        <div className={`${sidebarOpen ? 'w-[75%]' : 'w-full'} h-full min-w-0`}>
          <ChartPanel
            ref={chartRef}
            symbol={symbol}
            timeframe={timeframe}
            candles={candles}
            analysis={analysis}
            toggles={toggles}
            drawings={currentDrawings}
            activePaperPosition={paperAccount.positions[symbol] ?? null}
            paperTrades={paperAccount.history}
            loading={loading}
            loadingMoreHistory={loadingMoreHistory}
            hasMoreHistory={hasMoreHistory}
            canUndo={(undoStacks[symbol]?.length ?? 0) > 0}
            onLoadMoreHistory={() => void handleLoadMoreHistory()}
            onCommitHistory={handleCommitHistory}
            onAddDrawing={handleAddDrawing}
            onUpdateDrawing={handleUpdateDrawing}
            onDeleteDrawing={handleDeleteDrawing}
            onClearDrawings={handleClearDrawings}
            onUndo={handleUndo}
          />
        </div>

        {sidebarOpen && (
          <aside className="w-[25%] min-w-[310px] h-full bg-[#1e222d] border-l border-[#2a2e39] flex flex-col overflow-hidden">
            <div
              role="tablist"
              aria-label="代理操盤員面板分頁"
              className="shrink-0 grid grid-cols-3 border-b border-[#2a2e39] bg-[#181c27]"
            >
              <button
                type="button"
                role="tab"
                id="tab-resonance"
                aria-selected={activeTab === 'resonance'}
                aria-controls="panel-resonance"
                onClick={() => setActiveTab('resonance')}
                className={`py-2.5 text-[11px] font-semibold transition-colors cursor-pointer border-b-2 whitespace-nowrap ${
                  activeTab === 'resonance'
                    ? 'border-[#26a69a] text-white bg-[#1e222d]'
                    : 'border-transparent text-[#848e9c] hover:text-[#d1d4dc]'
                }`}
              >
                📊 共振戰情
              </button>
              <button
                type="button"
                role="tab"
                id="tab-copilot"
                aria-selected={activeTab === 'copilot'}
                aria-controls="panel-copilot"
                onClick={() => setActiveTab('copilot')}
                className={`py-2.5 text-[11px] font-semibold transition-colors cursor-pointer border-b-2 whitespace-nowrap ${
                  activeTab === 'copilot'
                    ? 'border-[#26a69a] text-white bg-[#1e222d]'
                    : 'border-transparent text-[#848e9c] hover:text-[#d1d4dc]'
                }`}
              >
                💬 操盤員對話
              </button>
              <button
                type="button"
                role="tab"
                id="tab-paper"
                aria-selected={activeTab === 'paper'}
                aria-controls="panel-paper"
                onClick={() => setActiveTab('paper')}
                className={`py-2.5 text-[11px] font-semibold transition-colors cursor-pointer border-b-2 whitespace-nowrap ${
                  activeTab === 'paper'
                    ? 'border-[#26a69a] text-white bg-[#1e222d]'
                    : 'border-transparent text-[#848e9c] hover:text-[#d1d4dc]'
                }`}
              >
                🤖 模擬盤
              </button>
            </div>

            <div
              id="panel-resonance"
              role="tabpanel"
              aria-labelledby="tab-resonance"
              className={activeTab === 'resonance' ? 'flex-1 min-h-0 overflow-hidden' : 'hidden'}
            >
              <ResonancePanel
                symbol={symbol}
                timeframe={timeframe}
                currentPrice={latestClose}
                analysis={analysis}
                keyLevels={currentKeyLevels}
                capitalFlow={capitalFlow}
                onAddKeyLevel={handleAddKeyLevel}
                onDeleteKeyLevel={handleDeleteKeyLevel}
                lastUpdatedAt={lastUpdatedAt}
              />
            </div>

            <div
              id="panel-copilot"
              role="tabpanel"
              aria-labelledby="tab-copilot"
              className={activeTab === 'copilot' ? 'flex-1 min-h-0 overflow-hidden' : 'hidden'}
            >
              <CoPilotChat
                symbol={symbol}
                timeframe={timeframe}
                currentPrice={latestClose}
                priceChange24h={pct24}
                analysis={analysis}
                keyLevels={currentKeyLevels}
                capitalFlow={capitalFlow}
                pendingAutoPrompt={pendingReviewPrompt}
                onConsumeAutoPrompt={() => setPendingReviewPrompt(null)}
              />
            </div>

            <div
              id="panel-paper"
              role="tabpanel"
              aria-labelledby="tab-paper"
              className={activeTab === 'paper' ? 'flex-1 min-h-0 overflow-hidden' : 'hidden'}
            >
              <PaperTradingPanel
                currentSymbol={symbol}
                account={paperAccount}
                feedbackMessage={paperFeedback}
                onUpdateConfig={handleUpdatePaperConfig}
                onManualOrder={handleManualPaperOrder}
                onManualClose={handleManualPaperClose}
                onResetAccount={handleResetPaperAccount}
                onSwitchSymbol={setSymbol}
                onRequestAiReview={handleRequestAiReview}
              />
            </div>
          </aside>
        )}
      </main>

      {/* Large Capital Flow / BlackRock ETF Alert Toast Banner */}
      {activeFlowAlert && (
        <div
          role="alert"
          className={`fixed top-[86px] right-4 z-50 max-w-sm rounded-lg border px-3.5 py-2.5 shadow-2xl backdrop-blur-md flex items-start gap-2.5 ${
            activeFlowAlert.direction === 'inflow'
              ? 'bg-[#131722]/95 border-[#26a69a]/70 text-[#d1d4dc]'
              : 'bg-[#131722]/95 border-[#ef5350]/70 text-[#d1d4dc]'
          }`}
        >
          <div
            className={`mt-0.5 p-1 rounded shrink-0 ${
              activeFlowAlert.direction === 'inflow'
                ? 'bg-[#26a69a]/20 text-[#26a69a]'
                : 'bg-[#ef5350]/20 text-[#ef5350]'
            }`}
          >
            <AlertTriangle className="w-4 h-4" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-[11px] font-bold tracking-wide ${
                  activeFlowAlert.direction === 'inflow' ? 'text-[#26a69a]' : 'text-[#ef5350]'
                }`}
              >
                {activeFlowAlert.direction === 'inflow' ? '大額資金流入警報' : '大額資金流出警報'}
              </span>
              <span className="text-[10px] font-mono-num text-[#848e9c]">
                {activeFlowAlert.timestamp}
              </span>
            </div>
            <p className="text-xs text-white font-medium mt-0.5 leading-snug">
              {activeFlowAlert.message}
            </p>
            <p className="text-[10px] text-[#848e9c] mt-1">
              已同步納入九維共振指標驗證（同方向冷卻 5 分鐘）
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveFlowAlert(null)}
            aria-label="關閉資金警報"
            className="p-0.5 rounded text-[#848e9c] hover:text-white hover:bg-[#2a2e39] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  )
}

export default App
