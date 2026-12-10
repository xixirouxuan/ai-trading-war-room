import { useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Crosshair,
  Download,
  Minus,
  Plus,
  ShieldAlert,
  Target,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react'
import type {
  AssetCapitalFlow,
  BlackRockEtfFlow,
  CapitalFlowSnapshot,
  KeyLevel,
  ResonanceResult,
  Timeframe,
} from '../types'
import { formatPrice, formatUsdtFlow, generateMonitorBotScript } from '../utils/indicators'

interface ResonancePanelProps {
  symbol: string
  timeframe: Timeframe
  currentPrice: number
  analysis: ResonanceResult | null
  keyLevels: KeyLevel[]
  capitalFlow?: CapitalFlowSnapshot
  onAddKeyLevel: (price: number) => void
  onDeleteKeyLevel: (id: string) => void
  lastUpdatedAt: string | null
}

function BlackRockEtfMiniCard({ etf }: { etf: BlackRockEtfFlow | null }) {
  if (!etf) {
    return (
      <div className="rounded bg-[#1e222d] border border-[#2a2e39] p-2 text-[10px] text-[#848e9c]">
        載入貝萊德 ETF 中...
      </div>
    )
  }

  if (etf.error) {
    return (
      <div className="rounded bg-[#1e222d] border border-[#ef5350]/40 p-2 space-y-1">
        <div className="flex items-center justify-between gap-1">
          <span className="text-xs font-bold text-white font-mono-num">{etf.ticker}</span>
          <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#ef5350]/20 text-[#ef5350] font-semibold">
            無法取得
          </span>
        </div>
        <p className="text-[10px] text-[#ef5350]/90 leading-snug">{etf.error}</p>
        <div className="text-[9px] text-[#848e9c] font-mono-num">
          來源：{etf.source} · {etf.updatedAt}
        </div>
      </div>
    )
  }

  const isPos = etf.netIntraday >= 0
  const maxAbs = Math.max(1, ...etf.recentBars.map((b) => Math.abs(b.net)))

  return (
    <div
      className={`rounded bg-[#1e222d] border p-2 space-y-1.5 ${
        etf.isLargeAlert
          ? isPos
            ? 'border-[#26a69a]/70'
            : 'border-[#ef5350]/70'
          : 'border-[#2a2e39]'
      }`}
    >
      <div className="flex items-center justify-between gap-1">
        <div className="flex items-center gap-1 min-w-0">
          <span className="text-xs font-bold text-white font-mono-num">{etf.ticker}</span>
          <span className="text-[9px] text-[#848e9c] font-mono-num">
            ${etf.price.toFixed(2)}
          </span>
        </div>
        {etf.isLargeAlert ? (
          <span
            className={`inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded animate-pulse ${
              isPos ? 'bg-[#26a69a]/25 text-[#26a69a]' : 'bg-[#ef5350]/25 text-[#ef5350]'
            }`}
          >
            <AlertTriangle className="w-2.5 h-2.5" />
            大額
          </span>
        ) : (
          <span
            className={`text-[10px] font-mono-num font-semibold ${
              etf.changePct >= 0 ? 'text-[#26a69a]' : 'text-[#ef5350]'
            }`}
          >
            {etf.changePct >= 0 ? '+' : ''}
            {etf.changePct.toFixed(2)}%
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[10px] font-mono-num">
        <span className="text-[#848e9c]">盤中淨流</span>
        <span className={`text-right font-semibold ${isPos ? 'text-[#26a69a]' : 'text-[#ef5350]'}`}>
          {formatUsdtFlow(etf.netIntraday)}
        </span>
        <span className="text-[#848e9c]">5日累計</span>
        <span
          className={`text-right font-semibold ${
            etf.net5d >= 0 ? 'text-[#26a69a]' : 'text-[#ef5350]'
          }`}
        >
          {formatUsdtFlow(etf.net5d)}
        </span>
        <span className="text-[#848e9c]">日成交額</span>
        <span className="text-right text-[#d1d4dc]">
          {formatUsdtFlow(etf.dollarVolume1d).replace(/^[+-]/, '')}
        </span>
      </div>

      {etf.recentBars.length > 0 && (
        <div className="flex items-end gap-0.5 h-5 pt-0.5" title="貝萊德 ETF 近 12 根 15m 盤中資金流">
          {etf.recentBars.slice(-12).map((b) => {
            const pct = Math.max(12, Math.round((Math.abs(b.net) / maxAbs) * 100))
            return (
              <div
                key={b.time}
                className={`flex-1 rounded-t-[1px] ${b.net >= 0 ? 'bg-[#26a69a]/80' : 'bg-[#ef5350]/80'}`}
                style={{ height: `${pct}%` }}
              />
            )
          })}
        </div>
      )}

      <div className="text-[9px] text-[#848e9c] font-mono-num truncate" title={`${etf.source} | ${etf.methodology}`}>
        {etf.source} · {etf.updatedAt}
      </div>
    </div>
  )
}

function CapitalFlowMiniCard({ flow }: { flow: AssetCapitalFlow | null }) {
  if (!flow) {
    return (
      <div className="rounded bg-[#1e222d] border border-[#2a2e39] p-2 text-[10px] text-[#848e9c]">
        載入資金流中...
      </div>
    )
  }

  const label = flow.symbol.replace(/USDT$/, '')

  if (flow.error) {
    return (
      <div className="rounded bg-[#1e222d] border border-[#ef5350]/40 p-2 space-y-1">
        <div className="flex items-center justify-between gap-1">
          <span className="text-xs font-bold text-white font-mono-num">{label} 現貨</span>
          <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#ef5350]/20 text-[#ef5350] font-semibold">
            無法取得
          </span>
        </div>
        <p className="text-[10px] text-[#ef5350]/90 leading-snug">{flow.error}</p>
        <div className="text-[9px] text-[#848e9c] font-mono-num">
          {flow.source} · {flow.updatedAt}
        </div>
      </div>
    )
  }

  const is1hPos = flow.net1h >= 0
  const is24hPos = flow.net24h >= 0
  const maxAbsBar = Math.max(1, ...flow.hourlyBars.map((b) => Math.abs(b.net)))
  const largeThreshold = flow.symbol === 'BTCUSDT' ? 25_000_000 : 10_000_000
  const isLargeSpot = Math.abs(flow.net1h) >= largeThreshold

  return (
    <div
      className={`rounded bg-[#1e222d] border p-2 space-y-1.5 ${
        isLargeSpot
          ? is1hPos
            ? 'border-[#26a69a]/70'
            : 'border-[#ef5350]/70'
          : 'border-[#2a2e39]'
      }`}
    >
      <div className="flex items-center justify-between gap-1">
        <span className="text-xs font-bold text-white font-mono-num">{label} 現貨</span>
        <span
          className={`inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded ${
            flow.status === 'inflow'
              ? 'bg-[#26a69a]/20 text-[#26a69a]'
              : flow.status === 'outflow'
                ? 'bg-[#ef5350]/20 text-[#ef5350]'
                : 'bg-[#2a2e39] text-[#848e9c]'
          }`}
        >
          {flow.status === 'inflow' && <ArrowUpRight className="w-2.5 h-2.5" />}
          {flow.status === 'outflow' && <ArrowDownRight className="w-2.5 h-2.5" />}
          {isLargeSpot ? '大額警報' : flow.status === 'inflow' ? '淨流入' : flow.status === 'outflow' ? '淨流出' : '平衡'}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[10px] font-mono-num">
        <span className="text-[#848e9c]" title="包含當前尚未收盤的滾動 15m K 線，盤中數值會隨吃單快速變化">15m*</span>
        <span className={`text-right font-semibold ${flow.net15m >= 0 ? 'text-[#26a69a]' : 'text-[#ef5350]'}`}>
          {formatUsdtFlow(flow.net15m)}
        </span>
        <span className="text-[#848e9c]">1H</span>
        <span className={`text-right font-semibold ${is1hPos ? 'text-[#26a69a]' : 'text-[#ef5350]'}`}>
          {formatUsdtFlow(flow.net1h)}
        </span>
        <span className="text-[#848e9c]">4H</span>
        <span className={`text-right font-semibold ${flow.net4h >= 0 ? 'text-[#26a69a]' : 'text-[#ef5350]'}`}>
          {formatUsdtFlow(flow.net4h)}
        </span>
        <span className="text-[#848e9c]">24H</span>
        <span className={`text-right font-semibold ${is24hPos ? 'text-[#26a69a]' : 'text-[#ef5350]'}`}>
          {formatUsdtFlow(flow.net24h)}
        </span>
      </div>

      {/* Active Buy vs Sell Pressure Bar (1H) */}
      <div>
        <div className="flex items-center justify-between text-[9px] font-mono-num text-[#848e9c] mb-0.5">
          <span>買 {flow.buyRatio1h.toFixed(1)}%</span>
          <span>賣 {(100 - flow.buyRatio1h).toFixed(1)}%</span>
        </div>
        <div className="w-full h-1.5 rounded-full bg-[#ef5350]/70 overflow-hidden">
          <div
            className="h-full bg-[#26a69a]"
            style={{ width: `${Math.min(100, Math.max(0, flow.buyRatio1h))}%` }}
          />
        </div>
      </div>

      {/* 12H Hourly Net Flow Mini Histogram */}
      {flow.hourlyBars.length > 0 && (
        <div className="flex items-end gap-0.5 h-6 pt-1" title="近 12 小時每小時主動淨流入/流出">
          {flow.hourlyBars.slice(-12).map((b) => {
            const pct = Math.max(12, Math.round((Math.abs(b.net) / maxAbsBar) * 100))
            return (
              <div
                key={b.time}
                className={`flex-1 rounded-t-[1px] ${b.net >= 0 ? 'bg-[#26a69a]/80' : 'bg-[#ef5350]/80'}`}
                style={{ height: `${pct}%` }}
              />
            )
          })}
        </div>
      )}

      <div className="text-[9px] text-[#848e9c] font-mono-num truncate" title={`${flow.source} | ${flow.methodology}`}>
        {flow.source} · {flow.updatedAt}
      </div>
    </div>
  )
}

function getBiasStyles(biasType: ResonanceResult['biasType']) {
  switch (biasType) {
    case 'strong-bull':
      return {
        color: '#26a69a',
        badgeBg: 'bg-[#26a69a]/20 text-[#26a69a] border-[#26a69a]/40',
      }
    case 'bull':
      return {
        color: '#4db6ac',
        badgeBg: 'bg-[#26a69a]/15 text-[#4db6ac] border-[#26a69a]/30',
      }
    case 'bear':
      return {
        color: '#e57373',
        badgeBg: 'bg-[#ef5350]/15 text-[#e57373] border-[#ef5350]/30',
      }
    case 'strong-bear':
      return {
        color: '#ef5350',
        badgeBg: 'bg-[#ef5350]/20 text-[#ef5350] border-[#ef5350]/40',
      }
    default:
      return {
        color: '#f5c542',
        badgeBg: 'bg-[#f5c542]/15 text-[#f5c542] border-[#f5c542]/30',
      }
  }
}

export function ResonancePanel({
  symbol,
  timeframe,
  currentPrice,
  analysis,
  keyLevels,
  capitalFlow,
  onAddKeyLevel,
  onDeleteKeyLevel,
  lastUpdatedAt,
}: ResonancePanelProps) {
  const [newLevelInput, setNewLevelInput] = useState('')
  const [levelError, setLevelError] = useState<string | null>(null)

  const handleAddSubmit = (e: FormEvent) => {
    e.preventDefault()
    const parsed = Number.parseFloat(newLevelInput.trim())
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setLevelError('請輸入有效正數價格')
      return
    }
    if (keyLevels.some((kl) => Math.abs(kl.price - parsed) < 1e-8)) {
      setLevelError('此關鍵價位已存在')
      return
    }
    setLevelError(null)
    onAddKeyLevel(parsed)
    setNewLevelInput('')
  }

  const handleExportBot = () => {
    const code = generateMonitorBotScript(symbol, timeframe, keyLevels)
    const blob = new Blob([code], { type: 'text/x-python;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'monitor_bot.py'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  if (!analysis) {
    return (
      <div className="p-4 text-xs text-[#848e9c] flex items-center justify-center h-full">
        正在運算九維結構共振模型...
      </div>
    )
  }

  const { score, biasLabel, biasType, macroTrend, factors, insight } = analysis
  const biasStyles = getBiasStyles(biasType)
  const radius = 72
  const arcLength = Math.PI * radius
  const dashOffset = arcLength * (1 - score / 100)
  const needleAngle = -90 + (score / 100) * 180

  const macroBadge =
    macroTrend === 'bullish'
      ? { text: '1D 宏觀多頭', cls: 'bg-[#26a69a]/15 text-[#26a69a] border-[#26a69a]/35' }
      : macroTrend === 'bearish'
        ? { text: '1D 宏觀空頭', cls: 'bg-[#ef5350]/15 text-[#ef5350] border-[#ef5350]/35' }
        : { text: '1D 宏觀震盪', cls: 'bg-[#f5c542]/15 text-[#f5c542] border-[#f5c542]/35' }

  return (
    <div className="warroom-scroll flex flex-col gap-3 p-3 overflow-y-auto h-full">
      {/* Block A: Resonance Gauge + 1D Macro Trend */}
      <section className="rounded-lg bg-[#131722] border border-[#2a2e39] p-3">
        <div className="flex items-center justify-between gap-2 mb-1">
          <h2 className="text-xs font-semibold text-[#d1d4dc]">綜合共振儀表板</h2>
          <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded border ${macroBadge.cls}`}>
            {macroBadge.text}
          </span>
        </div>

        <div className="relative flex flex-col items-center pt-1 pb-1">
          <svg
            viewBox="0 0 180 102"
            className="w-44 h-25 overflow-visible"
            role="img"
            aria-label={`綜合共振評分 ${score} 分，偏向 ${biasLabel}`}
          >
            <defs>
              <linearGradient id="resonanceGaugeGradV2" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#ef5350" />
                <stop offset="50%" stopColor="#f5c542" />
                <stop offset="100%" stopColor="#26a69a" />
              </linearGradient>
            </defs>
            <path
              d="M 18 90 A 72 72 0 0 1 162 90"
              fill="none"
              stroke="#2a2e39"
              strokeWidth="12"
              strokeLinecap="round"
            />
            <path
              d="M 18 90 A 72 72 0 0 1 162 90"
              fill="none"
              stroke="url(#resonanceGaugeGradV2)"
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray={arcLength}
              strokeDashoffset={dashOffset}
              style={{ transition: 'stroke-dashoffset 0.5s ease-out' }}
            />
            <g
              transform={`translate(90, 90) rotate(${needleAngle})`}
              style={{ transition: 'transform 0.5s ease-out' }}
            >
              <line
                x1="0"
                y1="0"
                x2="0"
                y2="-56"
                stroke={biasStyles.color}
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <circle cx="0" cy="0" r="4.5" fill={biasStyles.color} />
            </g>
            <text x="10" y="102" fill="#848e9c" fontSize="9" className="font-mono-num">
              0
            </text>
            <text x="84" y="12" fill="#848e9c" fontSize="9" className="font-mono-num">
              50
            </text>
            <text x="155" y="102" fill="#848e9c" fontSize="9" className="font-mono-num">
              100
            </text>
          </svg>

          <div className="flex items-baseline gap-2 -mt-2">
            <span
              className="text-3xl font-bold font-mono-num leading-none"
              style={{ color: biasStyles.color }}
            >
              {score}
            </span>
            <span className="text-xs text-[#848e9c] font-mono-num">/ 100</span>
          </div>

          <div className="mt-2 flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${biasStyles.badgeBg}`}
            >
              {insight.bias === 'bullish' && <TrendingUp className="w-3.5 h-3.5" />}
              {insight.bias === 'bearish' && <TrendingDown className="w-3.5 h-3.5" />}
              {insight.bias === 'neutral' && <Minus className="w-3.5 h-3.5" />}
              {biasLabel}
            </span>
            {lastUpdatedAt && (
              <span className="text-[10px] font-mono-num text-[#848e9c]">
                {lastUpdatedAt}
              </span>
            )}
          </div>
        </div>
      </section>

      {/* Block A2: Real-Time BTC/ETH Spot Flow + BlackRock IBIT/ETHA ETF Flow */}
      <section className="rounded-lg bg-[#131722] border border-[#2a2e39] p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold text-[#d1d4dc]">
            現貨 ＋ 貝萊德 ETF 資金流
          </h2>
          <span className="text-[10px] font-mono-num text-[#848e9c]">
            {capitalFlow?.btc?.updatedAt ?? '同步中'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <CapitalFlowMiniCard flow={capitalFlow?.btc ?? null} />
          <CapitalFlowMiniCard flow={capitalFlow?.eth ?? null} />
        </div>

        <div className="pt-1 border-t border-[#2a2e39]/70 space-y-1.5">
          <div className="flex items-center justify-between text-[10px]">
            <span className="font-semibold text-[#d1d4dc]">BlackRock 貝萊德現貨 ETF</span>
            <span className="text-[#848e9c] font-mono-num">IBIT / ETHA</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <BlackRockEtfMiniCard etf={capitalFlow?.ibit ?? null} />
            <BlackRockEtfMiniCard etf={capitalFlow?.etha ?? null} />
          </div>
        </div>

        <p className="text-[10px] text-[#848e9c] leading-snug">
          <span className="text-[#d1d4dc]">來源與算法：</span>現貨取自 Binance K 線主動吃單淨額（Taker Buy − Sell），<strong className="text-[#d1d4dc]">15m* 含當前未收盤滾動 K 線故盤中跳動大，共振驗證採 4H</strong>；貝萊德 IBIT/ETHA 取自 Yahoo Finance 15m 量價定向估算（非官方 T+1 申贖）。若連線失敗直接顯示錯誤，不使用模擬假數據。
        </p>
      </section>

      {/* Block B: 9-Factor Resonance Scan Checklist */}
      <section className="rounded-lg bg-[#131722] border border-[#2a2e39] p-3">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-xs font-semibold text-[#d1d4dc]">九維共振掃描清單</h2>
          <span className="text-[10px] text-[#848e9c] font-mono-num">基準 50 分</span>
        </div>

        <ul className="space-y-1.5">
          {factors.map((factor) => {
            const deltaText =
              factor.scoreDelta > 0
                ? `+${factor.scoreDelta}`
                : factor.scoreDelta < 0
                  ? `${factor.scoreDelta}`
                  : '0'
            const deltaColor =
              factor.scoreDelta > 0
                ? 'text-[#26a69a]'
                : factor.scoreDelta < 0
                  ? 'text-[#ef5350]'
                  : 'text-[#848e9c]'

            return (
              <li
                key={factor.id}
                className="flex items-start gap-2 rounded bg-[#1e222d]/80 border border-[#2a2e39]/70 px-2 py-1.5"
              >
                <span className="text-xs leading-5 shrink-0" aria-hidden="true">
                  {factor.triggered ? '✅' : '❌'}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#d1d4dc] truncate">
                      {factor.name}
                    </span>
                    <span className={`text-xs font-bold font-mono-num shrink-0 ${deltaColor}`}>
                      {deltaText} 分
                    </span>
                  </div>
                  <p className="text-[11px] text-[#848e9c] leading-relaxed mt-0.5 break-words">
                    {factor.detail}
                  </p>
                </div>
              </li>
            )
          })}
        </ul>
      </section>

      {/* Block C: Foolproof Tactical Actionable Insight Card */}
      <section className="rounded-lg bg-[#131722] border border-[#2a2e39] p-3">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-xs font-semibold text-[#d1d4dc]">戰術操作建議卡片</h2>
          <span
            className={`text-[11px] font-mono-num font-semibold px-1.5 py-0.5 rounded ${
              insight.riskRewardRatio >= 2
                ? 'bg-[#26a69a]/20 text-[#26a69a]'
                : 'bg-[#f5c542]/15 text-[#f5c542]'
            }`}
          >
            R:R {insight.riskRewardRatio}:1
          </span>
        </div>

        <div className="rounded bg-[#1e222d] border border-[#2a2e39] px-2.5 py-2 mb-2.5">
          <div className="text-[10px] text-[#848e9c] mb-0.5">建議操作</div>
          <div
            className={`text-sm font-bold ${
              insight.bias === 'bullish'
                ? 'text-[#26a69a]'
                : insight.bias === 'bearish'
                  ? 'text-[#ef5350]'
                  : 'text-[#f5c542]'
            }`}
          >
            {insight.action}
          </div>
        </div>

        <div className="space-y-2 text-xs">
          <div className="flex items-start gap-2">
            <Crosshair className="w-3.5 h-3.5 text-[#38bdf8] mt-0.5 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="text-[10px] text-[#848e9c]">關注進場區間</div>
              <div className="font-mono-num text-[#d1d4dc] font-medium">
                {insight.entryZone}
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2">
            <ShieldAlert className="w-3.5 h-3.5 text-[#ef5350] mt-0.5 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="text-[10px] text-[#848e9c]">結構失效止損位</div>
              <div className="font-mono-num text-[#ef5350] font-semibold">
                {formatPrice(insight.invalidationPrice, currentPrice)}
              </div>
              <div className="text-[10px] text-[#848e9c]">{insight.invalidationReason}</div>
            </div>
          </div>

          <div className="flex items-start gap-2">
            <Target className="w-3.5 h-3.5 text-[#26a69a] mt-0.5 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="text-[10px] text-[#848e9c]">預期目標位</div>
              <div className="font-mono-num text-[#26a69a] font-semibold">
                {formatPrice(insight.targetPrice, currentPrice)}
              </div>
            </div>
          </div>
        </div>

        <p className="mt-2 pt-2 border-t border-[#2a2e39] text-[11px] text-[#848e9c] leading-relaxed">
          {insight.summary}
        </p>
      </section>

      {/* Block D: Dynamic / Configurable Key Levels & Python Monitor Bot Export */}
      <section className="rounded-lg bg-[#131722] border border-[#2a2e39] p-3">
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-xs font-semibold text-[#d1d4dc]">關鍵支撐 / 壓力點位</h2>
          <span className="text-[10px] font-mono-num text-[#38bdf8]">{symbol}</span>
        </div>
        <p className="text-[10px] text-[#848e9c] mb-2">
          未手動設定時自動由近期波段高低點動態計算（也可編輯 <code className="text-[#d1d4dc]">key-levels.json</code>）。
        </p>

        <form onSubmit={handleAddSubmit} className="flex gap-1.5 mb-2">
          <input
            type="number"
            step="any"
            value={newLevelInput}
            onChange={(e) => {
              setNewLevelInput(e.target.value)
              if (levelError) setLevelError(null)
            }}
            placeholder={`輸入 ${symbol} 價位`}
            aria-label={`新增 ${symbol} 關鍵價位`}
            className="flex-1 min-w-0 bg-[#1e222d] border border-[#2a2e39] focus:border-[#38bdf8] focus:outline-none rounded px-2 py-1.5 text-xs font-mono-num text-white placeholder:text-[#848e9c]"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#2962ff] hover:bg-[#3b72ff] text-white text-xs font-medium transition-colors cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            新增
          </button>
        </form>

        {levelError && <p className="text-[11px] text-[#ef5350] mb-2">{levelError}</p>}

        {keyLevels.length > 0 ? (
          <div className="flex flex-wrap gap-1.5 mb-3">
            {keyLevels.map((kl) => (
              <span
                key={kl.id}
                title={kl.label ?? '關鍵位'}
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded bg-[#1e222d] border text-xs font-mono-num text-[#d1d4dc] ${
                  kl.isAuto ? 'border-[#2a2e39]' : 'border-[#38bdf8]/40'
                }`}
              >
                {kl.isAuto && (
                  <span className="text-[9px] px-1 rounded bg-[#2a2e39] text-[#848e9c]">自動</span>
                )}
                {formatPrice(kl.price, currentPrice)}
                {!kl.isAuto && (
                  <button
                    type="button"
                    onClick={() => onDeleteKeyLevel(kl.id)}
                    aria-label={`刪除關鍵位 ${kl.price}`}
                    className="text-[#848e9c] hover:text-[#ef5350] transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </span>
            ))}
          </div>
        ) : (
          <p className="text-[11px] text-[#848e9c] mb-3">
            等待真實 K 線載入以自動計算近期波段支撐／壓力，或於上方手動新增。
          </p>
        )}

        <button
          type="button"
          onClick={handleExportBot}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded bg-[#1e222d] hover:bg-[#2a2e39] border border-[#2a2e39] text-xs font-medium text-[#d1d4dc] transition-colors cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-[#26a69a]" />
          匯出自動盯盤腳本 (monitor_bot.py)
        </button>
      </section>
    </div>
  )
}
