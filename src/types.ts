export type Timeframe = '15m' | '1h' | '4h' | '1d' | '1w' | '1M'

export type DataSourceMode = 'binance' | 'okx' | 'error'

export type MacroTrend = 'bullish' | 'bearish' | 'neutral'

export interface Candle {
  time: number // Unix timestamp in UTC seconds
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export interface Ticker24h {
  lastPrice: number
  priceChangePercent: number
  highPrice: number
  lowPrice: number
  openPrice: number
}

export interface IndicatorToggles {
  ema: boolean
  bb: boolean
  fvg: boolean
  fib: boolean
  wavesHarmonics: boolean
  rsi: boolean
  macd: boolean
}

export interface BollingerPoint {
  time: number
  upper: number
  middle: number
  lower: number
  bandwidthPct: number
  percentB: number
  isSqueeze: boolean
}

export interface AssetCapitalFlow {
  symbol: 'BTCUSDT' | 'ETHUSDT'
  net15m: number
  net1h: number
  net4h: number
  net24h: number
  buyRatio1h: number
  buyRatio24h: number
  hourlyBars: Array<{ time: number; net: number }>
  status: 'inflow' | 'outflow' | 'neutral'
  source: string
  methodology: string
  updatedAt: string
  error?: string
}

export interface BlackRockEtfFlow {
  ticker: 'IBIT' | 'ETHA'
  underlying: 'BTC' | 'ETH'
  price: number
  changePct: number
  netIntraday: number // USD directional money flow (latest session)
  net5d: number // USD 5-day directional money flow
  dollarVolume1d: number
  flowStrengthPct: number // netIntraday / dollarVolume1d * 100
  recentBars: Array<{ time: number; net: number }>
  status: 'inflow' | 'outflow' | 'neutral'
  isLargeAlert: boolean
  source: string
  methodology: string
  updatedAt: string
  error?: string
}

export interface FlowAlertItem {
  id: string
  source: string
  direction: 'inflow' | 'outflow'
  amountUsd: number
  message: string
  timestamp: string
}

export interface CapitalFlowSnapshot {
  btc: AssetCapitalFlow | null
  eth: AssetCapitalFlow | null
  ibit: BlackRockEtfFlow | null
  etha: BlackRockEtfFlow | null
}

export interface SeriesPoint {
  time: number
  value: number
}

export interface MacdPoint {
  time: number
  macd: number
  signal: number
  histogram: number
}

export interface KeyLevel {
  id: string
  price: number
  label?: string
  isAuto?: boolean
}

export interface FvgZone {
  id: string
  type: 'bullish' | 'bearish'
  top: number
  bottom: number
  time: number
  barIndex: number
}

export interface FibRetracement {
  swingHigh: number
  swingLow: number
  level618: number
  direction: 'up' | 'down'
  highTime: number
  lowTime: number
}

export interface VolumeSpike {
  time: number
  multiple: number
  isBullish: boolean
}

export interface SwingPoint {
  time: number
  price: number
  barIndex: number
  type: 'high' | 'low'
}

export interface WyckoffSignal {
  type: 'spring' | 'utad'
  time: number
  price: number
  referenceLevel: number
  description: string
}

export interface HarmonicPoint {
  label: 'X' | 'A' | 'B' | 'C' | 'D'
  time: number
  price: number
  barIndex: number
}

export interface HarmonicPattern {
  name: 'Gartley' | 'Bat' | 'Butterfly' | 'Crab' | 'Cypher'
  nameZh: string
  direction: 'bullish' | 'bearish'
  status: 'completed' | 'forming'
  points: HarmonicPoint[]
  przLow: number
  przHigh: number
  ratios: {
    abXa: number
    bcAb: number
    adXa: number
  }
}

export interface WavePoint {
  label: string // W1..W5 or A, B, C
  time: number
  price: number
  barIndex: number
}

export interface ElliottWaveResult {
  kind: 'impulse' | 'correction'
  direction: 'bullish' | 'bearish'
  points: WavePoint[]
  summary: string
  cTarget100?: number
  cTarget1618?: number
}

export interface ResonanceFactor {
  id: string
  name: string
  status: 'bullish' | 'bearish' | 'neutral'
  scoreDelta: number
  maxDelta: number
  detail: string
  triggered: boolean
}

export interface ActionableInsight {
  action: string
  bias: 'bullish' | 'bearish' | 'neutral'
  entryZone: string
  entryMid: number
  invalidationPrice: number
  invalidationReason: string
  targetPrice: number
  riskRewardRatio: number
  summary: string
}

export type BiasType = 'strong-bull' | 'bull' | 'neutral' | 'bear' | 'strong-bear'

export interface ResonanceResult {
  score: number
  biasLabel: '強力看多' | '偏多觀察' | '震盪觀望' | '偏空警戒' | '強力看空'
  biasType: BiasType
  macroTrend: MacroTrend
  macroDetail: string
  factors: ResonanceFactor[]
  insight: ActionableInsight
  ema20: number | null
  ema50: number | null
  ema200: number | null
  atr14: number | null
  rsi14: number | null
  macdLatest: MacdPoint | null
  bbLatest: BollingerPoint | null
  bbSqueeze: boolean
  volMultiple: number | null
  activeFvgs: FvgZone[]
  allUnmitigatedFvgs: FvgZone[]
  fib: FibRetracement | null
  volumeSpikes: VolumeSpike[]
  swings: SwingPoint[]
  wyckoff: WyckoffSignal | null
  harmonic: HarmonicPattern | null
  elliottWave: ElliottWaveResult | null
  ema20Series: SeriesPoint[]
  ema50Series: SeriesPoint[]
  ema200Series: SeriesPoint[]
  bbSeries: BollingerPoint[]
  volSma20Series: SeriesPoint[]
  rsiSeries: SeriesPoint[]
  macdSeries: MacdPoint[]
  hudMap: Map<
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
  >
}

export type DrawingTool =
  | 'cursor'
  | 'trendline'
  | 'ray'
  | 'extended'
  | 'hline'
  | 'hray'
  | 'vline'
  | 'channel'
  | 'fib'
  | 'fib_ext'
  | 'rect'
  | 'arrow'
  | 'path'
  | 'long_pos'
  | 'short_pos'
  | 'measure'
  | 'text'

export type DrawableType = Exclude<DrawingTool, 'cursor'>

export type DrawingLineStyle = 'solid' | 'dashed' | 'dotted'

export interface DrawingAnchor {
  time: number
  price: number
}

export interface DrawingItem {
  id: string
  type: DrawableType
  /**
   * Anchor points:
   * - 1 pt: hline, hray, vline, text
   * - 2 pts: trendline, ray, extended, fib, rect, arrow, measure
   * - 3 pts: channel (p0,p1=base, p2=parallel offset), fib_ext (A,B,C),
   *          long_pos / short_pos (p0={entryTime,entryPrice}, p1={endTime,tpPrice}, p2={endTime,slPrice})
   * - N pts: path
   */
  points: DrawingAnchor[]
  color: string
  lineWidth: 1 | 2 | 3
  lineStyle: DrawingLineStyle
  text?: string
  locked?: boolean
}

export interface ChatMessage {
  id: string
  role: 'user' | 'model'
  text: string
  timestamp: string
  isError?: boolean
}

export type PaperSide = 'long' | 'short'

export interface PaperConfig {
  enabled: boolean
  marginPercent: 10 | 25 | 50
  leverage: 1 | 3 | 5
  longThreshold: number
  shortThreshold: number
  minRR: number
}

export interface PaperPosition {
  id: string
  symbol: string
  timeframe: Timeframe
  side: PaperSide
  entryPrice: number
  stopLoss: number
  takeProfit: number
  margin: number
  leverage: number
  notional: number
  qty: number
  openFee: number
  entryScore: number
  openedAt: number // ms timestamp
  openedBarTime: number // candle open time in UTC seconds
  isManual?: boolean
}

export interface PaperTradeRecord {
  id: string
  symbol: string
  timeframe: Timeframe
  side: PaperSide
  entryPrice: number
  exitPrice: number
  qty: number
  margin: number
  leverage: number
  entryScore: number
  openedAt: number // ms
  closedAt: number // ms
  openedBarTime: number // UTC sec
  closedBarTime: number // UTC sec
  closeReason: '觸及止盈' | '觸及止損' | '手動平倉'
  netPnl: number
  roiPct: number
  cumulativeReturnPct: number
}

export interface PaperAccountState {
  initialBalance: number
  availableBalance: number
  peakEquity: number
  markPrices: Record<string, number>
  positions: Record<string, PaperPosition>
  history: PaperTradeRecord[]
  lastClosedBarTime: Record<string, number>
  config: PaperConfig
}

export interface PeriodPerformanceBucket {
  key: string
  label: string
  trades: number
  wins: number
  losses: number
  winRate: number | null
  netPnl: number
  roiPct: number
}

export interface PaperPerformanceStats {
  totalEquity: number
  totalReturnPnl: number
  totalReturnPct: number
  realizedPnl: number
  realizedRoiPct: number
  unrealizedPnl: number
  overallWinRate: number | null
  totalTrades: number
  totalWins: number
  totalLosses: number
  profitFactor: number | null
  profitFactorLabel: string
  maxDrawdownPct: number
  today: PeriodPerformanceBucket
  thisWeek: PeriodPerformanceBucket
  thisMonth: PeriodPerformanceBucket
  byDay: PeriodPerformanceBucket[]
  byWeek: PeriodPerformanceBucket[]
  byMonth: PeriodPerformanceBucket[]
}

