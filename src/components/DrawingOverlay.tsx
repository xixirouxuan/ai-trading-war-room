import { useCallback, useEffect, useRef, useState } from 'react'
import type { IChartApi, ISeriesApi, Logical, Time } from 'lightweight-charts'
import {
  ArrowUpRight,
  ChevronRight,
  Eye,
  EyeOff,
  GitCommitHorizontal,
  Lock,
  LockOpen,
  Magnet,
  Minus,
  MousePointer2,
  Pencil,
  Ruler,
  Square,
  Trash2,
  TrendingDown,
  TrendingUp,
  Type,
  Undo2,
  Unlock,
} from 'lucide-react'
import type {
  Candle,
  DrawableType,
  DrawingAnchor,
  DrawingItem,
  DrawingLineStyle,
  DrawingTool,
  ResonanceResult,
  Timeframe,
} from '../types'
import { formatPrice, TIMEFRAME_SECONDS } from '../utils/indicators'

const FIB_RETRACE_RATIOS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 0.886, 1.0]
const FIB_EXT_RATIOS = [0.618, 1.0, 1.618, 2.618]

const PALETTE_COLORS = [
  { hex: '#3b82f6', name: '藍' },
  { hex: '#ef5350', name: '紅' },
  { hex: '#26a69a', name: '綠' },
  { hex: '#f59e0b', name: '黃' },
  { hex: '#a855f7', name: '紫' },
  { hex: '#e2e8f0', name: '白' },
]

interface ToolOption {
  id: DrawableType
  label: string
  shortHint: string
}

interface ToolGroup {
  id: string
  label: string
  icon: typeof TrendingUp
  items: ToolOption[]
}

const TOOL_GROUPS: ToolGroup[] = [
  {
    id: 'lines',
    label: '線條與通道',
    icon: TrendingUp,
    items: [
      { id: 'trendline', label: '趨勢線 (Trendline)', shortHint: '2點' },
      { id: 'ray', label: '射線 (Ray)', shortHint: '2點' },
      { id: 'extended', label: '延伸線 (Extended)', shortHint: '2點' },
      { id: 'hline', label: '水平線 (同步關鍵位)', shortHint: '1點' },
      { id: 'hray', label: '水平射線 (Horz Ray)', shortHint: '1點' },
      { id: 'vline', label: '垂直線 (變盤時間)', shortHint: '1點' },
      { id: 'channel', label: '平行通道 (Channel)', shortHint: '3點' },
    ],
  },
  {
    id: 'fib',
    label: '費波那契',
    icon: GitCommitHorizontal,
    items: [
      { id: 'fib', label: '費波那契回撤 (0~1.0)', shortHint: '2點' },
      { id: 'fib_ext', label: '趨勢費波那契擴展 (A-B-C)', shortHint: '3點' },
    ],
  },
  {
    id: 'shapes',
    label: '區域與型態',
    icon: Square,
    items: [
      { id: 'rect', label: '矩形 / 供需 FVG 框', shortHint: '2點' },
      { id: 'arrow', label: '箭頭標記 (Arrow)', shortHint: '2點' },
      { id: 'path', label: '手動折線 / 波浪路徑', shortHint: '多點' },
    ],
  },
  {
    id: 'positions',
    label: '部位與測距',
    icon: Ruler,
    items: [
      { id: 'long_pos', label: '多頭部位工具 (Long)', shortHint: '1點' },
      { id: 'short_pos', label: '空頭部位工具 (Short)', shortHint: '1點' },
      { id: 'measure', label: '漲跌幅測距尺', shortHint: '2點' },
    ],
  },
  {
    id: 'text',
    label: '文字標註',
    icon: Type,
    items: [{ id: 'text', label: '文字備註 (Text Note)', shortHint: '1點' }],
  },
]

function getDefaultStyleForTool(tool: DrawableType): {
  color: string
  lineWidth: 1 | 2 | 3
  lineStyle: DrawingLineStyle
} {
  switch (tool) {
    case 'hline':
    case 'hray':
      return { color: '#3b82f6', lineWidth: 1, lineStyle: 'dashed' }
    case 'vline':
      return { color: '#a855f7', lineWidth: 1, lineStyle: 'dashed' }
    case 'fib':
    case 'fib_ext':
      return { color: '#f59e0b', lineWidth: 1, lineStyle: 'solid' }
    case 'rect':
      return { color: '#3b82f6', lineWidth: 1, lineStyle: 'solid' }
    case 'long_pos':
      return { color: '#26a69a', lineWidth: 1, lineStyle: 'solid' }
    case 'short_pos':
      return { color: '#ef5350', lineWidth: 1, lineStyle: 'solid' }
    case 'text':
      return { color: '#e2e8f0', lineWidth: 1, lineStyle: 'solid' }
    default:
      return { color: '#f59e0b', lineWidth: 2, lineStyle: 'solid' }
  }
}

/* ===========================
   1. LEFT 44px GROUPED TOOLBAR
   =========================== */

interface DrawingToolbarProps {
  activeTool: DrawingTool
  onSelectTool: (tool: DrawingTool) => void
  magnetEnabled: boolean
  onToggleMagnet: () => void
  stayInDrawingMode: boolean
  onToggleStayInDrawing: () => void
  hideDrawings: boolean
  onToggleHideDrawings: () => void
  canUndo: boolean
  onUndo: () => void
  drawingsCount: number
  onClearAllDrawings: () => void
}

export function DrawingToolbar({
  activeTool,
  onSelectTool,
  magnetEnabled,
  onToggleMagnet,
  stayInDrawingMode,
  onToggleStayInDrawing,
  hideDrawings,
  onToggleHideDrawings,
  canUndo,
  onUndo,
  drawingsCount,
  onClearAllDrawings,
}: DrawingToolbarProps) {
  const [openGroupId, setOpenGroupId] = useState<string | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)
  const [lastPickedByGroup, setLastPickedByGroup] = useState<Record<string, DrawableType>>({
    lines: 'trendline',
    fib: 'fib',
    shapes: 'rect',
    positions: 'long_pos',
    text: 'text',
  })

  const toolbarRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const onDocDown = (e: MouseEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setOpenGroupId(null)
        setConfirmClear(false)
      }
    }
    window.addEventListener('mousedown', onDocDown)
    return () => window.removeEventListener('mousedown', onDocDown)
  }, [])

  const pickTool = (groupId: string, tool: DrawableType) => {
    setLastPickedByGroup((prev) => ({ ...prev, [groupId]: tool }))
    onSelectTool(tool)
    setOpenGroupId(null)
  }

  return (
    <div
      ref={toolbarRef}
      className="relative z-30 overflow-visible shrink-0 w-[44px] h-full bg-[#1e222d] border-r border-[#2a2e39] flex flex-col items-center py-2 justify-between select-none"
    >
      {/* Top: Cursor + 5 Grouped Tool Categories */}
      <div className="flex flex-col items-center gap-1.5">
        <button
          type="button"
          title="十字游標 — 瀏覽、點選與拖曳編輯 (ESC)"
          aria-label="十字游標"
          onClick={() => {
            onSelectTool('cursor')
            setOpenGroupId(null)
          }}
          className={`w-8 h-8 rounded flex items-center justify-center transition-colors cursor-pointer ${
            activeTool === 'cursor'
              ? 'bg-[#2962ff] text-white'
              : 'text-[#848e9c] hover:text-white hover:bg-[#2a2e39]'
          }`}
        >
          <MousePointer2 className="w-4 h-4" />
        </button>

        <div className="w-6 h-px bg-[#2a2e39] my-0.5" />

        {TOOL_GROUPS.map((group) => {
          const isGroupActive = group.items.some((item) => item.id === activeTool)
          const isSingle = group.items.length === 1
          const currentGroupTool = lastPickedByGroup[group.id] ?? group.items[0].id
          const GroupIcon =
            currentGroupTool === 'hline' || currentGroupTool === 'hray'
              ? Minus
              : currentGroupTool === 'arrow'
                ? ArrowUpRight
                : currentGroupTool === 'short_pos'
                  ? TrendingDown
                  : group.icon

          return (
            <div key={group.id} className="relative">
              <button
                type="button"
                title={
                  isSingle
                    ? group.items[0].label
                    : `${group.label}（點擊展開 ${group.items.length} 種工具）`
                }
                aria-label={group.label}
                aria-expanded={!isSingle && openGroupId === group.id}
                onClick={() => {
                  if (isSingle) {
                    pickTool(group.id, group.items[0].id)
                  } else {
                    setOpenGroupId((prev) => (prev === group.id ? null : group.id))
                  }
                }}
                className={`relative w-8 h-8 rounded flex items-center justify-center transition-colors cursor-pointer ${
                  isGroupActive
                    ? 'bg-[#2962ff] text-white'
                    : openGroupId === group.id
                      ? 'bg-[#2a2e39] text-white'
                      : 'text-[#848e9c] hover:text-white hover:bg-[#2a2e39]'
                }`}
              >
                <GroupIcon className="w-4 h-4" />
                {!isSingle && (
                  <ChevronRight className="w-2.5 h-2.5 absolute right-0.5 bottom-0.5 opacity-75" />
                )}
              </button>

              {!isSingle && openGroupId === group.id && (
                <div className="absolute left-[42px] top-0 z-50 w-56 rounded-lg bg-[#1e222d] border border-[#2a2e39] shadow-2xl py-1.5 px-1">
                  <div className="px-2.5 py-1 text-[10px] font-semibold text-[#848e9c] uppercase tracking-wider border-b border-[#2a2e39]/70 mb-1">
                    {group.label}
                  </div>
                  {group.items.map((item) => {
                    const selected = activeTool === item.id
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => pickTool(group.id, item.id)}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded text-xs transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[#2962ff]/25 text-white font-medium'
                            : 'text-[#d1d4dc] hover:bg-[#2a2e39]'
                        }`}
                      >
                        <span className="truncate">{item.label}</span>
                        <span className="text-[10px] font-mono-num text-[#848e9c] shrink-0">
                          {item.shortHint}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Bottom: 5 Auxiliary Controls */}
      <div className="flex flex-col items-center gap-1.5">
        <div className="w-6 h-px bg-[#2a2e39] mb-0.5" />

        <button
          type="button"
          title={magnetEnabled ? '磁吸模式：開啟 (15px 吸附 K 線高低點)' : '磁吸模式：關閉'}
          aria-label="磁吸開關"
          aria-pressed={magnetEnabled}
          onClick={onToggleMagnet}
          className={`w-8 h-8 rounded flex items-center justify-center transition-colors cursor-pointer ${
            magnetEnabled
              ? 'bg-[#f5c542]/20 text-[#f5c542] border border-[#f5c542]/40'
              : 'text-[#848e9c] hover:text-white hover:bg-[#2a2e39]'
          }`}
        >
          <Magnet className="w-4 h-4" />
        </button>

        <button
          type="button"
          title={stayInDrawingMode ? '連續畫圖：開啟' : '連續畫圖：關閉（畫完自動切回游標）'}
          aria-label="連續畫圖開關"
          aria-pressed={stayInDrawingMode}
          onClick={onToggleStayInDrawing}
          className={`w-8 h-8 rounded flex items-center justify-center transition-colors cursor-pointer ${
            stayInDrawingMode
              ? 'bg-[#26a69a]/20 text-[#26a69a] border border-[#26a69a]/40'
              : 'text-[#848e9c] hover:text-white hover:bg-[#2a2e39]'
          }`}
        >
          {stayInDrawingMode ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
        </button>

        <button
          type="button"
          title={hideDrawings ? '顯示全部手繪線' : '隱藏全部手繪線'}
          aria-label="隱藏或顯示全部手繪線"
          aria-pressed={hideDrawings}
          onClick={onToggleHideDrawings}
          className={`w-8 h-8 rounded flex items-center justify-center transition-colors cursor-pointer ${
            hideDrawings
              ? 'bg-[#f5c542]/20 text-[#f5c542]'
              : 'text-[#848e9c] hover:text-white hover:bg-[#2a2e39]'
          }`}
        >
          {hideDrawings ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>

        <button
          type="button"
          title="復原上一步 (Ctrl+Z)"
          aria-label="復原"
          disabled={!canUndo}
          onClick={onUndo}
          className="w-8 h-8 rounded flex items-center justify-center text-[#848e9c] hover:text-white hover:bg-[#2a2e39] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
        >
          <Undo2 className="w-4 h-4" />
        </button>

        <div className="relative">
          <button
            type="button"
            title={`清除當前幣種全部手繪線 (${drawingsCount})`}
            aria-label="清除全部手繪線"
            disabled={drawingsCount === 0}
            onClick={() => setConfirmClear((v) => !v)}
            className="w-8 h-8 rounded flex items-center justify-center text-[#848e9c] hover:text-[#ef5350] hover:bg-[#ef5350]/10 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>

          {confirmClear && (
            <div className="absolute left-[42px] bottom-0 z-50 w-52 rounded-lg bg-[#1e222d] border border-[#ef5350]/50 shadow-2xl p-2.5 text-xs">
              <p className="text-[#d1d4dc] font-medium mb-2">
                確定清除當前幣種全部 {drawingsCount} 條手繪線與水平位？
              </p>
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-2 py-1 rounded bg-[#2a2e39] text-[#d1d4dc] hover:text-white cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClearAllDrawings()
                    setConfirmClear(false)
                  }}
                  className="px-2 py-1 rounded bg-[#ef5350] hover:bg-[#f44336] text-white font-medium cursor-pointer"
                >
                  確認清除
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/* ===================================================
   2. MATH HELPERS FOR HIT-TESTING & LINE EXTENSION
   =================================================== */

interface Pt2D {
  x: number
  y: number
}

function distToSegment(p: Pt2D, a: Pt2D, b: Pt2D): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lenSq = dx * dx + dy * dy
  if (lenSq < 1e-6) return Math.hypot(p.x - a.x, p.y - a.y)
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

function distToRay(p: Pt2D, a: Pt2D, b: Pt2D): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lenSq = dx * dx + dy * dy
  if (lenSq < 1e-6) return Math.hypot(p.x - a.x, p.y - a.y)
  const t = Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq)
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

function distToInfiniteLine(p: Pt2D, a: Pt2D, b: Pt2D): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy)
  if (len < 1e-6) return Math.hypot(p.x - a.x, p.y - a.y)
  return Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len
}

function extendLineEndpoints(a: Pt2D, b: Pt2D, width: number, bothWays: boolean): [Pt2D, Pt2D] {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy)
  if (len < 1e-4) return [a, b]
  const ux = dx / len
  const uy = dy / len
  const span = Math.max(width * 2, 4000)
  const start = bothWays ? { x: a.x - ux * span, y: a.y - uy * span } : a
  const end = { x: b.x + ux * span, y: b.y + uy * span }
  return [start, end]
}

function applyCanvasLineStyle(ctx: CanvasRenderingContext2D, style: DrawingLineStyle) {
  if (style === 'dashed') ctx.setLineDash([6, 4])
  else if (style === 'dotted') ctx.setLineDash([2, 3])
  else ctx.setLineDash([])
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '')
  if (clean.length !== 6) return `rgba(59, 130, 246, ${alpha})`
  const r = Number.parseInt(clean.slice(0, 2), 16)
  const g = Number.parseInt(clean.slice(2, 4), 16)
  const b = Number.parseInt(clean.slice(4, 6), 16)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

/* ===================================================
   3. HIDPI CANVAS OVERLAY + HIT-TEST + FLOATING EDITOR
   =================================================== */

interface DrawingCanvasOverlayProps {
  chartRef: React.RefObject<IChartApi | null>
  candleSeriesRef: React.RefObject<ISeriesApi<'Candlestick'> | null>
  containerRef: React.RefObject<HTMLDivElement | null>
  bars: Candle[]
  timeframe: Timeframe
  analysis: ResonanceResult | null
  showWavesHarmonics: boolean
  isLogScale: boolean
  activeTool: DrawingTool
  magnetEnabled: boolean
  stayInDrawingMode: boolean
  hideDrawings: boolean
  drawings: DrawingItem[]
  onCommitHistory: () => void
  onAddDrawing: (item: DrawingItem) => void
  onUpdateDrawing: (item: DrawingItem) => void
  onDeleteDrawing: (id: string) => void
  onUndo: () => void
  onResetToCursor: () => void
}

interface HitResult {
  drawing: DrawingItem
  handleIndex: number | null // null = body hit
}

interface PendingTextModal {
  mode: 'create' | 'edit'
  x: number
  y: number
  anchor?: DrawingAnchor
  drawingId?: string
  initialValue: string
}

export function DrawingCanvasOverlay({
  chartRef,
  candleSeriesRef,
  containerRef,
  bars,
  timeframe,
  analysis,
  showWavesHarmonics,
  isLogScale,
  activeTool,
  magnetEnabled,
  stayInDrawingMode,
  hideDrawings,
  drawings,
  onCommitHistory,
  onAddDrawing,
  onUpdateDrawing,
  onDeleteDrawing,
  onUndo,
  onResetToCursor,
}: DrawingCanvasOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const barsRef = useRef<Candle[]>(bars)
  const timeframeRef = useRef<Timeframe>(timeframe)
  const analysisRef = useRef<ResonanceResult | null>(analysis)
  const drawingsRef = useRef<DrawingItem[]>(drawings)
  const showWavesRef = useRef<boolean>(showWavesHarmonics)
  const hideDrawingsRef = useRef<boolean>(hideDrawings)
  const activeToolRef = useRef<DrawingTool>(activeTool)
  const magnetRef = useRef<boolean>(magnetEnabled)
  const stayRef = useRef<boolean>(stayInDrawingMode)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [textModal, setTextModal] = useState<PendingTextModal | null>(null)
  const [textDraft, setTextDraft] = useState('')

  const selectedIdRef = useRef<string | null>(selectedId)
  const hoveredIdRef = useRef<string | null>(hoveredId)
  const draftPointsRef = useRef<DrawingAnchor[]>([])
  const draftCursorRef = useRef<DrawingAnchor | null>(null)
  const rafDragRef = useRef<number | null>(null)
  const isEditingDragRef = useRef<boolean>(false)

  useEffect(() => {
    barsRef.current = bars
    timeframeRef.current = timeframe
    analysisRef.current = analysis
    drawingsRef.current = drawings
    showWavesRef.current = showWavesHarmonics
    hideDrawingsRef.current = hideDrawings
    activeToolRef.current = activeTool
    magnetRef.current = magnetEnabled
    stayRef.current = stayInDrawingMode
    selectedIdRef.current = selectedId
    hoveredIdRef.current = hoveredId
  })

  // Clear selection if selected drawing was deleted or symbol switched
  const selectedDrawing = drawings.find((d) => d.id === selectedId) ?? null

  // Map anchor (time, price) -> pixel (x, y), supporting off-screen left & future right blank space
  const anchorToPixel = useCallback(
    (anchor: DrawingAnchor): Pt2D | null => {
      const chart = chartRef.current
      const series = candleSeriesRef.current
      if (!chart || !series) return null

      const timeScale = chart.timeScale()
      let x = timeScale.timeToCoordinate(anchor.time as Time)

      if (x === null) {
        const list = barsRef.current
        if (list.length === 0) return null
        const stepSec = TIMEFRAME_SECONDS[timeframeRef.current]
        const firstBar = list[0]
        const lastBar = list[list.length - 1]

        let logicalIdx: number
        if (anchor.time > lastBar.time) {
          logicalIdx = list.length - 1 + (anchor.time - lastBar.time) / stepSec
        } else if (anchor.time < firstBar.time) {
          logicalIdx = -(firstBar.time - anchor.time) / stepSec
        } else {
          let bestIdx = 0
          let minDiff = Infinity
          for (let i = 0; i < list.length; i++) {
            const diff = Math.abs(list[i].time - anchor.time)
            if (diff < minDiff) {
              minDiff = diff
              bestIdx = i
            }
          }
          logicalIdx = bestIdx
        }
        x = timeScale.logicalToCoordinate(logicalIdx as Logical)
      }

      const y = series.priceToCoordinate(anchor.price)
      if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y)) {
        return null
      }
      return { x, y }
    },
    [chartRef, candleSeriesRef]
  )

  // Map client (x, y) -> anchor (time, price), supporting future blank space + 15px magnet snap
  const pixelToAnchor = useCallback(
    (clientX: number, clientY: number, allowMagnet = true): DrawingAnchor | null => {
      const container = containerRef.current
      const chart = chartRef.current
      const series = candleSeriesRef.current
      const list = barsRef.current
      if (!container || !chart || !series || list.length === 0) return null

      const rect = container.getBoundingClientRect()
      const x = clientX - rect.left
      const y = clientY - rect.top
      const timeScale = chart.timeScale()

      const logical = timeScale.coordinateToLogical(x)
      if (logical === null || !Number.isFinite(logical)) return null

      const stepSec = TIMEFRAME_SECONDS[timeframeRef.current]
      const firstBar = list[0]
      const lastBar = list[list.length - 1]

      let time: number
      let snapBar: Candle | null = null

      if (logical >= list.length - 1) {
        time = Math.round(lastBar.time + (logical - (list.length - 1)) * stepSec)
        if (Math.abs(logical - (list.length - 1)) < 0.6) snapBar = lastBar
      } else if (logical < 0) {
        time = Math.round(firstBar.time + logical * stepSec)
      } else {
        const idx = Math.max(0, Math.min(list.length - 1, Math.round(logical)))
        snapBar = list[idx]
        time = snapBar.time
      }

      const rawPrice = series.coordinateToPrice(y)
      if (rawPrice === null || !Number.isFinite(rawPrice)) return null
      let price: number = Number(rawPrice)

      if (allowMagnet && magnetRef.current && snapBar) {
        const candidates = [
          { p: snapBar.high, cy: series.priceToCoordinate(snapBar.high) },
          { p: snapBar.low, cy: series.priceToCoordinate(snapBar.low) },
          { p: snapBar.open, cy: series.priceToCoordinate(snapBar.open) },
          { p: snapBar.close, cy: series.priceToCoordinate(snapBar.close) },
        ]
        let bestP = price
        let bestDist = 15
        for (const c of candidates) {
          if (c.cy !== null) {
            const d = Math.abs(c.cy - y)
            if (d <= bestDist) {
              bestDist = d
              bestP = c.p
            }
          }
        }
        price = bestP
      }

      return { time, price }
    },
    [chartRef, candleSeriesRef, containerRef]
  )

  // Compute control handles in pixel space for any drawing
  const getHandlesPixels = useCallback(
    (item: DrawingItem): Pt2D[] => {
      if (item.type === 'long_pos' || item.type === 'short_pos') {
        if (item.points.length < 3) return []
        const pEntry = anchorToPixel(item.points[0])
        const pTp = anchorToPixel(item.points[1])
        const pSl = anchorToPixel(item.points[2])
        if (!pEntry || !pTp || !pSl) return []
        const midX = (pEntry.x + pTp.x) / 2
        return [
          pEntry, // 0: entry anchor (left)
          { x: midX, y: pTp.y }, // 1: TP level
          { x: midX, y: pSl.y }, // 2: SL level
          { x: pTp.x, y: pEntry.y }, // 3: right-edge width handle
        ]
      }
      const res: Pt2D[] = []
      for (const pt of item.points) {
        const px = anchorToPixel(pt)
        if (px) res.push(px)
      }
      return res
    },
    [anchorToPixel]
  )

  // Mathematical Hit-Testing (Priority 1: 10px handles, Priority 2: <8px lines or box interior)
  const hitTest = useCallback(
    (x: number, y: number, plotW: number, plotH: number): HitResult | null => {
      if (hideDrawingsRef.current) return null
      if (x < 0 || y < 0 || x > plotW || y > plotH) return null

      const p: Pt2D = { x, y }
      const list = drawingsRef.current

      // Priority 1: Control handles (check selected drawing first, then others top-to-bottom)
      const ordered = [...list].reverse()
      if (selectedIdRef.current) {
        const selIdx = ordered.findIndex((d) => d.id === selectedIdRef.current)
        if (selIdx > 0) {
          const [sel] = ordered.splice(selIdx, 1)
          ordered.unshift(sel)
        }
      }

      for (const item of ordered) {
        const handles = getHandlesPixels(item)
        for (let i = 0; i < handles.length; i++) {
          if (Math.hypot(p.x - handles[i].x, p.y - handles[i].y) <= 10) {
            return { drawing: item, handleIndex: i }
          }
        }
      }

      // Priority 2: Shape bodies
      for (const item of ordered) {
        const pts = item.points.map(anchorToPixel)
        if (item.type === 'hline' && pts[0]) {
          if (Math.abs(y - pts[0].y) <= 8) return { drawing: item, handleIndex: null }
        } else if (item.type === 'hray' && pts[0]) {
          if (x >= pts[0].x - 6 && Math.abs(y - pts[0].y) <= 8) {
            return { drawing: item, handleIndex: null }
          }
        } else if (item.type === 'vline' && pts[0]) {
          if (Math.abs(x - pts[0].x) <= 8) return { drawing: item, handleIndex: null }
        } else if ((item.type === 'trendline' || item.type === 'arrow') && pts[0] && pts[1]) {
          if (distToSegment(p, pts[0], pts[1]) <= 8) return { drawing: item, handleIndex: null }
        } else if (item.type === 'ray' && pts[0] && pts[1]) {
          if (distToRay(p, pts[0], pts[1]) <= 8) return { drawing: item, handleIndex: null }
        } else if (item.type === 'extended' && pts[0] && pts[1]) {
          if (distToInfiniteLine(p, pts[0], pts[1]) <= 8) return { drawing: item, handleIndex: null }
        } else if (item.type === 'channel' && pts[0] && pts[1] && pts[2]) {
          const dyOff = pts[2].y - pts[0].y
          const p0b = { x: pts[0].x, y: pts[0].y + dyOff }
          const p1b = { x: pts[1].x, y: pts[1].y + dyOff }
          if (
            distToSegment(p, pts[0], pts[1]) <= 8 ||
            distToSegment(p, p0b, p1b) <= 8
          ) {
            return { drawing: item, handleIndex: null }
          }
        } else if (item.type === 'path' && pts.length >= 2) {
          for (let i = 0; i < pts.length - 1; i++) {
            const a = pts[i]
            const b = pts[i + 1]
            if (a && b && distToSegment(p, a, b) <= 8) {
              return { drawing: item, handleIndex: null }
            }
          }
        } else if ((item.type === 'rect' || item.type === 'measure') && pts[0] && pts[1]) {
          const xMin = Math.min(pts[0].x, pts[1].x) - 4
          const xMax = Math.max(pts[0].x, pts[1].x) + 4
          const yMin = Math.min(pts[0].y, pts[1].y) - 4
          const yMax = Math.max(pts[0].y, pts[1].y) + 4
          if (x >= xMin && x <= xMax && y >= yMin && y <= yMax) {
            return { drawing: item, handleIndex: null }
          }
        } else if ((item.type === 'long_pos' || item.type === 'short_pos') && pts[0] && pts[1] && pts[2]) {
          const xMin = Math.min(pts[0].x, pts[1].x)
          const xMax = Math.max(pts[0].x, pts[1].x)
          const yMin = Math.min(pts[0].y, pts[1].y, pts[2].y)
          const yMax = Math.max(pts[0].y, pts[1].y, pts[2].y)
          if (x >= xMin && x <= xMax && y >= yMin && y <= yMax) {
            return { drawing: item, handleIndex: null }
          }
        } else if (item.type === 'fib' && pts[0] && pts[1]) {
          const series = candleSeriesRef.current
          if (!series) continue
          const leftX = Math.min(pts[0].x, pts[1].x)
          const rightX = Math.min(plotW, Math.max(pts[0].x, pts[1].x, leftX + 110))
          const diff = item.points[0].price - item.points[1].price
          for (const r of FIB_RETRACE_RATIOS) {
            const ly = series.priceToCoordinate(item.points[1].price + diff * r)
            if (ly !== null && x >= leftX && x <= rightX && Math.abs(y - ly) <= 6) {
              return { drawing: item, handleIndex: null }
            }
          }
        } else if (item.type === 'fib_ext' && pts[0] && pts[1] && pts[2]) {
          const series = candleSeriesRef.current
          if (!series) continue
          if (distToSegment(p, pts[0], pts[1]) <= 8 || distToSegment(p, pts[1], pts[2]) <= 8) {
            return { drawing: item, handleIndex: null }
          }
          const delta = item.points[1].price - item.points[0].price
          for (const r of FIB_EXT_RATIOS) {
            const ly = series.priceToCoordinate(item.points[2].price + delta * r)
            if (ly !== null && x >= pts[2].x && x <= Math.min(plotW, pts[2].x + 180) && Math.abs(y - ly) <= 6) {
              return { drawing: item, handleIndex: null }
            }
          }
        } else if (item.type === 'text' && pts[0]) {
          const labelLen = Math.max(4, (item.text ?? '備註').length)
          const boxW = Math.min(260, labelLen * 11 + 20)
          if (x >= pts[0].x - 4 && x <= pts[0].x + boxW && y >= pts[0].y - 22 && y <= pts[0].y + 8) {
            return { drawing: item, handleIndex: null }
          }
        }
      }
      return null
    },
    [anchorToPixel, candleSeriesRef, getHandlesPixels]
  )

  // Main HiDPI render routine
  const redraw = useCallback(() => {
    const canvas = canvasRef.current
    const container = containerRef.current
    if (!canvas || !container) return

    const cssW = container.clientWidth
    const cssH = container.clientHeight
    if (cssW <= 0 || cssH <= 0) return

    const dpr = window.devicePixelRatio || 1
    const physW = Math.round(cssW * dpr)
    const physH = Math.round(cssH * dpr)
    if (canvas.width !== physW || canvas.height !== physH) {
      canvas.width = physW
      canvas.height = physH
    }

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, physW, physH)
    ctx.scale(dpr, dpr)

    const plotW = Math.max(0, cssW - 72)
    const plotH = Math.max(0, cssH - 28)
    const refPrice = barsRef.current[barsRef.current.length - 1]?.close ?? 100
    const rightAxisTags: Array<{ y: number; text: string; bg: string }> = []

    // === CLIPPED PLOT AREA ===
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, plotW, plotH)
    ctx.clip()

    // 1. Auto ZigZag / Harmonics / Elliott Wave overlays
    const curAnalysis = analysisRef.current
    if (showWavesRef.current && curAnalysis) {
      if (curAnalysis.swings.length >= 2) {
        ctx.save()
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)'
        ctx.lineWidth = 1.2
        ctx.setLineDash([4, 4])
        ctx.beginPath()
        let started = false
        for (const s of curAnalysis.swings) {
          const pt = anchorToPixel({ time: s.time, price: s.price })
          if (!pt) continue
          if (!started) {
            ctx.moveTo(pt.x, pt.y)
            started = true
          } else {
            ctx.lineTo(pt.x, pt.y)
          }
        }
        ctx.stroke()
        ctx.restore()
      }

      if (curAnalysis.harmonic) {
        const h = curAnalysis.harmonic
        const coords = h.points.map((p) => ({
          ...p,
          px: anchorToPixel({ time: p.time, price: p.price }),
        }))
        if (coords.every((c) => c.px !== null)) {
          const [x, a, b, c, d] = coords as Array<(typeof coords)[number] & { px: Pt2D }>
          const fillCol =
            h.direction === 'bullish' ? 'rgba(38, 166, 154, 0.16)' : 'rgba(239, 83, 80, 0.16)'
          const strokeCol = h.direction === 'bullish' ? '#26a69a' : '#ef5350'
          ctx.save()
          ctx.fillStyle = fillCol
          ctx.beginPath()
          ctx.moveTo(x.px.x, x.px.y)
          ctx.lineTo(a.px.x, a.px.y)
          ctx.lineTo(b.px.x, b.px.y)
          ctx.closePath()
          ctx.fill()
          ctx.beginPath()
          ctx.moveTo(b.px.x, b.px.y)
          ctx.lineTo(c.px.x, c.px.y)
          ctx.lineTo(d.px.x, d.px.y)
          ctx.closePath()
          ctx.fill()
          ctx.strokeStyle = strokeCol
          ctx.lineWidth = 1.5
          ctx.beginPath()
          ctx.moveTo(x.px.x, x.px.y)
          ctx.lineTo(a.px.x, a.px.y)
          ctx.lineTo(b.px.x, b.px.y)
          ctx.lineTo(c.px.x, c.px.y)
          ctx.lineTo(d.px.x, d.px.y)
          ctx.stroke()

          ctx.font = 'bold 11px JetBrains Mono, monospace'
          ctx.textAlign = 'center'
          for (const pt of [x, a, b, c, d]) {
            ctx.fillStyle = '#131722'
            ctx.fillRect(pt.px.x - 9, pt.px.y - 16, 18, 14)
            ctx.fillStyle = strokeCol
            ctx.fillText(pt.label, pt.px.x, pt.px.y - 5)
          }

          const series = candleSeriesRef.current
          const przTopY = series?.priceToCoordinate(h.przHigh) ?? null
          const przBotY = series?.priceToCoordinate(h.przLow) ?? null
          if (przTopY !== null && przBotY !== null) {
            const boxY = Math.min(przTopY, przBotY)
            const boxH = Math.max(10, Math.abs(przBotY - przTopY))
            const boxX = Math.max(0, d.px.x - 16)
            const boxW = Math.min(plotW - boxX, 130)
            ctx.fillStyle = fillCol
            ctx.strokeStyle = strokeCol
            ctx.setLineDash([3, 3])
            ctx.fillRect(boxX, boxY, boxW, boxH)
            ctx.strokeRect(boxX, boxY, boxW, boxH)
            ctx.setLineDash([])
            ctx.fillStyle = '#ffffff'
            ctx.textAlign = 'left'
            ctx.font = '600 10px Inter, Noto Sans TC, sans-serif'
            ctx.fillText(`${h.nameZh}${h.status === 'forming' ? '(潛在)' : ''} PRZ`, boxX + 4, boxY + 11)
          }
          ctx.restore()
        }
      }

      if (curAnalysis.elliottWave) {
        const ew = curAnalysis.elliottWave
        ctx.save()
        ctx.font = 'bold 11px JetBrains Mono, monospace'
        ctx.textAlign = 'center'
        for (const wp of ew.points) {
          if (wp.label === '0') continue
          const px = anchorToPixel({ time: wp.time, price: wp.price })
          if (!px) continue
          const badgeColor = ew.kind === 'impulse' ? '#f5c542' : '#38bdf8'
          const yOff = px.y - 12
          ctx.fillStyle = 'rgba(19, 23, 34, 0.88)'
          ctx.strokeStyle = badgeColor
          ctx.lineWidth = 1
          ctx.beginPath()
          ctx.roundRect(px.x - 13, yOff - 10, 26, 15, 3)
          ctx.fill()
          ctx.stroke()
          ctx.fillStyle = badgeColor
          ctx.fillText(wp.label, px.x, yOff + 1)
        }
        ctx.restore()
      }
    }

    // 2. Render user drawings (unless hidden)
    const renderItem = (item: DrawingItem, isDraft: boolean) => {
      const isSelected = !isDraft && item.id === selectedIdRef.current
      const isHovered = !isDraft && item.id === hoveredIdRef.current
      const pts = item.points.map(anchorToPixel)
      const strokeW = isHovered || isSelected ? item.lineWidth + 0.6 : item.lineWidth

      ctx.save()
      ctx.strokeStyle = item.color
      ctx.fillStyle = item.color
      ctx.lineWidth = strokeW
      applyCanvasLineStyle(ctx, isDraft ? 'dashed' : item.lineStyle)

      if (item.type === 'hline' && pts[0]) {
        ctx.beginPath()
        ctx.moveTo(0, pts[0].y)
        ctx.lineTo(plotW, pts[0].y)
        ctx.stroke()
        ctx.setLineDash([])
        if (item.text) {
          ctx.font = '600 11px Inter, Noto Sans TC, sans-serif'
          ctx.fillStyle = item.color
          ctx.textAlign = 'left'
          ctx.fillText(item.text, 8, pts[0].y - 5)
        }
        if (pts[0].y >= 6 && pts[0].y <= plotH - 6) {
          rightAxisTags.push({
            y: pts[0].y,
            text: formatPrice(item.points[0].price, refPrice),
            bg: item.color,
          })
        }
      } else if (item.type === 'hray' && pts[0]) {
        ctx.beginPath()
        ctx.moveTo(pts[0].x, pts[0].y)
        ctx.lineTo(plotW, pts[0].y)
        ctx.stroke()
        ctx.setLineDash([])
        if (item.text) {
          ctx.font = '600 11px Inter, Noto Sans TC, sans-serif'
          ctx.textAlign = 'left'
          ctx.fillText(item.text, pts[0].x + 6, pts[0].y - 5)
        }
        if (pts[0].y >= 6 && pts[0].y <= plotH - 6) {
          rightAxisTags.push({
            y: pts[0].y,
            text: formatPrice(item.points[0].price, refPrice),
            bg: item.color,
          })
        }
      } else if (item.type === 'vline' && pts[0]) {
        ctx.beginPath()
        ctx.moveTo(pts[0].x, 0)
        ctx.lineTo(pts[0].x, plotH)
        ctx.stroke()
        ctx.setLineDash([])
        if (item.text) {
          ctx.font = '600 11px Inter, Noto Sans TC, sans-serif'
          ctx.textAlign = 'left'
          ctx.fillText(item.text, pts[0].x + 5, 18)
        }
      } else if ((item.type === 'trendline' || item.type === 'ray' || item.type === 'extended') && pts[0] && pts[1]) {
        const [start, end] =
          item.type === 'trendline'
            ? [pts[0], pts[1]]
            : extendLineEndpoints(pts[0], pts[1], plotW, item.type === 'extended')
        ctx.beginPath()
        ctx.moveTo(start.x, start.y)
        ctx.lineTo(end.x, end.y)
        ctx.stroke()
        ctx.setLineDash([])
        if (item.text) {
          const midX = (pts[0].x + pts[1].x) / 2
          const midY = (pts[0].y + pts[1].y) / 2 - 7
          ctx.font = '600 11px Inter, Noto Sans TC, sans-serif'
          ctx.textAlign = 'center'
          ctx.fillText(item.text, midX, midY)
        }
      } else if (item.type === 'arrow' && pts[0] && pts[1]) {
        ctx.beginPath()
        ctx.moveTo(pts[0].x, pts[0].y)
        ctx.lineTo(pts[1].x, pts[1].y)
        ctx.stroke()
        ctx.setLineDash([])
        const angle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x)
        const headLen = 12
        ctx.beginPath()
        ctx.moveTo(pts[1].x, pts[1].y)
        ctx.lineTo(pts[1].x - headLen * Math.cos(angle - Math.PI / 6), pts[1].y - headLen * Math.sin(angle - Math.PI / 6))
        ctx.lineTo(pts[1].x - headLen * Math.cos(angle + Math.PI / 6), pts[1].y - headLen * Math.sin(angle + Math.PI / 6))
        ctx.closePath()
        ctx.fill()
        if (item.text) {
          ctx.font = '600 11px Inter, Noto Sans TC, sans-serif'
          ctx.textAlign = 'center'
          ctx.fillText(item.text, (pts[0].x + pts[1].x) / 2, (pts[0].y + pts[1].y) / 2 - 8)
        }
      } else if (item.type === 'channel' && pts[0] && pts[1]) {
        ctx.beginPath()
        ctx.moveTo(pts[0].x, pts[0].y)
        ctx.lineTo(pts[1].x, pts[1].y)
        ctx.stroke()
        if (pts[2]) {
          const dyOff = pts[2].y - pts[0].y
          const p0b = { x: pts[0].x, y: pts[0].y + dyOff }
          const p1b = { x: pts[1].x, y: pts[1].y + dyOff }
          ctx.fillStyle = hexToRgba(item.color, 0.12)
          ctx.beginPath()
          ctx.moveTo(pts[0].x, pts[0].y)
          ctx.lineTo(pts[1].x, pts[1].y)
          ctx.lineTo(p1b.x, p1b.y)
          ctx.lineTo(p0b.x, p0b.y)
          ctx.closePath()
          ctx.fill()

          ctx.beginPath()
          ctx.moveTo(p0b.x, p0b.y)
          ctx.lineTo(p1b.x, p1b.y)
          ctx.stroke()

          // Midline dashed
          ctx.save()
          ctx.setLineDash([4, 4])
          ctx.globalAlpha = 0.65
          ctx.beginPath()
          ctx.moveTo(pts[0].x, pts[0].y + dyOff / 2)
          ctx.lineTo(pts[1].x, pts[1].y + dyOff / 2)
          ctx.stroke()
          ctx.restore()
        }
      } else if (item.type === 'path' && pts.length >= 2) {
        ctx.beginPath()
        let started = false
        for (const p of pts) {
          if (!p) continue
          if (!started) {
            ctx.moveTo(p.x, p.y)
            started = true
          } else {
            ctx.lineTo(p.x, p.y)
          }
        }
        ctx.stroke()
      } else if (item.type === 'rect' && pts[0] && pts[1]) {
        const x0 = Math.min(pts[0].x, pts[1].x)
        const y0 = Math.min(pts[0].y, pts[1].y)
        const w = Math.abs(pts[1].x - pts[0].x)
        const h = Math.abs(pts[1].y - pts[0].y)
        ctx.fillStyle = hexToRgba(item.color, 0.16)
        ctx.fillRect(x0, y0, w, h)
        ctx.strokeRect(x0, y0, w, h)
        if (item.text) {
          ctx.setLineDash([])
          ctx.fillStyle = item.color
          ctx.font = '600 11px Inter, Noto Sans TC, sans-serif'
          ctx.textAlign = 'left'
          ctx.fillText(item.text, x0 + 6, y0 + 15)
        }
      } else if (item.type === 'fib' && pts[0] && pts[1]) {
        const series = candleSeriesRef.current
        if (series) {
          const leftX = Math.min(pts[0].x, pts[1].x)
          const rightX = Math.min(plotW - 2, Math.max(pts[0].x, pts[1].x, leftX + 120))
          const diff = item.points[0].price - item.points[1].price

          ctx.save()
          ctx.setLineDash([3, 3])
          ctx.globalAlpha = 0.5
          ctx.beginPath()
          ctx.moveTo(pts[0].x, pts[0].y)
          ctx.lineTo(pts[1].x, pts[1].y)
          ctx.stroke()
          ctx.restore()

          ctx.setLineDash([])
          ctx.font = '10px JetBrains Mono, monospace'
          for (const r of FIB_RETRACE_RATIOS) {
            const lvlPrice = item.points[1].price + diff * r
            const ly = series.priceToCoordinate(lvlPrice)
            if (ly === null) continue
            const isKey = r === 0.618 || r === 0.5 || r === 0.786 || r === 0.886
            ctx.strokeStyle = isKey ? item.color : hexToRgba(item.color, 0.45)
            ctx.lineWidth = r === 0.618 ? 1.6 : 1
            ctx.beginPath()
            ctx.moveTo(leftX, ly)
            ctx.lineTo(rightX, ly)
            ctx.stroke()

            ctx.fillStyle = isKey ? item.color : '#94a3b8'
            ctx.textAlign = 'right'
            ctx.fillText(`${r.toFixed(3)} (${formatPrice(lvlPrice, refPrice)})`, Math.min(rightX - 4, plotW - 4), ly - 3)
          }
        }
      } else if (item.type === 'fib_ext' && pts[0] && pts[1]) {
        ctx.save()
        ctx.setLineDash([4, 3])
        ctx.beginPath()
        ctx.moveTo(pts[0].x, pts[0].y)
        ctx.lineTo(pts[1].x, pts[1].y)
        if (pts[2]) ctx.lineTo(pts[2].x, pts[2].y)
        ctx.stroke()
        ctx.restore()

        if (pts[2]) {
          const series = candleSeriesRef.current
          if (series) {
            const delta = item.points[1].price - item.points[0].price
            const rightX = Math.min(plotW - 2, pts[2].x + 180)
            ctx.setLineDash([])
            ctx.font = '10px JetBrains Mono, monospace'
            for (const r of FIB_EXT_RATIOS) {
              const targetP = item.points[2].price + delta * r
              const ly = series.priceToCoordinate(targetP)
              if (ly === null) continue
              ctx.strokeStyle = r === 1.618 ? '#26a69a' : item.color
              ctx.lineWidth = r === 1.618 || r === 1.0 ? 1.5 : 1
              ctx.beginPath()
              ctx.moveTo(pts[2].x, ly)
              ctx.lineTo(rightX, ly)
              ctx.stroke()
              ctx.fillStyle = r === 1.618 ? '#26a69a' : item.color
              ctx.textAlign = 'right'
              ctx.fillText(`Ext ${r.toFixed(3)} (${formatPrice(targetP, refPrice)})`, rightX - 4, ly - 3)
            }
          }
        }
      } else if (item.type === 'measure' && pts[0] && pts[1]) {
        const diff = item.points[1].price - item.points[0].price
        const pct = item.points[0].price > 0 ? (diff / item.points[0].price) * 100 : 0
        const isUp = diff >= 0
        const col = isUp ? '#26a69a' : '#ef5350'
        const x0 = Math.min(pts[0].x, pts[1].x)
        const y0 = Math.min(pts[0].y, pts[1].y)
        const w = Math.abs(pts[1].x - pts[0].x)
        const h = Math.abs(pts[1].y - pts[0].y)

        ctx.fillStyle = hexToRgba(col, 0.15)
        ctx.strokeStyle = col
        ctx.fillRect(x0, y0, w, h)
        ctx.strokeRect(x0, y0, w, h)

        const stepSec = TIMEFRAME_SECONDS[timeframeRef.current]
        const barSpan = Math.max(0, Math.round(Math.abs(item.points[1].time - item.points[0].time) / stepSec))
        const label = `${isUp ? '+' : ''}${pct.toFixed(2)}% (${isUp ? '+' : ''}${formatPrice(diff, refPrice)}) · ${barSpan} 根`
        ctx.setLineDash([])
        ctx.font = '600 11px JetBrains Mono, monospace'
        const tw = ctx.measureText(label).width + 12
        const bx = Math.min(Math.max(4, x0 + w / 2 - tw / 2), plotW - tw - 4)
        const by = Math.max(4, y0 - 22)
        ctx.fillStyle = col
        ctx.beginPath()
        ctx.roundRect(bx, by, tw, 18, 4)
        ctx.fill()
        ctx.fillStyle = '#ffffff'
        ctx.textAlign = 'left'
        ctx.fillText(label, bx + 6, by + 13)
      } else if ((item.type === 'long_pos' || item.type === 'short_pos') && pts[0] && pts[1] && pts[2]) {
        const entry = item.points[0].price
        const tp = item.points[1].price
        const sl = item.points[2].price
        const xLeft = Math.min(pts[0].x, pts[1].x)
        const boxW = Math.max(48, Math.abs(pts[1].x - pts[0].x))

        const tpY = pts[1].y
        const entryY = pts[0].y
        const slY = pts[2].y

        // Profit zone (green)
        ctx.fillStyle = 'rgba(38, 166, 154, 0.22)'
        ctx.strokeStyle = '#26a69a'
        ctx.lineWidth = 1
        ctx.setLineDash([])
        const profY = Math.min(entryY, tpY)
        const profH = Math.max(2, Math.abs(tpY - entryY))
        ctx.fillRect(xLeft, profY, boxW, profH)
        ctx.strokeRect(xLeft, profY, boxW, profH)

        // Risk zone (red)
        ctx.fillStyle = 'rgba(239, 83, 80, 0.22)'
        ctx.strokeStyle = '#ef5350'
        const riskY = Math.min(entryY, slY)
        const riskH = Math.max(2, Math.abs(slY - entryY))
        ctx.fillRect(xLeft, riskY, boxW, riskH)
        ctx.strokeRect(xLeft, riskY, boxW, riskH)

        // Entry midline
        ctx.strokeStyle = '#e2e8f0'
        ctx.lineWidth = 1.4
        ctx.beginPath()
        ctx.moveTo(xLeft, entryY)
        ctx.lineTo(xLeft + boxW, entryY)
        ctx.stroke()

        const reward = Math.abs(tp - entry)
        const risk = Math.max(Math.abs(entry - sl), 1e-8)
        const rr = reward / risk
        const tpPct = entry > 0 ? ((tp - entry) / entry) * 100 : 0
        const slPct = entry > 0 ? ((sl - entry) / entry) * 100 : 0

        ctx.font = '600 10px JetBrains Mono, monospace'
        ctx.textAlign = 'center'
        const centerX = xLeft + boxW / 2
        ctx.fillStyle = '#ffffff'
        ctx.fillText(
          `${item.type === 'long_pos' ? '多單' : '空單'} R:R ${rr.toFixed(2)}`,
          centerX,
          entryY - 4
        )
        ctx.fillStyle = '#26a69a'
        ctx.fillText(`TP ${tpPct >= 0 ? '+' : ''}${tpPct.toFixed(2)}%`, centerX, profY + 12)
        ctx.fillStyle = '#ef5350'
        ctx.fillText(`SL ${slPct >= 0 ? '+' : ''}${slPct.toFixed(2)}%`, centerX, riskY + riskH - 4)

        // Right-axis tags for TP, Entry, SL
        if (tpY >= 6 && tpY <= plotH - 6) {
          rightAxisTags.push({ y: tpY, text: formatPrice(tp, refPrice), bg: '#26a69a' })
        }
        if (entryY >= 6 && entryY <= plotH - 6) {
          rightAxisTags.push({ y: entryY, text: formatPrice(entry, refPrice), bg: '#475569' })
        }
        if (slY >= 6 && slY <= plotH - 6) {
          rightAxisTags.push({ y: slY, text: formatPrice(sl, refPrice), bg: '#ef5350' })
        }
      } else if (item.type === 'text' && pts[0]) {
        const label = item.text || '文字備註'
        ctx.setLineDash([])
        ctx.font = '600 12px Inter, Noto Sans TC, sans-serif'
        const tw = ctx.measureText(label).width
        ctx.fillStyle = 'rgba(19, 23, 34, 0.85)'
        ctx.strokeStyle = isSelected ? '#ffffff' : item.color
        ctx.lineWidth = isSelected ? 1.5 : 1
        ctx.beginPath()
        ctx.roundRect(pts[0].x - 4, pts[0].y - 18, tw + 14, 24, 4)
        ctx.fill()
        ctx.stroke()
        ctx.fillStyle = item.color
        ctx.textAlign = 'left'
        ctx.fillText(label, pts[0].x + 3, pts[0].y - 2)
      }

      // Glowing white-bordered control handles when selected or hovered
      if (isSelected || isHovered) {
        const handles = getHandlesPixels(item)
        ctx.setLineDash([])
        for (const h of handles) {
          ctx.beginPath()
          ctx.arc(h.x, h.y, isSelected ? 5 : 4, 0, Math.PI * 2)
          ctx.fillStyle = isSelected ? '#2962ff' : item.color
          ctx.fill()
          ctx.lineWidth = 2
          ctx.strokeStyle = '#ffffff'
          ctx.stroke()
        }
      }

      ctx.restore()
    }

    if (!hideDrawingsRef.current) {
      for (const item of drawingsRef.current) {
        renderItem(item, false)
      }
    }

    // 3. Draft preview while actively drawing
    const curTool = activeToolRef.current
    if (curTool !== 'cursor' && draftPointsRef.current.length > 0 && draftCursorRef.current) {
      const style = getDefaultStyleForTool(curTool)
      renderItem(
        {
          id: '__draft__',
          type: curTool,
          points: [...draftPointsRef.current, draftCursorRef.current],
          ...style,
        },
        true
      )
    }

    ctx.restore() // END plot area clip

    // === RIGHT PRICE AXIS TAGS (after ctx.restore(), drawn at cssW - 70) ===
    if (!hideDrawingsRef.current && rightAxisTags.length > 0) {
      ctx.save()
      ctx.font = '600 10px JetBrains Mono, monospace'
      ctx.textAlign = 'center'
      for (const tag of rightAxisTags) {
        const tagX = cssW - 70
        const tagW = 68
        const tagH = 16
        ctx.fillStyle = tag.bg
        ctx.beginPath()
        ctx.roundRect(tagX, tag.y - tagH / 2, tagW, tagH, 2)
        ctx.fill()
        ctx.fillStyle = '#ffffff'
        ctx.fillText(tag.text, tagX + tagW / 2, tag.y + 3.5)
      }
      ctx.restore()
    }

    ctx.restore()
  }, [anchorToPixel, candleSeriesRef, containerRef, getHandlesPixels])

  // Sync redraw on chart pan/zoom, wheel, resize, and drag rAF
  useEffect(() => {
    const chart = chartRef.current
    const container = containerRef.current
    if (!chart || !container) return

    const onRange = () => redraw()
    chart.timeScale().subscribeVisibleLogicalRangeChange(onRange)

    const onWheel = () => requestAnimationFrame(redraw)
    const startLoop = () => {
      if (rafDragRef.current !== null) return
      const tick = () => {
        redraw()
        rafDragRef.current = requestAnimationFrame(tick)
      }
      rafDragRef.current = requestAnimationFrame(tick)
    }
    const stopLoop = () => {
      if (rafDragRef.current !== null) {
        cancelAnimationFrame(rafDragRef.current)
        rafDragRef.current = null
        redraw()
      }
    }

    container.addEventListener('wheel', onWheel, { passive: true })
    container.addEventListener('pointerdown', startLoop)
    window.addEventListener('pointerup', stopLoop)

    const ro = new ResizeObserver(() => redraw())
    ro.observe(container)
    redraw()

    return () => {
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRange)
      container.removeEventListener('wheel', onWheel)
      container.removeEventListener('pointerdown', startLoop)
      window.removeEventListener('pointerup', stopLoop)
      ro.disconnect()
      stopLoop()
    }
  }, [chartRef, containerRef, redraw])

  useEffect(() => {
    redraw()
  }, [bars, analysis, drawings, showWavesHarmonics, isLogScale, activeTool, hideDrawings, selectedId, hoveredId, redraw])

  // Capture-phase selection, hover cursor feedback, dragging, and dblclick text edit in cursor mode
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const onMouseMoveHover = (e: MouseEvent) => {
      if (activeToolRef.current !== 'cursor' || isEditingDragRef.current) return
      const rect = container.getBoundingClientRect()
      const x = e.clientX - rect.left
      const y = e.clientY - rect.top
      const plotW = Math.max(0, container.clientWidth - 72)
      const plotH = Math.max(0, container.clientHeight - 28)

      const hit = hitTest(x, y, plotW, plotH)
      const nextHover = hit ? hit.drawing.id : null
      if (nextHover !== hoveredIdRef.current) {
        hoveredIdRef.current = nextHover
        setHoveredId(nextHover)
      }
      if (hit) {
        if (hit.drawing.locked) container.style.cursor = 'pointer'
        else if (hit.handleIndex !== null) container.style.cursor = 'grab'
        else container.style.cursor = 'move'
      } else {
        container.style.cursor = ''
      }
    }

    const onMouseDownCapture = (e: MouseEvent) => {
      if (e.button !== 0 || activeToolRef.current !== 'cursor') return
      const target = e.target as HTMLElement | null
      // Don't intercept clicks on floating edit toolbar or text modal
      if (target?.closest('[data-drawing-ui="true"]')) return

      const rect = container.getBoundingClientRect()
      const x = e.clientX - rect.left
      const y = e.clientY - rect.top
      const plotW = Math.max(0, container.clientWidth - 72)
      const plotH = Math.max(0, container.clientHeight - 28)

      if (x > plotW || y > plotH) return

      const hit = hitTest(x, y, plotW, plotH)
      if (!hit) {
        if (selectedIdRef.current !== null) {
          setSelectedId(null)
        }
        return
      }

      // Intercept event so underlying chart does NOT pan while dragging the drawing
      e.stopPropagation()
      e.preventDefault()

      setSelectedId(hit.drawing.id)
      selectedIdRef.current = hit.drawing.id

      if (hit.drawing.locked) return

      const startAnchor = pixelToAnchor(e.clientX, e.clientY, false)
      if (!startAnchor) return

      const origDrawing: DrawingItem = {
        ...hit.drawing,
        points: hit.drawing.points.map((pt) => ({ ...pt })),
      }
      let committedUndo = false
      isEditingDragRef.current = true
      container.style.cursor = 'grabbing'

      const onWindowMove = (me: MouseEvent) => {
        const curAnchor = pixelToAnchor(me.clientX, me.clientY, hit.handleIndex !== null)
        if (!curAnchor) return

        if (!committedUndo) {
          onCommitHistory()
          committedUndo = true
        }

        const nextPoints = origDrawing.points.map((pt) => ({ ...pt }))

        if (hit.handleIndex !== null) {
          if (origDrawing.type === 'long_pos' || origDrawing.type === 'short_pos') {
            const hi = hit.handleIndex
            if (hi === 0) {
              // Move entry line vertically & left edge horizontally
              nextPoints[0] = { time: curAnchor.time, price: curAnchor.price }
            } else if (hi === 1) {
              // Drag TP price
              nextPoints[1] = { ...nextPoints[1], price: curAnchor.price }
            } else if (hi === 2) {
              // Drag SL price
              nextPoints[2] = { ...nextPoints[2], price: curAnchor.price }
            } else if (hi === 3) {
              // Drag right-edge width
              nextPoints[1] = { ...nextPoints[1], time: curAnchor.time }
              nextPoints[2] = { ...nextPoints[2], time: curAnchor.time }
            }
          } else {
            nextPoints[hit.handleIndex] = curAnchor
          }
        } else {
          // Whole-shape translation
          const dt = curAnchor.time - startAnchor.time
          const dp = curAnchor.price - startAnchor.price
          for (let i = 0; i < nextPoints.length; i++) {
            nextPoints[i] = {
              time: origDrawing.points[i].time + dt,
              price: Math.max(0.000001, origDrawing.points[i].price + dp),
            }
          }
        }

        onUpdateDrawing({ ...origDrawing, points: nextPoints })
      }

      const onWindowUp = () => {
        isEditingDragRef.current = false
        container.style.cursor = ''
        window.removeEventListener('mousemove', onWindowMove)
        window.removeEventListener('mouseup', onWindowUp)
      }

      window.addEventListener('mousemove', onWindowMove)
      window.addEventListener('mouseup', onWindowUp)
    }

    const onDblClickCapture = (e: MouseEvent) => {
      if (activeToolRef.current !== 'cursor') return
      const rect = container.getBoundingClientRect()
      const x = e.clientX - rect.left
      const y = e.clientY - rect.top
      const plotW = Math.max(0, container.clientWidth - 72)
      const plotH = Math.max(0, container.clientHeight - 28)
      const hit = hitTest(x, y, plotW, plotH)
      if (hit && hit.drawing.type === 'text') {
        e.stopPropagation()
        e.preventDefault()
        setTextDraft(hit.drawing.text ?? '')
        setTextModal({
          mode: 'edit',
          x: Math.min(x, plotW - 220),
          y: Math.max(12, y - 16),
          drawingId: hit.drawing.id,
          initialValue: hit.drawing.text ?? '',
        })
      }
    }

    container.addEventListener('mousemove', onMouseMoveHover)
    container.addEventListener('mousedown', onMouseDownCapture, { capture: true })
    container.addEventListener('dblclick', onDblClickCapture, { capture: true })

    return () => {
      container.removeEventListener('mousemove', onMouseMoveHover)
      container.removeEventListener('mousedown', onMouseDownCapture, { capture: true })
      container.removeEventListener('dblclick', onDblClickCapture, { capture: true })
    }
  }, [containerRef, hitTest, onCommitHistory, onUpdateDrawing, pixelToAnchor])

  // Complete a multi-point path or any finished drawing
  const finalizeDrawing = useCallback(
    (type: DrawableType, points: DrawingAnchor[], text?: string) => {
      const style = getDefaultStyleForTool(type)
      const item: DrawingItem = {
        id: `drw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type,
        points,
        ...style,
        text,
      }
      draftPointsRef.current = []
      draftCursorRef.current = null
      onCommitHistory()
      onAddDrawing(item)
      if (!stayRef.current) {
        onResetToCursor()
        setSelectedId(item.id)
      }
      redraw()
    },
    [onAddDrawing, onCommitHistory, onResetToCursor, redraw]
  )

  // Global keyboard shortcuts (Delete/Backspace, Escape, Enter for Path, Ctrl/Cmd+Z)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        onUndo()
        return
      }

      if (e.key === 'Escape') {
        draftPointsRef.current = []
        draftCursorRef.current = null
        setTextModal(null)
        if (activeToolRef.current !== 'cursor') {
          onResetToCursor()
        } else {
          setSelectedId(null)
        }
        redraw()
        return
      }

      if (e.key === 'Enter' && activeToolRef.current === 'path' && draftPointsRef.current.length >= 2) {
        e.preventDefault()
        finalizeDrawing('path', [...draftPointsRef.current])
        return
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIdRef.current) {
        e.preventDefault()
        const idToDelete = selectedIdRef.current
        onCommitHistory()
        onDeleteDrawing(idToDelete)
        setSelectedId(null)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [finalizeDrawing, onCommitHistory, onDeleteDrawing, onResetToCursor, onUndo, redraw])

  // Drawing creation clicks on Canvas (active only when activeTool !== 'cursor')
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const tool = activeToolRef.current
    if (tool === 'cursor') return

    const anchor = pixelToAnchor(e.clientX, e.clientY, true)
    if (!anchor) return

    // 1-point tools
    if (tool === 'hline' || tool === 'hray' || tool === 'vline') {
      finalizeDrawing(tool, [anchor])
      return
    }

    if (tool === 'long_pos' || tool === 'short_pos') {
      const stepSec = TIMEFRAME_SECONDS[timeframeRef.current]
      const endTime = anchor.time + stepSec * 15
      const tpPrice = tool === 'long_pos' ? anchor.price * 1.04 : anchor.price * 0.96
      const slPrice = tool === 'long_pos' ? anchor.price * 0.98 : anchor.price * 1.02
      finalizeDrawing(tool, [
        anchor,
        { time: endTime, price: tpPrice },
        { time: endTime, price: slPrice },
      ])
      return
    }

    if (tool === 'text') {
      const container = containerRef.current
      if (!container) return
      const rect = container.getBoundingClientRect()
      const x = Math.min(e.clientX - rect.left, Math.max(12, container.clientWidth - 290))
      const y = Math.max(12, e.clientY - rect.top - 16)
      setTextDraft('')
      setTextModal({ mode: 'create', x, y, anchor, initialValue: '' })
      return
    }

    // Multi-point path tool
    if (tool === 'path') {
      draftPointsRef.current = [...draftPointsRef.current, anchor]
      draftCursorRef.current = anchor
      redraw()
      return
    }

    // 2-point & 3-point tools
    const requiredPts = tool === 'channel' || tool === 'fib_ext' ? 3 : 2
    const nextPts = [...draftPointsRef.current, anchor]
    if (nextPts.length >= requiredPts) {
      finalizeDrawing(tool, nextPts)
    } else {
      draftPointsRef.current = nextPts
      draftCursorRef.current = anchor
      redraw()
    }
  }

  const handleCanvasDoubleClick = () => {
    if (activeToolRef.current === 'path' && draftPointsRef.current.length >= 2) {
      // Remove duplicate last click point added by dblclick's second mousedown
      const pts = draftPointsRef.current.slice(0, -1)
      if (pts.length >= 2) {
        finalizeDrawing('path', pts)
      }
    }
  }

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activeToolRef.current === 'cursor' || draftPointsRef.current.length === 0) return
    const anchor = pixelToAnchor(e.clientX, e.clientY, true)
    if (!anchor) return
    draftCursorRef.current = anchor
    redraw()
  }

  const submitTextModal = (e: React.FormEvent) => {
    e.preventDefault()
    if (!textModal) return
    const cleaned = textDraft.trim()
    if (textModal.mode === 'create' && textModal.anchor) {
      if (cleaned) {
        finalizeDrawing('text', [textModal.anchor], cleaned)
      }
    } else if (textModal.mode === 'edit' && textModal.drawingId) {
      const existing = drawings.find((d) => d.id === textModal.drawingId)
      if (existing) {
        onCommitHistory()
        onUpdateDrawing({ ...existing, text: cleaned || undefined })
      }
    }
    setTextModal(null)
  }

  const isDrawingMode = activeTool !== 'cursor'

  return (
    <>
      <canvas
        ref={canvasRef}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onDoubleClick={handleCanvasDoubleClick}
        className={`absolute inset-0 z-10 w-full h-full ${
          isDrawingMode ? 'pointer-events-auto cursor-crosshair' : 'pointer-events-none'
        }`}
      />

      {/* TradingView-style Floating Edit Toolbar when a drawing is selected */}
      {selectedDrawing && (
        <div
          data-drawing-ui="true"
          className="absolute top-12 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#1e222d]/95 border border-[#3a4052] shadow-2xl backdrop-blur-xs text-xs"
        >
          {/* 6 Color Swatches */}
          <div className="flex items-center gap-1 pr-2 border-r border-[#2a2e39]">
            {PALETTE_COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                title={`顏色：${c.name}`}
                onClick={() => {
                  onCommitHistory()
                  onUpdateDrawing({ ...selectedDrawing, color: c.hex })
                }}
                className={`w-4 h-4 rounded-full cursor-pointer transition-transform ${
                  selectedDrawing.color === c.hex
                    ? 'ring-2 ring-white scale-110'
                    : 'hover:scale-110'
                }`}
                style={{ backgroundColor: c.hex }}
              />
            ))}
          </div>

          {/* Line Width 1px / 2px / 3px */}
          <div className="flex items-center gap-0.5 pr-2 border-r border-[#2a2e39]">
            {([1, 2, 3] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => {
                  onCommitHistory()
                  onUpdateDrawing({ ...selectedDrawing, lineWidth: w })
                }}
                className={`px-1.5 py-0.5 rounded font-mono-num text-[11px] cursor-pointer ${
                  selectedDrawing.lineWidth === w
                    ? 'bg-[#2962ff] text-white'
                    : 'text-[#848e9c] hover:text-white hover:bg-[#2a2e39]'
                }`}
              >
                {w}px
              </button>
            ))}
          </div>

          {/* Line Style solid / dashed / dotted */}
          <div className="flex items-center gap-0.5 pr-2 border-r border-[#2a2e39]">
            {(
              [
                { id: 'solid', label: '實線' },
                { id: 'dashed', label: '虛線' },
                { id: 'dotted', label: '點線' },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  onCommitHistory()
                  onUpdateDrawing({ ...selectedDrawing, lineStyle: s.id })
                }}
                className={`px-1.5 py-0.5 rounded text-[11px] cursor-pointer ${
                  selectedDrawing.lineStyle === s.id
                    ? 'bg-[#2962ff] text-white'
                    : 'text-[#848e9c] hover:text-white hover:bg-[#2a2e39]'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          {/* Text Label Editor Trigger */}
          <button
            type="button"
            title="新增或修改文字標籤"
            onClick={() => {
              setTextDraft(selectedDrawing.text ?? '')
              setTextModal({
                mode: 'edit',
                x: 180,
                y: 64,
                drawingId: selectedDrawing.id,
                initialValue: selectedDrawing.text ?? '',
              })
            }}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] text-[#d1d4dc] hover:bg-[#2a2e39] cursor-pointer"
          >
            <Pencil className="w-3 h-3" />
            標籤
          </button>

          {/* Lock Toggle */}
          <button
            type="button"
            title={selectedDrawing.locked ? '解鎖圖形' : '鎖定防誤拖'}
            onClick={() => {
              onCommitHistory()
              onUpdateDrawing({ ...selectedDrawing, locked: !selectedDrawing.locked })
            }}
            className={`p-1 rounded cursor-pointer ${
              selectedDrawing.locked
                ? 'bg-[#f5c542]/20 text-[#f5c542]'
                : 'text-[#848e9c] hover:text-white hover:bg-[#2a2e39]'
            }`}
          >
            {selectedDrawing.locked ? (
              <Lock className="w-3.5 h-3.5" />
            ) : (
              <LockOpen className="w-3.5 h-3.5" />
            )}
          </button>

          {/* Delete Single Drawing */}
          <button
            type="button"
            title="刪除此圖形 (Delete)"
            onClick={() => {
              onCommitHistory()
              onDeleteDrawing(selectedDrawing.id)
              setSelectedId(null)
            }}
            className="p-1 rounded text-[#ef5350] hover:bg-[#ef5350]/15 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Inline Text Note / Label Input Popover */}
      {textModal && (
        <form
          data-drawing-ui="true"
          onSubmit={submitTextModal}
          style={{ left: `${textModal.x}px`, top: `${textModal.y}px` }}
          className="absolute z-50 flex items-center gap-1.5 p-2 rounded-lg bg-[#1e222d] border border-[#2962ff] shadow-2xl"
        >
          <input
            type="text"
            value={textDraft}
            onChange={(e) => setTextDraft(e.target.value)}
            placeholder="輸入文字備註或標籤..."
            autoFocus
            className="w-44 bg-[#131722] border border-[#2a2e39] focus:border-[#26a69a] focus:outline-none rounded px-2 py-1 text-xs text-white placeholder:text-[#848e9c]"
          />
          <button
            type="submit"
            className="px-2 py-1 rounded bg-[#26a69a] hover:bg-[#2bbbad] text-white text-xs font-medium cursor-pointer"
          >
            確定
          </button>
          <button
            type="button"
            onClick={() => setTextModal(null)}
            className="px-1.5 py-1 rounded bg-[#2a2e39] text-[#848e9c] hover:text-white text-xs cursor-pointer"
          >
            取消
          </button>
        </form>
      )}
    </>
  )
}
