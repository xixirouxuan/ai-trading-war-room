import type {
  ActionableInsight,
  Candle,
  PaperAccountState,
  PaperConfig,
  PaperPerformanceStats,
  PaperPosition,
  PaperSide,
  PaperTradeRecord,
  PeriodPerformanceBucket,
  Timeframe,
} from '../types'
import { formatPrice } from './indicators'

export const PAPER_STORAGE_KEY = 'tv_copilot_v2_paper_account'
export const PAPER_FEE_RATE = 0.0005 // 0.05% per side

export const DEFAULT_PAPER_CONFIG: PaperConfig = {
  enabled: false,
  marginPercent: 25,
  leverage: 3,
  longThreshold: 72,
  shortThreshold: 28,
  minRR: 2.0,
}

export function createDefaultPaperAccount(): PaperAccountState {
  return {
    initialBalance: 10000,
    availableBalance: 10000,
    peakEquity: 10000,
    markPrices: {},
    positions: {},
    history: [],
    lastClosedBarTime: {},
    config: { ...DEFAULT_PAPER_CONFIG },
  }
}

export function loadPaperAccount(): PaperAccountState {
  const fallback = createDefaultPaperAccount()
  try {
    const raw = localStorage.getItem(PAPER_STORAGE_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<PaperAccountState>
    if (typeof parsed !== 'object' || parsed === null) return fallback

    const cfg = parsed.config ?? ({} as Partial<PaperConfig>)
    const marginPercent =
      cfg.marginPercent === 10 || cfg.marginPercent === 25 || cfg.marginPercent === 50
        ? cfg.marginPercent
        : DEFAULT_PAPER_CONFIG.marginPercent
    const leverage =
      cfg.leverage === 1 || cfg.leverage === 3 || cfg.leverage === 5
        ? cfg.leverage
        : DEFAULT_PAPER_CONFIG.leverage

    const initialBalance =
      typeof parsed.initialBalance === 'number' && Number.isFinite(parsed.initialBalance) && parsed.initialBalance > 0
        ? parsed.initialBalance
        : 10000
    const availableBalance =
      typeof parsed.availableBalance === 'number' && Number.isFinite(parsed.availableBalance) && parsed.availableBalance >= 0
        ? parsed.availableBalance
        : initialBalance
    const peakEquity =
      typeof parsed.peakEquity === 'number' && Number.isFinite(parsed.peakEquity) && parsed.peakEquity > 0
        ? parsed.peakEquity
        : Math.max(initialBalance, availableBalance)

    const markPrices: Record<string, number> = {}
    if (parsed.markPrices && typeof parsed.markPrices === 'object') {
      for (const [k, v] of Object.entries(parsed.markPrices)) {
        if (typeof v === 'number' && Number.isFinite(v) && v > 0) markPrices[k] = v
      }
    }

    const positions: Record<string, PaperPosition> = {}
    if (parsed.positions && typeof parsed.positions === 'object') {
      for (const [sym, pos] of Object.entries(parsed.positions)) {
        if (
          pos &&
          typeof pos === 'object' &&
          typeof pos.entryPrice === 'number' &&
          Number.isFinite(pos.entryPrice) &&
          typeof pos.qty === 'number' &&
          Number.isFinite(pos.qty)
        ) {
          positions[sym] = pos
        }
      }
    }

    const history: PaperTradeRecord[] = Array.isArray(parsed.history)
      ? parsed.history.filter(
          (r): r is PaperTradeRecord =>
            typeof r === 'object' &&
            r !== null &&
            typeof r.id === 'string' &&
            typeof r.netPnl === 'number' &&
            Number.isFinite(r.netPnl)
        )
      : []

    const lastClosedBarTime: Record<string, number> = {}
    if (parsed.lastClosedBarTime && typeof parsed.lastClosedBarTime === 'object') {
      for (const [k, v] of Object.entries(parsed.lastClosedBarTime)) {
        if (typeof v === 'number' && Number.isFinite(v)) lastClosedBarTime[k] = v
      }
    }

    return {
      initialBalance,
      availableBalance,
      peakEquity,
      markPrices,
      positions,
      history,
      lastClosedBarTime,
      config: {
        enabled: Boolean(cfg.enabled),
        marginPercent,
        leverage,
        longThreshold:
          typeof cfg.longThreshold === 'number' && Number.isFinite(cfg.longThreshold)
            ? Math.max(55, Math.min(95, cfg.longThreshold))
            : DEFAULT_PAPER_CONFIG.longThreshold,
        shortThreshold:
          typeof cfg.shortThreshold === 'number' && Number.isFinite(cfg.shortThreshold)
            ? Math.max(5, Math.min(45, cfg.shortThreshold))
            : DEFAULT_PAPER_CONFIG.shortThreshold,
        minRR:
          typeof cfg.minRR === 'number' && Number.isFinite(cfg.minRR) && cfg.minRR > 0
            ? cfg.minRR
            : DEFAULT_PAPER_CONFIG.minRR,
      },
    }
  } catch {
    return fallback
  }
}

export function savePaperAccount(account: PaperAccountState): void {
  try {
    localStorage.setItem(PAPER_STORAGE_KEY, JSON.stringify(account))
  } catch {
    // Ignore storage quota errors
  }
}

export function calcUnrealizedPnl(pos: PaperPosition, markPrice: number): number {
  if (!Number.isFinite(markPrice) || markPrice <= 0) return 0
  return pos.side === 'long'
    ? (markPrice - pos.entryPrice) * pos.qty
    : (pos.entryPrice - markPrice) * pos.qty
}

export function computeTotalEquity(account: PaperAccountState): number {
  let equity = account.availableBalance
  for (const pos of Object.values(account.positions)) {
    const mark = account.markPrices[pos.symbol] ?? pos.entryPrice
    const upnl = calcUnrealizedPnl(pos, mark)
    equity += Math.max(0, pos.margin + upnl)
  }
  return equity
}

/**
 * Guarantee valid directional SL / TP for manual test orders (Long: SL < entry < TP, Short: TP < entry < SL).
 * Falls back to 1.5x ATR / 3.0x ATR, or ±2% / ±4% if ATR is unavailable.
 */
export function resolveProtectiveLevels(
  side: PaperSide,
  entryPrice: number,
  insight: ActionableInsight | null,
  atr14: number | null
): { stopLoss: number; takeProfit: number } {
  if (insight && Number.isFinite(insight.invalidationPrice) && Number.isFinite(insight.targetPrice)) {
    if (
      side === 'long' &&
      insight.bias === 'bullish' &&
      insight.invalidationPrice > 0 &&
      insight.invalidationPrice < entryPrice * 0.999 &&
      insight.targetPrice > entryPrice * 1.001
    ) {
      return { stopLoss: insight.invalidationPrice, takeProfit: insight.targetPrice }
    }
    if (
      side === 'short' &&
      insight.bias === 'bearish' &&
      insight.targetPrice > 0 &&
      insight.targetPrice < entryPrice * 0.999 &&
      insight.invalidationPrice > entryPrice * 1.001
    ) {
      return { stopLoss: insight.invalidationPrice, takeProfit: insight.targetPrice }
    }
  }

  const hasAtr = atr14 !== null && Number.isFinite(atr14) && atr14 > 0
  if (side === 'long') {
    const sl = hasAtr ? Math.max(entryPrice * 0.5, entryPrice - atr14 * 1.5) : entryPrice * 0.98
    const tp = hasAtr ? entryPrice + atr14 * 3.0 : entryPrice * 1.04
    return { stopLoss: sl, takeProfit: tp }
  } else {
    const sl = hasAtr ? entryPrice + atr14 * 1.5 : entryPrice * 1.02
    const tp = hasAtr ? Math.max(entryPrice * 0.1, entryPrice - atr14 * 3.0) : entryPrice * 0.96
    return { stopLoss: sl, takeProfit: tp }
  }
}

export function openPaperPosition(
  account: PaperAccountState,
  params: {
    symbol: string
    timeframe: Timeframe
    side: PaperSide
    entryPrice: number
    stopLoss: number
    takeProfit: number
    entryScore: number
    barTime: number
    isManual?: boolean
  }
): { next: PaperAccountState; opened: boolean; error?: string } {
  const { symbol, timeframe, side, entryPrice, stopLoss, takeProfit, entryScore, barTime, isManual } =
    params

  if (account.positions[symbol]) {
    return { next: account, opened: false, error: `${symbol} 已有未平倉部位` }
  }
  if (!Number.isFinite(entryPrice) || entryPrice <= 0) {
    return { next: account, opened: false, error: '無效的入場報價' }
  }

  // Enforce strict directional SL/TP validity
  if (side === 'long' && !(stopLoss > 0 && stopLoss < entryPrice && takeProfit > entryPrice)) {
    return { next: account, opened: false, error: '多單止損/止盈方向不合法' }
  }
  if (side === 'short' && !(takeProfit > 0 && takeProfit < entryPrice && stopLoss > entryPrice)) {
    return { next: account, opened: false, error: '空單止損/止盈方向不合法' }
  }

  const margin = account.availableBalance * (account.config.marginPercent / 100)
  const notional = margin * account.config.leverage
  const openFee = notional * PAPER_FEE_RATE
  const totalCost = margin + openFee

  if (margin < 10 || totalCost > account.availableBalance) {
    return { next: account, opened: false, error: '可用保證金不足以支付倉位與手續費' }
  }

  const qty = notional / entryPrice
  const pos: PaperPosition = {
    id: `pos-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    symbol,
    timeframe,
    side,
    entryPrice,
    stopLoss,
    takeProfit,
    margin,
    leverage: account.config.leverage,
    notional,
    qty,
    openFee,
    entryScore,
    openedAt: Date.now(),
    openedBarTime: barTime,
    isManual,
  }

  const nextMarkPrices = { ...account.markPrices, [symbol]: entryPrice }
  const nextAccount: PaperAccountState = {
    ...account,
    availableBalance: Math.max(0, account.availableBalance - totalCost),
    markPrices: nextMarkPrices,
    positions: { ...account.positions, [symbol]: pos },
  }
  const equity = computeTotalEquity(nextAccount)
  nextAccount.peakEquity = Math.max(account.peakEquity, equity)

  return { next: nextAccount, opened: true }
}

export function closePaperPosition(
  account: PaperAccountState,
  symbol: string,
  exitPrice: number,
  exitBarTime: number,
  reason: PaperTradeRecord['closeReason']
): { next: PaperAccountState; closed: boolean; record?: PaperTradeRecord } {
  const pos = account.positions[symbol]
  if (!pos || !Number.isFinite(exitPrice) || exitPrice <= 0) {
    return { next: account, closed: false }
  }

  const grossPnl =
    pos.side === 'long'
      ? (exitPrice - pos.entryPrice) * pos.qty
      : (pos.entryPrice - exitPrice) * pos.qty
  const closeFee = pos.qty * exitPrice * PAPER_FEE_RATE
  // Net PnL includes both openFee and closeFee; openFee was already deducted from availableBalance at open
  const netPnl = grossPnl - pos.openFee - closeFee
  const refundToAvailable = Math.max(0, pos.margin + grossPnl - closeFee)
  const nextAvailable = account.availableBalance + refundToAvailable

  const nextPositions = { ...account.positions }
  delete nextPositions[symbol]

  const nextMarkPrices = { ...account.markPrices, [symbol]: exitPrice }
  const tempAccount: PaperAccountState = {
    ...account,
    availableBalance: nextAvailable,
    markPrices: nextMarkPrices,
    positions: nextPositions,
    lastClosedBarTime: { ...account.lastClosedBarTime, [symbol]: exitBarTime },
  }
  const equityAfter = computeTotalEquity(tempAccount)
  const cumulativeReturnPct =
    account.initialBalance > 0
      ? ((equityAfter - account.initialBalance) / account.initialBalance) * 100
      : 0

  const roiPct = pos.margin > 0 ? (netPnl / pos.margin) * 100 : 0

  const record: PaperTradeRecord = {
    id: `trd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    symbol: pos.symbol,
    timeframe: pos.timeframe,
    side: pos.side,
    entryPrice: pos.entryPrice,
    exitPrice,
    qty: pos.qty,
    margin: pos.margin,
    leverage: pos.leverage,
    entryScore: pos.entryScore,
    openedAt: pos.openedAt,
    closedAt: Date.now(),
    openedBarTime: pos.openedBarTime,
    closedBarTime: exitBarTime,
    closeReason: reason,
    netPnl,
    roiPct,
    cumulativeReturnPct,
  }

  const nextAccount: PaperAccountState = {
    ...tempAccount,
    peakEquity: Math.max(account.peakEquity, equityAfter),
    history: [record, ...account.history],
  }

  return { next: nextAccount, closed: true, record }
}

/**
 * Evaluate automatic SL / TP exit on every market tick (WS or REST polling).
 * Conservative rule: if the same bar hits both SL and TP, ALWAYS trigger SL first.
 */
export function evaluatePositionExitOnTick(
  account: PaperAccountState,
  symbol: string,
  latestPrice: number,
  currentBar: Candle
): { next: PaperAccountState; closedRecord?: PaperTradeRecord; changed: boolean } {
  if (!Number.isFinite(latestPrice) || latestPrice <= 0) {
    return { next: account, changed: false }
  }

  const prevMark = account.markPrices[symbol]
  let working: PaperAccountState =
    prevMark === latestPrice
      ? account
      : {
          ...account,
          markPrices: { ...account.markPrices, [symbol]: latestPrice },
        }

  const pos = working.positions[symbol]
  if (pos) {
    const isLong = pos.side === 'long'
    const hitSL = isLong
      ? latestPrice <= pos.stopLoss || currentBar.low <= pos.stopLoss
      : latestPrice >= pos.stopLoss || currentBar.high >= pos.stopLoss
    const hitTP = isLong
      ? latestPrice >= pos.takeProfit || currentBar.high >= pos.takeProfit
      : latestPrice <= pos.takeProfit || currentBar.low <= pos.takeProfit

    if (hitSL) {
      const closed = closePaperPosition(working, symbol, pos.stopLoss, currentBar.time, '觸及止損')
      return { next: closed.next, closedRecord: closed.record, changed: true }
    }
    if (hitTP) {
      const closed = closePaperPosition(working, symbol, pos.takeProfit, currentBar.time, '觸及止盈')
      return { next: closed.next, closedRecord: closed.record, changed: true }
    }
  }

  const equity = computeTotalEquity(working)
  if (equity > working.peakEquity) {
    working = { ...working, peakEquity: equity }
    return { next: working, changed: true }
  }

  return { next: working, changed: prevMark !== latestPrice }
}

/**
 * Evaluate automatic entry rules (cooldown lock, score thresholds, R:R >= minRR, valid SL/TP)
 */
export function evaluateAutoEntry(
  account: PaperAccountState,
  params: {
    symbol: string
    timeframe: Timeframe
    isLoading: boolean
    bars: Candle[]
    score: number
    insight: ActionableInsight
  }
): { next: PaperAccountState; opened: boolean } {
  const { symbol, timeframe, isLoading, bars, score, insight } = params
  const { config } = account

  if (!config.enabled || isLoading || bars.length < 60 || account.positions[symbol]) {
    return { next: account, opened: false }
  }

  const currentBar = bars[bars.length - 1]
  // Cooldown lock: cannot re-enter on the same candle that just closed a position
  if (currentBar.time <= (account.lastClosedBarTime[symbol] ?? 0)) {
    return { next: account, opened: false }
  }

  let side: PaperSide | null = null
  if (score >= config.longThreshold) side = 'long'
  else if (score <= config.shortThreshold) side = 'short'
  if (!side) return { next: account, opened: false }

  if (!Number.isFinite(insight.riskRewardRatio) || insight.riskRewardRatio < config.minRR) {
    return { next: account, opened: false }
  }

  const entryPrice = currentBar.close
  const sl = insight.invalidationPrice
  const tp = insight.targetPrice

  if (!Number.isFinite(sl) || !Number.isFinite(tp)) {
    return { next: account, opened: false }
  }
  if (side === 'long' && !(sl > 0 && sl < entryPrice && tp > entryPrice)) {
    return { next: account, opened: false }
  }
  if (side === 'short' && !(tp > 0 && tp < entryPrice && sl > entryPrice)) {
    return { next: account, opened: false }
  }

  const result = openPaperPosition(account, {
    symbol,
    timeframe,
    side,
    entryPrice,
    stopLoss: sl,
    takeProfit: tp,
    entryScore: score,
    barTime: currentBar.time,
    isManual: false,
  })
  return { next: result.next, opened: result.opened }
}

/* =====================================================
   UTC+8 DAY / WEEK (MONDAY) / MONTH PERFORMANCE ENGINE
   ===================================================== */

function toMs(ts: number): number {
  return ts < 1e12 ? ts * 1000 : ts
}

function getUTC8DateParts(ms: number): { year: number; month: number; day: number; dow: number } {
  const d = new Date(ms + 8 * 3600 * 1000)
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    dow: d.getUTCDay(), // 0 = Sun, 1 = Mon, ... 6 = Sat
  }
}

export function getDayKeyUTC8(ms: number): { key: string; label: string } {
  const { year, month, day } = getUTC8DateParts(ms)
  const mm = String(month).padStart(2, '0')
  const dd = String(day).padStart(2, '0')
  return { key: `${year}-${mm}-${dd}`, label: `${mm}/${dd}` }
}

/**
 * Shared UTC+8 Monday key generator so "thisWeek" and "byWeek" align 100% across year boundaries
 */
export function getWeekMondayKeyUTC8(ms: number): { key: string; label: string } {
  const shiftedMs = ms + 8 * 3600 * 1000
  const d = new Date(shiftedMs)
  const dow = d.getUTCDay()
  const daysSinceMonday = (dow + 6) % 7
  const mondayDate = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - daysSinceMonday)
  )
  const y = mondayDate.getUTCFullYear()
  const mm = String(mondayDate.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(mondayDate.getUTCDate()).padStart(2, '0')
  return { key: `${y}-${mm}-${dd}`, label: `${mm}/${dd} 週` }
}

export function getMonthKeyUTC8(ms: number): { key: string; label: string } {
  const { year, month } = getUTC8DateParts(ms)
  const mm = String(month).padStart(2, '0')
  return { key: `${year}-${mm}`, label: `${year}/${mm}` }
}

function makeEmptyBucket(key: string, label: string): PeriodPerformanceBucket {
  return {
    key,
    label,
    trades: 0,
    wins: 0,
    losses: 0,
    winRate: null,
    netPnl: 0,
    roiPct: 0,
  }
}

function aggregateBuckets(
  history: PaperTradeRecord[],
  initialBalance: number,
  keyFn: (ms: number) => { key: string; label: string }
): Map<string, PeriodPerformanceBucket> {
  const map = new Map<string, PeriodPerformanceBucket>()

  for (const tr of history) {
    const ms = toMs(tr.closedAt)
    const { key, label } = keyFn(ms)
    const bucket = map.get(key) ?? makeEmptyBucket(key, label)
    bucket.trades += 1
    if (tr.netPnl > 0) bucket.wins += 1
    else bucket.losses += 1
    bucket.netPnl += tr.netPnl
    map.set(key, bucket)
  }

  for (const b of map.values()) {
    b.winRate = b.trades > 0 ? (b.wins / b.trades) * 100 : null
    b.roiPct = initialBalance > 0 ? (b.netPnl / initialBalance) * 100 : 0
  }

  return map
}

export function computePerformanceStats(account: PaperAccountState): PaperPerformanceStats {
  const { initialBalance, history } = account
  const totalEquity = computeTotalEquity(account)
  const totalReturnPnl = totalEquity - initialBalance
  const totalReturnPct = initialBalance > 0 ? (totalReturnPnl / initialBalance) * 100 : 0

  let unrealizedPnl = 0
  for (const pos of Object.values(account.positions)) {
    const mark = account.markPrices[pos.symbol] ?? pos.entryPrice
    unrealizedPnl += calcUnrealizedPnl(pos, mark)
  }

  let realizedPnl = 0
  let totalWins = 0
  let totalLosses = 0
  let grossProfit = 0
  let grossLossAbs = 0

  for (const tr of history) {
    realizedPnl += tr.netPnl
    if (tr.netPnl > 0) {
      totalWins += 1
      grossProfit += tr.netPnl
    } else {
      totalLosses += 1
      grossLossAbs += Math.abs(tr.netPnl)
    }
  }

  const totalTrades = history.length
  const realizedRoiPct = initialBalance > 0 ? (realizedPnl / initialBalance) * 100 : 0
  const overallWinRate = totalTrades > 0 ? (totalWins / totalTrades) * 100 : null

  let profitFactor: number | null = null
  let profitFactorLabel = '--'
  if (grossLossAbs > 0) {
    profitFactor = grossProfit / grossLossAbs
    profitFactorLabel = profitFactor.toFixed(2)
  } else if (grossProfit > 0) {
    profitFactor = null
    profitFactorLabel = '∞'
  }

  const peak = Math.max(account.peakEquity, totalEquity, initialBalance)
  const maxDrawdownPct = peak > 0 ? Math.max(0, ((peak - totalEquity) / peak) * 100) : 0

  const nowMs = Date.now()
  const dayMap = aggregateBuckets(history, initialBalance, getDayKeyUTC8)
  const weekMap = aggregateBuckets(history, initialBalance, getWeekMondayKeyUTC8)
  const monthMap = aggregateBuckets(history, initialBalance, getMonthKeyUTC8)

  const todayInfo = getDayKeyUTC8(nowMs)
  const weekInfo = getWeekMondayKeyUTC8(nowMs)
  const monthInfo = getMonthKeyUTC8(nowMs)

  const today = dayMap.get(todayInfo.key) ?? makeEmptyBucket(todayInfo.key, '今日')
  const thisWeek = weekMap.get(weekInfo.key) ?? makeEmptyBucket(weekInfo.key, '本週')
  const thisMonth = monthMap.get(monthInfo.key) ?? makeEmptyBucket(monthInfo.key, '本月')

  const sortDesc = (a: PeriodPerformanceBucket, b: PeriodPerformanceBucket) =>
    b.key.localeCompare(a.key)

  return {
    totalEquity,
    totalReturnPnl,
    totalReturnPct,
    realizedPnl,
    realizedRoiPct,
    unrealizedPnl,
    overallWinRate,
    totalTrades,
    totalWins,
    totalLosses,
    profitFactor,
    profitFactorLabel,
    maxDrawdownPct,
    today,
    thisWeek,
    thisMonth,
    byDay: Array.from(dayMap.values()).sort(sortDesc),
    byWeek: Array.from(weekMap.values()).sort(sortDesc),
    byMonth: Array.from(monthMap.values()).sort(sortDesc),
  }
}

export function buildPaperReviewPrompt(
  account: PaperAccountState,
  stats: PaperPerformanceStats
): string {
  const fmtWr = (wr: number | null) => (wr === null ? '--' : `${wr.toFixed(1)}%`)
  const recent5 = account.history.slice(0, 5)
  const recentLines =
    recent5.length > 0
      ? recent5
          .map(
            (t, idx) =>
              `${idx + 1}. ${t.symbol}(${t.timeframe}) ${t.side === 'long' ? '做多' : '做空'} | 入場 ${formatPrice(t.entryPrice, t.entryPrice)} → 出場 ${formatPrice(t.exitPrice, t.entryPrice)} | 共振 ${t.entryScore}分 | ${t.closeReason} | 淨損益 ${t.netPnl >= 0 ? '+' : ''}${t.netPnl.toFixed(2)} USDT (${t.roiPct >= 0 ? '+' : ''}${t.roiPct.toFixed(1)}%)`
          )
          .join('\n')
      : '尚無已平倉歷史紀錄'

  return [
    '請以實戰風控操盤員角度，深度檢討我目前的模擬盤績效並給出具體參數或風控優化建議：',
    `【帳戶總覽】初始資金: ${account.initialBalance} USDT | 總淨值: ${stats.totalEquity.toFixed(2)} USDT | 累計總報酬: ${stats.totalReturnPct >= 0 ? '+' : ''}${stats.totalReturnPct.toFixed(2)}% | 已實現報酬: ${stats.realizedRoiPct >= 0 ? '+' : ''}${stats.realizedRoiPct.toFixed(2)}% | 盈虧因子 PF: ${stats.profitFactorLabel} | 最大回撤 MDD: ${stats.maxDrawdownPct.toFixed(2)}%`,
    `【日/週/月勝率 (UTC+8)】總勝率: ${fmtWr(stats.overallWinRate)} (${stats.totalWins}勝 ${stats.totalLosses}負) | 今日: ${fmtWr(stats.today.winRate)} (${stats.today.netPnl >= 0 ? '+' : ''}${stats.today.netPnl.toFixed(2)}U) | 本週: ${fmtWr(stats.thisWeek.winRate)} (${stats.thisWeek.netPnl >= 0 ? '+' : ''}${stats.thisWeek.netPnl.toFixed(2)}U) | 本月: ${fmtWr(stats.thisMonth.winRate)} (${stats.thisMonth.netPnl >= 0 ? '+' : ''}${stats.thisMonth.netPnl.toFixed(2)}U)`,
    `【自動策略參數】倉位 ${account.config.marginPercent}% | 槓桿 ${account.config.leverage}x | 多空門檻 ${account.config.longThreshold}/${account.config.shortThreshold} | 最低 R:R ${account.config.minRR}`,
    `【最近 5 筆成交明細】`,
    recentLines,
  ].join('\n')
}
