import { useMemo, useRef, useState, type ChangeEvent } from 'react'
import {
  Bot,
  Brain,
  Download,
  RotateCcw,
  TrendingDown,
  TrendingUp,
  Upload,
  Zap,
} from 'lucide-react'
import type {
  PaperAccountState,
  PaperConfig,
  PaperSide,
  PeriodPerformanceBucket,
} from '../types'
import { formatPrice } from '../utils/indicators'
import {
  buildPaperReviewPrompt,
  calcUnrealizedPnl,
  computePerformanceStats,
} from '../utils/paperTrading'

interface PaperTradingPanelProps {
  currentSymbol: string
  account: PaperAccountState
  feedbackMessage: string | null
  onUpdateConfig: (patch: Partial<PaperConfig>) => void
  onManualOrder: (side: PaperSide) => void
  onManualClose: (symbol: string) => void
  onResetAccount: () => void
  onSwitchSymbol: (symbol: string) => void
  onRequestAiReview: (promptText: string) => void
  onImportAccount?: (next: PaperAccountState) => void
}

type HistoryGroupTab = 'day' | 'week' | 'month'

function formatSignedUsdt(val: number): string {
  const sign = val > 0 ? '+' : val < 0 ? '-' : ''
  return `${sign}${Math.abs(val).toFixed(2)} U`
}

function formatSignedPct(val: number): string {
  return `${val > 0 ? '+' : ''}${val.toFixed(2)}%`
}

function WinRateSummaryCard({
  title,
  bucket,
}: {
  title: string
  bucket: PeriodPerformanceBucket
}) {
  const wrColor =
    bucket.winRate === null
      ? 'text-[#848e9c]'
      : bucket.winRate >= 50
        ? 'text-[#26a69a]'
        : 'text-[#ef5350]'
  const pnlColor =
    bucket.netPnl > 0
      ? 'text-[#26a69a]'
      : bucket.netPnl < 0
        ? 'text-[#ef5350]'
        : 'text-[#848e9c]'

  return (
    <div className="rounded bg-[#1e222d] border border-[#2a2e39] p-2 text-center">
      <div className="text-[10px] text-[#848e9c] mb-0.5">{title}</div>
      <div className={`text-sm font-bold font-mono-num ${wrColor}`}>
        {bucket.winRate === null ? '--' : `${bucket.winRate.toFixed(0)}%`}
      </div>
      <div className="text-[10px] font-mono-num text-[#848e9c] mt-0.5">
        {bucket.wins}勝 {bucket.losses}負
      </div>
      <div className={`text-[10px] font-mono-num font-medium mt-0.5 ${pnlColor}`}>
        {formatSignedUsdt(bucket.netPnl)}
      </div>
    </div>
  )
}

export function PaperTradingPanel({
  currentSymbol,
  account,
  feedbackMessage,
  onUpdateConfig,
  onManualOrder,
  onManualClose,
  onResetAccount,
  onSwitchSymbol,
  onRequestAiReview,
  onImportAccount,
}: PaperTradingPanelProps) {
  const [groupTab, setGroupTab] = useState<HistoryGroupTab>('day')
  const [confirmReset, setConfirmReset] = useState(false)
  const [importNotice, setImportNotice] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const stats = useMemo(() => computePerformanceStats(account), [account])
  const openPositions = Object.values(account.positions)

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      stats,
      account,
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `paper_trading_backup_${new Date().toISOString().slice(0, 10)}.json`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  const handleExportCsv = () => {
    const headers = [
      'ID',
      '幣種',
      '週期',
      '方向',
      '進場價',
      '出場價',
      '保證金(USDT)',
      '槓桿',
      '開倉共振分',
      '平倉原因',
      '淨損益(USDT)',
      '單筆ROI(%)',
      '累計總報酬(%)',
      '開倉時間(UTC+8)',
      '平倉時間(UTC+8)',
    ]
    const fmtTime = (ms: number) =>
      new Date(ms + 8 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19)
    const rows = account.history.map((tr) => [
      tr.id,
      tr.symbol,
      tr.timeframe,
      tr.side === 'long' ? '多' : '空',
      tr.entryPrice,
      tr.exitPrice,
      tr.margin.toFixed(2),
      `${tr.leverage}x`,
      tr.entryScore,
      tr.closeReason,
      tr.netPnl.toFixed(2),
      tr.roiPct.toFixed(2),
      tr.cumulativeReturnPct.toFixed(2),
      fmtTime(tr.openedAt),
      fmtTime(tr.closedAt),
    ])
    const csv = '\uFEFF' + [headers, ...rows].map((r) => r.join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `paper_trades_${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  const handleImportFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !onImportAccount) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as { account?: PaperAccountState } & Partial<PaperAccountState>
        const candidate = parsed.account ?? parsed
        if (
          typeof candidate.initialBalance !== 'number' ||
          typeof candidate.availableBalance !== 'number' ||
          !Array.isArray(candidate.history) ||
          !candidate.config
        ) {
          setImportNotice('檔案格式不正確，請選擇本系統匯出的 JSON 備份。')
          return
        }
        onImportAccount(candidate as PaperAccountState)
        setImportNotice(`已成功還原模擬盤帳本（共 ${candidate.history.length} 筆紀錄）。`)
        window.setTimeout(() => setImportNotice(null), 3500)
      } catch {
        setImportNotice('JSON 解析失敗，請確認檔案未損毀。')
      }
    }
    reader.readAsText(file)
  }

  // Build cumulative return curve points (chronological oldest -> newest + current live total return)
  const curvePoints = useMemo(() => {
    const chronological = [...account.history].reverse()
    if (chronological.length === 0 && openPositions.length === 0) return []
    const pts = [0, ...chronological.map((t) => t.cumulativeReturnPct), stats.totalReturnPct]
    return pts
  }, [account.history, openPositions.length, stats.totalReturnPct])

  // Inline SVG geometry (zero-division guarded)
  const svgW = 300
  const svgH = 105
  const padX = 8
  const padY = 14
  const plotW = svgW - padX * 2
  const plotH = svgH - padY * 2

  const minVal = curvePoints.length > 0 ? Math.min(0, ...curvePoints) : -1
  const maxVal = curvePoints.length > 0 ? Math.max(0, ...curvePoints) : 1
  const span = Math.max(maxVal - minVal, 1)

  const valToY = (v: number) => padY + ((maxVal - v) / span) * plotH
  const zeroY = valToY(0)

  const polylineCoords = curvePoints.map((v, i) => {
    const x =
      curvePoints.length > 1
        ? padX + (i / (curvePoints.length - 1)) * plotW
        : padX + plotW
    return { x, y: valToY(v), v }
  })

  const linePath =
    polylineCoords.length >= 2
      ? polylineCoords.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
      : ''

  const areaPath =
    polylineCoords.length >= 2
      ? `${linePath} L ${polylineCoords[polylineCoords.length - 1].x.toFixed(1)} ${zeroY.toFixed(1)} L ${polylineCoords[0].x.toFixed(1)} ${zeroY.toFixed(1)} Z`
      : ''

  const isCurvePos = stats.totalReturnPct >= 0
  const curveStroke = isCurvePos ? '#26a69a' : '#ef5350'
  const curveFill = isCurvePos ? 'rgba(38, 166, 154, 0.16)' : 'rgba(239, 83, 80, 0.16)'
  const peakPoint =
    polylineCoords.length > 0
      ? polylineCoords.reduce((best, p) => (p.v > best.v ? p : best), polylineCoords[0])
      : null

  const activeBuckets =
    groupTab === 'day' ? stats.byDay : groupTab === 'week' ? stats.byWeek : stats.byMonth

  return (
    <div className="warroom-scroll flex flex-col gap-3 p-3 overflow-y-auto h-full">
      {/* Area 1: Performance Summary (4 Metric Cards) */}
      <section className="grid grid-cols-2 gap-2">
        <div className="rounded-lg bg-[#131722] border border-[#2a2e39] p-2.5">
          <div className="text-[10px] text-[#848e9c]">總淨值 (USDT)</div>
          <div className="text-sm font-bold font-mono-num text-white mt-0.5">
            {stats.totalEquity.toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </div>
          <div className="text-[10px] font-mono-num text-[#848e9c] mt-0.5">
            可用 {account.availableBalance.toFixed(0)} U
          </div>
        </div>

        <div className="rounded-lg bg-[#131722] border border-[#2a2e39] p-2.5">
          <div className="text-[10px] text-[#848e9c]">累計總報酬</div>
          <div
            className={`text-sm font-bold font-mono-num mt-0.5 ${
              stats.totalReturnPct >= 0 ? 'text-[#26a69a]' : 'text-[#ef5350]'
            }`}
          >
            {formatSignedPct(stats.totalReturnPct)}
          </div>
          <div className="text-[10px] font-mono-num text-[#848e9c] mt-0.5 truncate">
            {formatSignedUsdt(stats.totalReturnPnl)} · 已實現 {formatSignedPct(stats.realizedRoiPct)} · PF {stats.profitFactorLabel}
          </div>
        </div>

        <div className="rounded-lg bg-[#131722] border border-[#2a2e39] p-2.5">
          <div className="text-[10px] text-[#848e9c]">總勝率 / 已平倉</div>
          <div
            className={`text-sm font-bold font-mono-num mt-0.5 ${
              stats.overallWinRate === null
                ? 'text-[#848e9c]'
                : stats.overallWinRate >= 50
                  ? 'text-[#26a69a]'
                  : 'text-[#ef5350]'
            }`}
          >
            {stats.overallWinRate === null ? '--' : `${stats.overallWinRate.toFixed(1)}%`}
          </div>
          <div className="text-[10px] font-mono-num text-[#848e9c] mt-0.5">
            共 {stats.totalTrades} 筆 ({stats.totalWins}勝 {stats.totalLosses}負)
          </div>
        </div>

        <div className="rounded-lg bg-[#131722] border border-[#2a2e39] p-2.5">
          <div className="text-[10px] text-[#848e9c]">最大回撤 (MDD)</div>
          <div
            className={`text-sm font-bold font-mono-num mt-0.5 ${
              stats.maxDrawdownPct > 0 ? 'text-[#ef5350]' : 'text-[#848e9c]'
            }`}
          >
            {stats.maxDrawdownPct > 0 ? `-${stats.maxDrawdownPct.toFixed(2)}%` : '0.00%'}
          </div>
          <div className="text-[10px] font-mono-num text-[#848e9c] mt-0.5">
            峰值 {account.peakEquity.toFixed(0)} U
          </div>
        </div>
      </section>

      {/* Area 2: Inline SVG Cumulative Return Curve (105px) */}
      <section className="rounded-lg bg-[#131722] border border-[#2a2e39] p-2.5">
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-xs font-semibold text-[#d1d4dc]">累計報酬率走勢</h2>
          <span
            className={`text-[11px] font-mono-num font-semibold ${
              isCurvePos ? 'text-[#26a69a]' : 'text-[#ef5350]'
            }`}
          >
            {formatSignedPct(stats.totalReturnPct)}
          </span>
        </div>

        <div className="relative w-full h-[105px]">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="w-full h-full overflow-visible"
            role="img"
            aria-label="累計報酬率走勢圖"
          >
            {/* 0% dashed baseline */}
            <line
              x1={padX}
              y1={zeroY}
              x2={svgW - padX}
              y2={zeroY}
              stroke="#475569"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
            <text x={padX} y={zeroY - 3} fill="#848e9c" fontSize="9" className="font-mono-num">
              0.00%
            </text>

            {curvePoints.length >= 2 ? (
              <>
                <path d={areaPath} fill={curveFill} />
                <path d={linePath} fill="none" stroke={curveStroke} strokeWidth="2" />
                {peakPoint && peakPoint.v > 0 && (
                  <>
                    <circle cx={peakPoint.x} cy={peakPoint.y} r="2.8" fill="#f5c542" />
                    <text
                      x={Math.min(Math.max(peakPoint.x, 34), svgW - 34)}
                      y={Math.max(10, peakPoint.y - 5)}
                      fill="#f5c542"
                      fontSize="9"
                      textAnchor="middle"
                      className="font-mono-num"
                    >
                      高點 {formatSignedPct(peakPoint.v)}
                    </text>
                  </>
                )}
                <circle
                  cx={polylineCoords[polylineCoords.length - 1].x}
                  cy={polylineCoords[polylineCoords.length - 1].y}
                  r="3.2"
                  fill={curveStroke}
                  stroke="#ffffff"
                  strokeWidth="1"
                />
              </>
            ) : (
              <text
                x={svgW / 2}
                y={svgH / 2 + 14}
                fill="#848e9c"
                fontSize="11"
                textAnchor="middle"
              >
                等待首筆交易結算...
              </text>
            )}
          </svg>
        </div>
      </section>

      {/* Area 3: UTC+8 Day / Week / Month Win Rate Board */}
      <section className="rounded-lg bg-[#131722] border border-[#2a2e39] p-2.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold text-[#d1d4dc]">日 / 週 / 月勝率看板</h2>
          <span className="text-[10px] font-mono-num text-[#848e9c]">UTC+8</span>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <WinRateSummaryCard title="今日" bucket={stats.today} />
          <WinRateSummaryCard title="本週" bucket={stats.thisWeek} />
          <WinRateSummaryCard title="本月" bucket={stats.thisMonth} />
        </div>

        {/* Segmented History Switcher */}
        <div className="flex items-center justify-between bg-[#1e222d] p-0.5 rounded border border-[#2a2e39]">
          {(
            [
              { id: 'day', label: '按日' },
              { id: 'week', label: '按週' },
              { id: 'month', label: '按月' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setGroupTab(t.id)}
              className={`flex-1 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                groupTab === t.id
                  ? 'bg-[#2962ff] text-white'
                  : 'text-[#848e9c] hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {activeBuckets.length > 0 ? (
          <div className="space-y-1.5 max-h-36 overflow-y-auto warroom-scroll pr-0.5">
            {activeBuckets.map((b) => {
              const wr = b.winRate ?? 0
              const wrGood = wr >= 50
              return (
                <div
                  key={b.key}
                  className="rounded bg-[#1e222d]/80 border border-[#2a2e39]/70 px-2 py-1.5 text-[11px]"
                >
                  <div className="flex items-center justify-between gap-2 font-mono-num">
                    <span className="text-[#d1d4dc] font-medium">{b.label}</span>
                    <span className="text-[#848e9c]">{b.trades} 筆</span>
                    <span className={wrGood ? 'text-[#26a69a] font-semibold' : 'text-[#ef5350] font-semibold'}>
                      {b.winRate === null ? '--' : `${wr.toFixed(0)}%`}
                    </span>
                    <span className={b.netPnl >= 0 ? 'text-[#26a69a]' : 'text-[#ef5350]'}>
                      {formatSignedUsdt(b.netPnl)}
                    </span>
                  </div>
                  <div className="w-full h-1 bg-[#2a2e39] rounded-full overflow-hidden mt-1">
                    <div
                      className={`h-full ${wrGood ? 'bg-[#26a69a]' : 'bg-[#ef5350]'}`}
                      style={{ width: `${Math.min(100, Math.max(0, wr))}%` }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <p className="text-[11px] text-[#848e9c] text-center py-2">
            尚無歷史結算週期紀錄
          </p>
        )}
      </section>

      {/* Area 4: Auto-Trader Control Console & Quick Test Orders */}
      <section className="rounded-lg bg-[#131722] border border-[#2a2e39] p-2.5 space-y-2.5">
        <button
          type="button"
          onClick={() => onUpdateConfig({ enabled: !account.config.enabled })}
          aria-pressed={account.config.enabled}
          className={`w-full flex items-center justify-between px-3 py-2 rounded-md border text-xs font-semibold transition-colors cursor-pointer ${
            account.config.enabled
              ? 'bg-[#26a69a]/20 border-[#26a69a]/50 text-[#26a69a]'
              : 'bg-[#1e222d] border-[#2a2e39] text-[#d1d4dc] hover:bg-[#2a2e39]'
          }`}
        >
          <span className="inline-flex items-center gap-1.5">
            <Bot className="w-4 h-4" />
            🤖 自動模擬操盤：{account.config.enabled ? '運作中' : '已暫停'}
          </span>
          <span
            className={`w-2.5 h-2.5 rounded-full ${
              account.config.enabled ? 'bg-[#26a69a] live-dot' : 'bg-[#64748b]'
            }`}
          />
        </button>

        {/* Compact Parameters */}
        <div className="grid grid-cols-2 gap-2 text-[11px]">
          <div>
            <div className="text-[10px] text-[#848e9c] mb-1">單筆倉位比例</div>
            <div className="grid grid-cols-3 gap-1">
              {([10, 25, 50] as const).map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => onUpdateConfig({ marginPercent: pct })}
                  className={`py-1 rounded font-mono-num cursor-pointer ${
                    account.config.marginPercent === pct
                      ? 'bg-[#2962ff] text-white font-semibold'
                      : 'bg-[#1e222d] text-[#848e9c] hover:text-white'
                  }`}
                >
                  {pct}%
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="text-[10px] text-[#848e9c] mb-1">槓桿倍數</div>
            <div className="grid grid-cols-3 gap-1">
              {([1, 3, 5] as const).map((lev) => (
                <button
                  key={lev}
                  type="button"
                  onClick={() => onUpdateConfig({ leverage: lev })}
                  className={`py-1 rounded font-mono-num cursor-pointer ${
                    account.config.leverage === lev
                      ? 'bg-[#2962ff] text-white font-semibold'
                      : 'bg-[#1e222d] text-[#848e9c] hover:text-white'
                  }`}
                >
                  {lev}x
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 text-[11px]">
          <label className="flex items-center justify-between bg-[#1e222d] border border-[#2a2e39] rounded px-2 py-1">
            <span className="text-[10px] text-[#26a69a]">多單門檻 ≥</span>
            <input
              type="number"
              min={55}
              max={95}
              value={account.config.longThreshold}
              onChange={(e) => {
                const v = Number.parseInt(e.target.value, 10)
                if (Number.isFinite(v)) onUpdateConfig({ longThreshold: Math.max(55, Math.min(95, v)) })
              }}
              className="w-11 bg-transparent text-right font-mono-num text-white focus:outline-none"
            />
          </label>
          <label className="flex items-center justify-between bg-[#1e222d] border border-[#2a2e39] rounded px-2 py-1">
            <span className="text-[10px] text-[#ef5350]">空單門檻 ≤</span>
            <input
              type="number"
              min={5}
              max={45}
              value={account.config.shortThreshold}
              onChange={(e) => {
                const v = Number.parseInt(e.target.value, 10)
                if (Number.isFinite(v)) onUpdateConfig({ shortThreshold: Math.max(5, Math.min(45, v)) })
              }}
              className="w-11 bg-transparent text-right font-mono-num text-white focus:outline-none"
            />
          </label>
        </div>

        {/* Quick Test Order Buttons */}
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => onManualOrder('long')}
            className="inline-flex items-center justify-center gap-1 py-1.5 rounded bg-[#26a69a]/20 hover:bg-[#26a69a]/30 border border-[#26a69a]/40 text-[#26a69a] text-xs font-semibold transition-colors cursor-pointer"
          >
            <TrendingUp className="w-3.5 h-3.5" />
            模擬市價做多
          </button>
          <button
            type="button"
            onClick={() => onManualOrder('short')}
            className="inline-flex items-center justify-center gap-1 py-1.5 rounded bg-[#ef5350]/20 hover:bg-[#ef5350]/30 border border-[#ef5350]/40 text-[#ef5350] text-xs font-semibold transition-colors cursor-pointer"
          >
            <TrendingDown className="w-3.5 h-3.5" />
            模擬市價做空
          </button>
        </div>

        {feedbackMessage && (
          <div className="rounded bg-[#f5c542]/12 border border-[#f5c542]/35 px-2.5 py-1.5 text-[11px] text-[#f5c542]">
            {feedbackMessage}
          </div>
        )}

        {/* Reset Account with 2-step Confirmation */}
        {!confirmReset ? (
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded bg-[#1e222d] hover:bg-[#2a2e39] border border-[#2a2e39] text-[11px] text-[#848e9c] hover:text-white transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            重置帳戶 (10,000 USDT)
          </button>
        ) : (
          <div className="flex items-center justify-between gap-2 rounded bg-[#ef5350]/10 border border-[#ef5350]/40 px-2.5 py-1.5 text-[11px]">
            <span className="text-[#fca5a5]">確認清空持倉與紀錄？</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-2 py-0.5 rounded bg-[#2a2e39] text-[#d1d4dc] cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  onResetAccount()
                  setConfirmReset(false)
                }}
                className="px-2 py-0.5 rounded bg-[#ef5350] text-white font-semibold cursor-pointer"
              >
                確認重置
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Area 5: Open Positions, History & One-Click AI Review */}
      <section className="rounded-lg bg-[#131722] border border-[#2a2e39] p-2.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold text-[#d1d4dc]">
            當前持倉監控 ({openPositions.length})
          </h2>
        </div>

        {openPositions.length > 0 ? (
          <div className="space-y-2">
            {openPositions.map((pos) => {
              const mark = account.markPrices[pos.symbol] ?? pos.entryPrice
              const upnl = calcUnrealizedPnl(pos, mark)
              const upnlPct = pos.margin > 0 ? (upnl / pos.margin) * 100 : 0
              const distTpPct =
                mark > 0 ? (Math.abs(pos.takeProfit - mark) / mark) * 100 : 0
              const distSlPct =
                mark > 0 ? (Math.abs(mark - pos.stopLoss) / mark) * 100 : 0
              const isOtherSymbol = pos.symbol !== currentSymbol

              return (
                <div
                  key={pos.id}
                  className="rounded bg-[#1e222d] border border-[#2a2e39] p-2 text-[11px] space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          pos.side === 'long'
                            ? 'bg-[#26a69a]/20 text-[#26a69a]'
                            : 'bg-[#ef5350]/20 text-[#ef5350]'
                        }`}
                      >
                        {pos.side === 'long' ? 'LONG' : 'SHORT'} {pos.leverage}x
                      </span>
                      <span className="font-semibold text-white font-mono-num">
                        {pos.symbol}
                      </span>
                    </div>
                    <span
                      className={`font-mono-num font-bold ${
                        upnl >= 0 ? 'text-[#26a69a]' : 'text-[#ef5350]'
                      }`}
                    >
                      {formatSignedUsdt(upnl)} ({formatSignedPct(upnlPct)})
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-1 text-[10px] font-mono-num text-[#848e9c]">
                    <span>入場 {formatPrice(pos.entryPrice, pos.entryPrice)}</span>
                    <span>標記 {formatPrice(mark, pos.entryPrice)}</span>
                    <span className="text-[#26a69a]">
                      TP {formatPrice(pos.takeProfit, pos.entryPrice)} ({distTpPct.toFixed(1)}%)
                    </span>
                    <span className="text-[#ef5350]">
                      SL {formatPrice(pos.stopLoss, pos.entryPrice)} ({distSlPct.toFixed(1)}%)
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-[#2a2e39]/80">
                    {isOtherSymbol ? (
                      <button
                        type="button"
                        onClick={() => onSwitchSymbol(pos.symbol)}
                        className="text-[10px] text-[#38bdf8] hover:underline cursor-pointer"
                      >
                        切換至此幣種即時盯盤
                      </button>
                    ) : (
                      <span className="text-[10px] text-[#848e9c]">
                        保證金 {pos.margin.toFixed(0)} U
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => onManualClose(pos.symbol)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#ef5350]/20 hover:bg-[#ef5350]/30 text-[#ef5350] text-[10px] font-semibold cursor-pointer"
                    >
                      <Zap className="w-3 h-3" />
                      市價平倉
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <p className="text-[11px] text-[#848e9c] text-center py-1.5">
            目前無未平倉部位
          </p>
        )}

        {/* Closed Trade History */}
        <div className="pt-2 border-t border-[#2a2e39]">
          <div className="text-xs font-semibold text-[#d1d4dc] mb-1.5">
            歷史成交明細 ({account.history.length})
          </div>
          {account.history.length > 0 ? (
            <div className="space-y-1.5 max-h-40 overflow-y-auto warroom-scroll pr-0.5">
              {account.history.slice(0, 20).map((tr) => (
                <div
                  key={tr.id}
                  className="rounded bg-[#1e222d]/80 border border-[#2a2e39]/70 px-2 py-1.5 text-[10px] font-mono-num"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[#d1d4dc] font-semibold">
                      {tr.symbol} · {tr.side === 'long' ? '多' : '空'} ({tr.closeReason})
                    </span>
                    <span
                      className={`font-bold ${
                        tr.netPnl >= 0 ? 'text-[#26a69a]' : 'text-[#ef5350]'
                      }`}
                    >
                      {formatSignedUsdt(tr.netPnl)} ({formatSignedPct(tr.roiPct)})
                    </span>
                  </div>
                  <div className="text-[#848e9c] mt-0.5">
                    {formatPrice(tr.entryPrice, tr.entryPrice)} → {formatPrice(tr.exitPrice, tr.entryPrice)} · 共振 {tr.entryScore}分
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-[#848e9c] text-center py-1.5">
              尚無已平倉交易紀錄
            </p>
          )}
        </div>

        {/* Backup / Export JSON & CSV (cross-device portability) */}
        <div className="pt-2 border-t border-[#2a2e39] space-y-1.5">
          <div className="text-[10px] text-[#848e9c]">
            帳本備份與跨裝置移轉（防換電腦資料遺失）
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded bg-[#1e222d] hover:bg-[#2a2e39] border border-[#2a2e39] text-[10px] font-medium text-[#d1d4dc] transition-colors cursor-pointer"
            >
              <Download className="w-3 h-3 text-[#38bdf8]" />
              匯出 JSON
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded bg-[#1e222d] hover:bg-[#2a2e39] border border-[#2a2e39] text-[10px] font-medium text-[#d1d4dc] transition-colors cursor-pointer"
            >
              <Download className="w-3 h-3 text-[#26a69a]" />
              匯出 CSV
            </button>
            {onImportAccount && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded bg-[#1e222d] hover:bg-[#2a2e39] border border-[#2a2e39] text-[10px] font-medium text-[#d1d4dc] transition-colors cursor-pointer"
              >
                <Upload className="w-3 h-3 text-[#f5c542]" />
                匯入還原
              </button>
            )}
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportFile}
            className="hidden"
          />
          {importNotice && (
            <p className="text-[10px] text-[#38bdf8] leading-snug">{importNotice}</p>
          )}
        </div>

        {/* One-Click AI Performance Review */}
        <button
          type="button"
          onClick={() => onRequestAiReview(buildPaperReviewPrompt(account, stats))}
          className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded bg-[#2962ff] hover:bg-[#3b72ff] text-white text-xs font-semibold transition-colors cursor-pointer"
        >
          <Brain className="w-3.5 h-3.5" />
          🧠 請 AI 操盤員檢討目前成績
        </button>
      </section>
    </div>
  )
}
