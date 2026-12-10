import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react'
import {
  createChart,
  CrosshairMode,
  LineStyle,
  PriceScaleMode,
} from 'lightweight-charts'
import type {
  AutoscaleInfo,
  IChartApi,
  IPriceLine,
  ISeriesApi,
  Logical,
  SeriesMarker,
  TickMarkType,
  Time,
  UTCTimestamp,
} from 'lightweight-charts'
import { Loader2 } from 'lucide-react'
import type {
  Candle,
  DrawingItem,
  DrawingTool,
  IndicatorToggles,
  PaperPosition,
  PaperTradeRecord,
  ResonanceResult,
  Timeframe,
} from '../types'
import {
  formatPrice,
  formatTaipeiDate,
  formatTaipeiYearMonth,
  formatVolume,
  getPrecisionForPrice,
} from '../utils/indicators'
import { DrawingCanvasOverlay, DrawingToolbar } from './DrawingOverlay'

export interface ChartPanelHandle {
  updateLiveCandle: (bar: Candle) => void
  captureScreenshot: () => void
}

interface ChartPanelProps {
  symbol: string
  timeframe: Timeframe
  candles: Candle[]
  analysis: ResonanceResult | null
  toggles: IndicatorToggles
  drawings: DrawingItem[]
  activePaperPosition?: PaperPosition | null
  paperTrades?: PaperTradeRecord[]
  loading: boolean
  dataError?: string | null
  lastRealDataAt?: string | null
  onRetryConnection?: () => void
  loadingMoreHistory: boolean
  hasMoreHistory: boolean
  canUndo: boolean
  onLoadMoreHistory: () => void
  onCommitHistory: () => void
  onAddDrawing: (item: DrawingItem) => void
  onUpdateDrawing: (item: DrawingItem) => void
  onDeleteDrawing: (id: string) => void
  onClearDrawings: () => void
  onUndo: () => void
}

interface HudSnapshot {
  open: number
  high: number
  low: number
  close: number
  volume: number
  volMult: number | null
  ema20: number | null
  ema50: number | null
  ema200: number | null
  bbUpper: number | null
  bbMiddle: number | null
  bbLower: number | null
  bbPercentB: number | null
  bbSqueeze: boolean
  rsi: number | null
  macd: number | null
  macdSignal: number | null
}

function formatTaipeiTickMark(time: Time, tickMarkType: TickMarkType): string {
  if (typeof time !== 'number') return ''
  const d = new Date((time + 8 * 3600) * 1000)
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  const hh = String(d.getUTCHours()).padStart(2, '0')
  const mm = String(d.getUTCMinutes()).padStart(2, '0')

  switch (tickMarkType) {
    case 0: // Year
      return `${y}`
    case 1: // Month
      return `${y}-${m}`
    case 2: // DayOfMonth
      return `${m}-${day}`
    default: // Time / TimeWithSeconds
      return `${hh}:${mm}`
  }
}

export const ChartPanel = forwardRef<ChartPanelHandle, ChartPanelProps>(function ChartPanel(
  {
    symbol,
    timeframe,
    candles,
    analysis,
    toggles,
    drawings,
    activePaperPosition = null,
    paperTrades = [],
    loading,
    dataError = null,
    lastRealDataAt = null,
    onRetryConnection,
    loadingMoreHistory,
    hasMoreHistory,
    canUndo,
    onLoadMoreHistory,
    onCommitHistory,
    onAddDrawing,
    onUpdateDrawing,
    onDeleteDrawing,
    onClearDrawings,
    onUndo,
  },
  ref
) {
  const captureAreaRef = useRef<HTMLDivElement | null>(null)
  const mainContainerRef = useRef<HTMLDivElement | null>(null)
  const rsiContainerRef = useRef<HTMLDivElement | null>(null)
  const macdContainerRef = useRef<HTMLDivElement | null>(null)

  const mainChartRef = useRef<IChartApi | null>(null)
  const rsiChartRef = useRef<IChartApi | null>(null)
  const macdChartRef = useRef<IChartApi | null>(null)

  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const volSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null)
  const volSmaSeriesRef = useRef<ISeriesApi<'Line'> | null>(null)
  const ema20SeriesRef = useRef<ISeriesApi<'Line'> | null>(null)
  const ema50SeriesRef = useRef<ISeriesApi<'Line'> | null>(null)
  const ema200SeriesRef = useRef<ISeriesApi<'Line'> | null>(null)
  const bbUpperSeriesRef = useRef<ISeriesApi<'Line'> | null>(null)
  const bbMiddleSeriesRef = useRef<ISeriesApi<'Line'> | null>(null)
  const bbLowerSeriesRef = useRef<ISeriesApi<'Line'> | null>(null)

  const rsiSeriesRef = useRef<ISeriesApi<'Line'> | null>(null)
  const macdLineRef = useRef<ISeriesApi<'Line'> | null>(null)
  const macdSignalRef = useRef<ISeriesApi<'Line'> | null>(null)
  const macdHistRef = useRef<ISeriesApi<'Histogram'> | null>(null)

  const priceLinesRef = useRef<IPriceLine[]>([])
  const paperLinesRef = useRef<IPriceLine[]>([])
  const rsiValueMapRef = useRef<Map<number, number>>(new Map())
  const macdValueMapRef = useRef<Map<number, number>>(new Map())
  const candlesMapRef = useRef<Map<number, Candle>>(new Map())

  // Latest-value refs to prevent stale React closures in chart listeners
  const barsRef = useRef<Candle[]>(candles)
  const analysisRef = useRef<ResonanceResult | null>(analysis)
  const symbolRef = useRef<string>(symbol)
  const timeframeRef = useRef<Timeframe>(timeframe)
  const hasMoreHistoryRef = useRef<boolean>(hasMoreHistory)
  const loadingMoreRef = useRef<boolean>(loadingMoreHistory)
  const onLoadMoreRef = useRef<() => void>(onLoadMoreHistory)
  const ignoreNextPaginationRef = useRef<boolean>(false)
  const paginationDebounceRef = useRef<number | null>(null)
  const isSyncingRef = useRef<boolean>(false)
  const isHoveringRef = useRef<boolean>(false)
  const lastBarTimeRef = useRef<number>(0)
  const prevFeedKeyRef = useRef<string>('')
  const prevBarCountRef = useRef<number>(0)
  const prevOldestTimeRef = useRef<number>(0)

  const [activeTool, setActiveTool] = useState<DrawingTool>('cursor')
  const [magnetEnabled, setMagnetEnabled] = useState<boolean>(true)
  const [stayInDrawingMode, setStayInDrawingMode] = useState<boolean>(false)
  const [hideDrawings, setHideDrawings] = useState<boolean>(false)
  const [isLogScale, setIsLogScale] = useState<boolean>(false)
  const [hud, setHud] = useState<HudSnapshot | null>(null)

  barsRef.current = candles
  analysisRef.current = analysis
  symbolRef.current = symbol
  timeframeRef.current = timeframe
  hasMoreHistoryRef.current = hasMoreHistory
  loadingMoreRef.current = loadingMoreHistory
  onLoadMoreRef.current = onLoadMoreHistory

  // Composite all visible <canvas> layers inside the chart area into a downloadable PNG
  const captureScreenshot = useCallback(() => {
    const root = captureAreaRef.current
    if (!root) return
    const rect = root.getBoundingClientRect()
    const dpr = window.devicePixelRatio || 1
    const out = document.createElement('canvas')
    out.width = Math.round(rect.width * dpr)
    out.height = Math.round(rect.height * dpr)
    const ctx = out.getContext('2d')
    if (!ctx) return

    ctx.fillStyle = '#131722'
    ctx.fillRect(0, 0, out.width, out.height)

    const canvases = root.querySelectorAll('canvas')
    canvases.forEach((c) => {
      const cRect = c.getBoundingClientRect()
      if (cRect.width <= 0 || cRect.height <= 0) return
      const dx = (cRect.left - rect.left) * dpr
      const dy = (cRect.top - rect.top) * dpr
      const dw = cRect.width * dpr
      const dh = cRect.height * dpr
      try {
        ctx.drawImage(c, dx, dy, dw, dh)
      } catch {
        // Skip tainted canvas if any
      }
    })

    const link = document.createElement('a')
    link.download = `${symbolRef.current}_${timeframeRef.current}_warroom.png`
    link.href = out.toDataURL('image/png')
    link.click()
  }, [])

  // Zero-jank imperative live bar update (guards against backwards timestamp crash)
  useImperativeHandle(
    ref,
    () => ({
      updateLiveCandle(bar: Candle) {
        if (bar.time < lastBarTimeRef.current) return
        lastBarTimeRef.current = bar.time
        candlesMapRef.current.set(bar.time, bar)

        const ts = bar.time as UTCTimestamp
        try {
          candleSeriesRef.current?.update({
            time: ts,
            open: bar.open,
            high: bar.high,
            low: bar.low,
            close: bar.close,
          })
          volSeriesRef.current?.update({
            time: ts,
            value: bar.volume,
            color:
              bar.close >= bar.open
                ? 'rgba(38, 166, 154, 0.48)'
                : 'rgba(239, 83, 80, 0.48)',
          })
        } catch {
          // Ignore transient out-of-order ticks during feed switches
        }

        if (!isHoveringRef.current) {
          const curA = analysisRef.current
          setHud((prev) => ({
            open: bar.open,
            high: bar.high,
            low: bar.low,
            close: bar.close,
            volume: bar.volume,
            volMult: curA?.volMultiple ?? prev?.volMult ?? null,
            ema20: curA?.ema20 ?? prev?.ema20 ?? null,
            ema50: curA?.ema50 ?? prev?.ema50 ?? null,
            ema200: curA?.ema200 ?? prev?.ema200 ?? null,
            bbUpper: curA?.bbLatest?.upper ?? prev?.bbUpper ?? null,
            bbMiddle: curA?.bbLatest?.middle ?? prev?.bbMiddle ?? null,
            bbLower: curA?.bbLatest?.lower ?? prev?.bbLower ?? null,
            bbPercentB: curA?.bbLatest?.percentB ?? prev?.bbPercentB ?? null,
            bbSqueeze: curA?.bbSqueeze ?? prev?.bbSqueeze ?? false,
            rsi: curA?.rsi14 ?? prev?.rsi ?? null,
            macd: curA?.macdLatest?.macd ?? prev?.macd ?? null,
            macdSignal: curA?.macdLatest?.signal ?? prev?.macdSignal ?? null,
          }))
        }
      },
      captureScreenshot,
    }),
    [captureScreenshot]
  )

  // Shared chart options factory
  const createBaseChartOptions = useCallback(
    (width: number, height: number, showTimeAxis: boolean) => ({
      width,
      height,
      layout: {
        background: { color: '#131722' },
        textColor: '#848e9c',
        fontFamily: "'JetBrains Mono', 'Inter', sans-serif",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: 'rgba(42, 46, 57, 0.45)' },
        horzLines: { color: 'rgba(42, 46, 57, 0.45)' },
      },
      localization: {
        timeFormatter: (time: Time) =>
          typeof time === 'number' ? formatTaipeiDate(time, true) : '',
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: '#505666',
          width: 1 as const,
          style: LineStyle.Dashed,
          labelBackgroundColor: '#2a2e39',
        },
        horzLine: {
          color: '#505666',
          width: 1 as const,
          style: LineStyle.Dashed,
          labelBackgroundColor: '#2a2e39',
        },
      },
      rightPriceScale: {
        borderColor: '#2a2e39',
        minimumWidth: 72,
      },
      timeScale: {
        borderColor: '#2a2e39',
        visible: showTimeAxis,
        timeVisible: true,
        secondsVisible: false,
        tickMarkFormatter: formatTaipeiTickMark,
      },
      handleScroll: true,
      handleScale: true,
    }),
    []
  )

  // 1. Mount Main Candlestick + Named 'vol' Scale Chart once
  useEffect(() => {
    const el = mainContainerRef.current
    if (!el) return

    const mainChart = createChart(el, createBaseChartOptions(el.clientWidth, el.clientHeight, true))

    mainChart.priceScale('right').applyOptions({
      scaleMargins: { top: 0.08, bottom: 0.24 },
      minimumWidth: 72,
    })

    // Strictly lightweight-charts@4.2.0 v4 APIs
    const candleSeries = mainChart.addCandlestickSeries({
      upColor: '#26a69a',
      downColor: '#ef5350',
      borderVisible: false,
      wickUpColor: '#26a69a',
      wickDownColor: '#ef5350',
      autoscaleInfoProvider: (original: () => AutoscaleInfo | null): AutoscaleInfo | null => {
        const info = original()
        if (!info) return null
        return {
          ...info,
          priceRange: {
            minValue: Math.max(0, info.priceRange.minValue),
            maxValue: info.priceRange.maxValue,
          },
        }
      },
    })

    const volSeries = mainChart.addHistogramSeries({
      priceScaleId: 'vol',
      priceFormat: { type: 'volume' },
      priceLineVisible: false,
      lastValueVisible: false,
    })

    const volSmaSeries = mainChart.addLineSeries({
      priceScaleId: 'vol',
      priceFormat: { type: 'volume' },
      color: '#f5c542',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    })

    // Named 'vol' price scale for bottom 20% height (strictly v4 rule)
    mainChart.priceScale('vol').applyOptions({
      scaleMargins: { top: 0.8, bottom: 0 },
      visible: false,
    })

    const ema20Series = mainChart.addLineSeries({
      color: '#f5c542',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    })
    const ema50Series = mainChart.addLineSeries({
      color: '#2962ff',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    })
    const ema200Series = mainChart.addLineSeries({
      color: '#ab47bc',
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    })

    const bbUpperSeries = mainChart.addLineSeries({
      color: 'rgba(34, 211, 238, 0.78)',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    })
    const bbMiddleSeries = mainChart.addLineSeries({
      color: 'rgba(148, 163, 184, 0.55)',
      lineWidth: 1,
      lineStyle: LineStyle.Dotted,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    })
    const bbLowerSeries = mainChart.addLineSeries({
      color: 'rgba(34, 211, 238, 0.78)',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    })

    mainChartRef.current = mainChart
    candleSeriesRef.current = candleSeries
    volSeriesRef.current = volSeries
    volSmaSeriesRef.current = volSmaSeries
    ema20SeriesRef.current = ema20Series
    ema50SeriesRef.current = ema50Series
    ema200SeriesRef.current = ema200Series
    bbUpperSeriesRef.current = bbUpperSeries
    bbMiddleSeriesRef.current = bbMiddleSeries
    bbLowerSeriesRef.current = bbLowerSeries

    // Sync timeScale to sub-charts + trigger left-drag infinite history backfill
    mainChart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
      if (!range) return

      if (!isSyncingRef.current) {
        isSyncingRef.current = true
        try {
          rsiChartRef.current?.timeScale().setVisibleLogicalRange(range)
          macdChartRef.current?.timeScale().setVisibleLogicalRange(range)
        } finally {
          isSyncingRef.current = false
        }
      }

      if (
        range.from < 15 &&
        hasMoreHistoryRef.current &&
        !loadingMoreRef.current &&
        !ignoreNextPaginationRef.current &&
        barsRef.current.length > 0
      ) {
        if (paginationDebounceRef.current !== null) {
          window.clearTimeout(paginationDebounceRef.current)
        }
        paginationDebounceRef.current = window.setTimeout(() => {
          paginationDebounceRef.current = null
          if (
            hasMoreHistoryRef.current &&
            !loadingMoreRef.current &&
            !ignoreNextPaginationRef.current
          ) {
            onLoadMoreRef.current()
          }
        }, 500)
      }
    })

    // Main crosshair move -> update HUD & sync sub-charts with actual RSI/MACD values
    mainChart.subscribeCrosshairMove((param) => {
      if (!param.time || typeof param.time !== 'number') {
        isHoveringRef.current = false
        rsiChartRef.current?.clearCrosshairPosition()
        macdChartRef.current?.clearCrosshairPosition()

        const list = barsRef.current
        const latest = list[list.length - 1]
        const curA = analysisRef.current
        if (latest) {
          setHud({
            open: latest.open,
            high: latest.high,
            low: latest.low,
            close: latest.close,
            volume: latest.volume,
            volMult: curA?.volMultiple ?? null,
            ema20: curA?.ema20 ?? null,
            ema50: curA?.ema50 ?? null,
            ema200: curA?.ema200 ?? null,
            bbUpper: curA?.bbLatest?.upper ?? null,
            bbMiddle: curA?.bbLatest?.middle ?? null,
            bbLower: curA?.bbLatest?.lower ?? null,
            bbPercentB: curA?.bbLatest?.percentB ?? null,
            bbSqueeze: curA?.bbSqueeze ?? false,
            rsi: curA?.rsi14 ?? null,
            macd: curA?.macdLatest?.macd ?? null,
            macdSignal: curA?.macdLatest?.signal ?? null,
          })
        }
        return
      }

      isHoveringRef.current = true
      const bar = candlesMapRef.current.get(param.time)
      const meta = analysisRef.current?.hudMap.get(param.time)

      if (bar) {
        setHud({
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume,
          volMult: meta?.volMult ?? null,
          ema20: meta?.ema20 ?? null,
          ema50: meta?.ema50 ?? null,
          ema200: meta?.ema200 ?? null,
          bbUpper: meta?.bbUpper ?? null,
          bbMiddle: meta?.bbMiddle ?? null,
          bbLower: meta?.bbLower ?? null,
          bbPercentB: meta?.bbPercentB ?? null,
          bbSqueeze: Boolean(meta?.bbSqueeze),
          rsi: meta?.rsi ?? null,
          macd: meta?.macd ?? null,
          macdSignal: meta?.macdSignal ?? null,
        })
      }

      // Precision sub-chart crosshair sync using real indicator values
      const rsiVal = rsiValueMapRef.current.get(param.time)
      if (rsiVal !== undefined && Number.isFinite(rsiVal) && rsiSeriesRef.current) {
        rsiChartRef.current?.setCrosshairPosition(rsiVal, param.time as Time, rsiSeriesRef.current)
      } else {
        rsiChartRef.current?.clearCrosshairPosition()
      }

      const macdVal = macdValueMapRef.current.get(param.time)
      if (macdVal !== undefined && Number.isFinite(macdVal) && macdLineRef.current) {
        macdChartRef.current?.setCrosshairPosition(macdVal, param.time as Time, macdLineRef.current)
      } else {
        macdChartRef.current?.clearCrosshairPosition()
      }
    })

    const ro = new ResizeObserver(() => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        mainChart.resize(el.clientWidth, el.clientHeight)
      }
    })
    ro.observe(el)

    return () => {
      if (paginationDebounceRef.current !== null) {
        window.clearTimeout(paginationDebounceRef.current)
      }
      ro.disconnect()
      mainChart.remove()
      mainChartRef.current = null
      candleSeriesRef.current = null
      volSeriesRef.current = null
      volSmaSeriesRef.current = null
      ema20SeriesRef.current = null
      ema50SeriesRef.current = null
      ema200SeriesRef.current = null
      bbUpperSeriesRef.current = null
      bbMiddleSeriesRef.current = null
      bbLowerSeriesRef.current = null
      priceLinesRef.current = []
      paperLinesRef.current = []
    }
  }, [createBaseChartOptions])

  // Update main timeAxis visibility depending on whether sub-charts are open
  useEffect(() => {
    mainChartRef.current?.timeScale().applyOptions({
      visible: !toggles.rsi && !toggles.macd,
    })
  }, [toggles.rsi, toggles.macd])

  // 2. Mount/unmount RSI(14) sub-chart dynamically
  useEffect(() => {
    if (!toggles.rsi) return
    const el = rsiContainerRef.current
    if (!el) return

    const rsiChart = createChart(
      el,
      createBaseChartOptions(el.clientWidth, el.clientHeight, !toggles.macd)
    )
    const rsiSeries = rsiChart.addLineSeries({
      color: '#ab47bc',
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: true,
    })

    rsiSeries.createPriceLine({
      price: 70,
      color: 'rgba(239, 83, 80, 0.5)',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: '70',
    })
    rsiSeries.createPriceLine({
      price: 30,
      color: 'rgba(38, 166, 154, 0.5)',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: '30',
    })

    rsiChartRef.current = rsiChart
    rsiSeriesRef.current = rsiSeries

    if (analysisRef.current) {
      rsiSeries.setData(
        analysisRef.current.rsiSeries.map((p) => ({
          time: p.time as UTCTimestamp,
          value: p.value,
        }))
      )
    }

    const curRange = mainChartRef.current?.timeScale().getVisibleLogicalRange()
    if (curRange) {
      rsiChart.timeScale().setVisibleLogicalRange(curRange)
    }

    rsiChart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
      if (isSyncingRef.current || !range) return
      isSyncingRef.current = true
      try {
        mainChartRef.current?.timeScale().setVisibleLogicalRange(range)
        macdChartRef.current?.timeScale().setVisibleLogicalRange(range)
      } finally {
        isSyncingRef.current = false
      }
    })

    const ro = new ResizeObserver(() => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        rsiChart.resize(el.clientWidth, el.clientHeight)
      }
    })
    ro.observe(el)

    return () => {
      ro.disconnect()
      rsiChart.remove()
      rsiChartRef.current = null
      rsiSeriesRef.current = null
    }
  }, [toggles.rsi, toggles.macd, createBaseChartOptions])

  // 3. Mount/unmount MACD(12,26,9) sub-chart dynamically
  useEffect(() => {
    if (!toggles.macd) return
    const el = macdContainerRef.current
    if (!el) return

    const macdChart = createChart(
      el,
      createBaseChartOptions(el.clientWidth, el.clientHeight, true)
    )
    const histSeries = macdChart.addHistogramSeries({
      priceLineVisible: false,
      lastValueVisible: false,
    })
    const macdLine = macdChart.addLineSeries({
      color: '#2962ff',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: true,
    })
    const signalLine = macdChart.addLineSeries({
      color: '#f59e0b',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: true,
    })

    macdChartRef.current = macdChart
    macdHistRef.current = histSeries
    macdLineRef.current = macdLine
    macdSignalRef.current = signalLine

    if (analysisRef.current) {
      const m = analysisRef.current.macdSeries
      histSeries.setData(
        m.map((p) => ({
          time: p.time as UTCTimestamp,
          value: p.histogram,
          color: p.histogram >= 0 ? 'rgba(38, 166, 154, 0.65)' : 'rgba(239, 83, 80, 0.65)',
        }))
      )
      macdLine.setData(m.map((p) => ({ time: p.time as UTCTimestamp, value: p.macd })))
      signalLine.setData(m.map((p) => ({ time: p.time as UTCTimestamp, value: p.signal })))
    }

    const curRange = mainChartRef.current?.timeScale().getVisibleLogicalRange()
    if (curRange) {
      macdChart.timeScale().setVisibleLogicalRange(curRange)
    }

    macdChart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
      if (isSyncingRef.current || !range) return
      isSyncingRef.current = true
      try {
        mainChartRef.current?.timeScale().setVisibleLogicalRange(range)
        rsiChartRef.current?.timeScale().setVisibleLogicalRange(range)
      } finally {
        isSyncingRef.current = false
      }
    })

    const ro = new ResizeObserver(() => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        macdChart.resize(el.clientWidth, el.clientHeight)
      }
    })
    ro.observe(el)

    return () => {
      ro.disconnect()
      macdChart.remove()
      macdChartRef.current = null
      macdHistRef.current = null
      macdLineRef.current = null
      macdSignalRef.current = null
    }
  }, [toggles.macd, createBaseChartOptions])

  // Apply Log / Normal PriceScale mode
  useEffect(() => {
    mainChartRef.current?.priceScale('right').applyOptions({
      mode: isLogScale ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
    })
  }, [isLogScale])

  // 4. Sync candle data + dynamic priceFormat + preserve viewport on history prepend
  useEffect(() => {
    const candleSeries = candleSeriesRef.current
    const volSeries = volSeriesRef.current
    const mainChart = mainChartRef.current
    if (!candleSeries || !volSeries || !mainChart || candles.length === 0) return

    const feedKey = `${symbol}__${timeframe}`
    const isSameFeed = prevFeedKeyRef.current === feedKey
    const newOldest = candles[0].time
    const isPrepend = isSameFeed && prevOldestTimeRef.current > 0 && newOldest < prevOldestTimeRef.current
    const addedCount = isPrepend ? candles.length - prevBarCountRef.current : 0
    const savedRange = isPrepend ? mainChart.timeScale().getVisibleLogicalRange() : null

    const latestPrice = candles[candles.length - 1].close
    const precision = getPrecisionForPrice(latestPrice)
    const minMove = Number((1 / Math.pow(10, precision)).toFixed(precision))
    const priceFormat = { type: 'price' as const, precision, minMove }

    candleSeries.applyOptions({ priceFormat })
    ema20SeriesRef.current?.applyOptions({ priceFormat })
    ema50SeriesRef.current?.applyOptions({ priceFormat })
    ema200SeriesRef.current?.applyOptions({ priceFormat })
    bbUpperSeriesRef.current?.applyOptions({ priceFormat })
    bbMiddleSeriesRef.current?.applyOptions({ priceFormat })
    bbLowerSeriesRef.current?.applyOptions({ priceFormat })

    candlesMapRef.current.clear()
    for (const c of candles) candlesMapRef.current.set(c.time, c)
    lastBarTimeRef.current = candles[candles.length - 1].time

    candleSeries.setData(
      candles.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    )

    volSeries.setData(
      candles.map((c) => ({
        time: c.time as UTCTimestamp,
        value: c.volume,
        color:
          c.close >= c.open
            ? 'rgba(38, 166, 154, 0.48)'
            : 'rgba(239, 83, 80, 0.48)',
      }))
    )

    try {
      if (isPrepend && savedRange && addedCount > 0) {
        mainChart.timeScale().setVisibleLogicalRange({
          from: (savedRange.from + addedCount) as Logical,
          to: (savedRange.to + addedCount) as Logical,
        })
      } else if (!isSameFeed) {
        const total = candles.length
        if (total > 20) {
          mainChart.timeScale().setVisibleLogicalRange({
            from: Math.max(0, total - 110) as Logical,
            to: (total + 6) as Logical,
          })
        } else {
          mainChart.timeScale().fitContent()
        }
      }
    } catch {
      // Ignore transient range errors during rapid symbol switches
    }

    prevFeedKeyRef.current = feedKey
    prevBarCountRef.current = candles.length
    prevOldestTimeRef.current = newOldest
  }, [candles, symbol, timeframe])

  // 5. Sync indicator series, PriceLines, sorted Markers, and Sub-charts
  useEffect(() => {
    const candleSeries = candleSeriesRef.current
    if (!candleSeries || !analysis) return

    // EMA lines
    ema20SeriesRef.current?.applyOptions({ visible: toggles.ema })
    ema50SeriesRef.current?.applyOptions({ visible: toggles.ema })
    ema200SeriesRef.current?.applyOptions({ visible: toggles.ema })

    ema20SeriesRef.current?.setData(
      analysis.ema20Series.map((p) => ({ time: p.time as UTCTimestamp, value: p.value }))
    )
    ema50SeriesRef.current?.setData(
      analysis.ema50Series.map((p) => ({ time: p.time as UTCTimestamp, value: p.value }))
    )
    ema200SeriesRef.current?.setData(
      analysis.ema200Series.map((p) => ({ time: p.time as UTCTimestamp, value: p.value }))
    )

    // Bollinger Bands (20, 2)
    bbUpperSeriesRef.current?.applyOptions({ visible: toggles.bb })
    bbMiddleSeriesRef.current?.applyOptions({ visible: toggles.bb })
    bbLowerSeriesRef.current?.applyOptions({ visible: toggles.bb })

    bbUpperSeriesRef.current?.setData(
      analysis.bbSeries.map((b) => ({ time: b.time as UTCTimestamp, value: b.upper }))
    )
    bbMiddleSeriesRef.current?.setData(
      analysis.bbSeries.map((b) => ({ time: b.time as UTCTimestamp, value: b.middle }))
    )
    bbLowerSeriesRef.current?.setData(
      analysis.bbSeries.map((b) => ({ time: b.time as UTCTimestamp, value: b.lower }))
    )

    // Volume MA20
    volSmaSeriesRef.current?.setData(
      analysis.volSma20Series.map((p) => ({ time: p.time as UTCTimestamp, value: p.value }))
    )

    // RSI & MACD lookup maps + series data
    rsiValueMapRef.current.clear()
    for (const p of analysis.rsiSeries) rsiValueMapRef.current.set(p.time, p.value)
    rsiSeriesRef.current?.setData(
      analysis.rsiSeries.map((p) => ({ time: p.time as UTCTimestamp, value: p.value }))
    )

    macdValueMapRef.current.clear()
    for (const p of analysis.macdSeries) macdValueMapRef.current.set(p.time, p.macd)
    if (macdHistRef.current && macdLineRef.current && macdSignalRef.current) {
      macdHistRef.current.setData(
        analysis.macdSeries.map((p) => ({
          time: p.time as UTCTimestamp,
          value: p.histogram,
          color: p.histogram >= 0 ? 'rgba(38, 166, 154, 0.65)' : 'rgba(239, 83, 80, 0.65)',
        }))
      )
      macdLineRef.current.setData(
        analysis.macdSeries.map((p) => ({ time: p.time as UTCTimestamp, value: p.macd }))
      )
      macdSignalRef.current.setData(
        analysis.macdSeries.map((p) => ({ time: p.time as UTCTimestamp, value: p.signal }))
      )
    }

    // Volume spike + Wyckoff markers (strictly ascending sort by time)
    const markers: SeriesMarker<Time>[] = analysis.volumeSpikes.map((spike) => ({
      time: spike.time as UTCTimestamp,
      position: spike.isBullish ? 'belowBar' : 'aboveBar',
      color: spike.isBullish ? '#26a69a' : '#ef5350',
      shape: spike.isBullish ? 'arrowUp' : 'arrowDown',
      text: `${spike.multiple.toFixed(1)}x 爆量`,
    }))

    if (analysis.wyckoff) {
      markers.push({
        time: analysis.wyckoff.time as UTCTimestamp,
        position: analysis.wyckoff.type === 'spring' ? 'belowBar' : 'aboveBar',
        color: analysis.wyckoff.type === 'spring' ? '#f5c542' : '#ff7043',
        shape: 'circle',
        text: analysis.wyckoff.type === 'spring' ? 'Spring' : 'UTAD',
      })
    }

    // Merge current symbol's paper trade entry/exit markers (within loaded bar range)
    const minBarTime = barsRef.current[0]?.time ?? 0
    for (const tr of paperTrades) {
      if (tr.symbol !== symbol) continue
      if (tr.openedBarTime >= minBarTime) {
        markers.push({
          time: tr.openedBarTime as UTCTimestamp,
          position: tr.side === 'long' ? 'belowBar' : 'aboveBar',
          color: '#3b82f6',
          shape: tr.side === 'long' ? 'arrowUp' : 'arrowDown',
          text: tr.side === 'long' ? '模擬多' : '模擬空',
        })
      }
      if (tr.closedBarTime >= minBarTime) {
        markers.push({
          time: tr.closedBarTime as UTCTimestamp,
          position: tr.side === 'long' ? 'aboveBar' : 'belowBar',
          color: tr.netPnl >= 0 ? '#26a69a' : '#ef5350',
          shape: 'circle',
          text: tr.closeReason === '觸及止盈' ? 'TP' : tr.closeReason === '觸及止損' ? 'SL' : '平倉',
        })
      }
    }
    if (activePaperPosition && activePaperPosition.symbol === symbol && activePaperPosition.openedBarTime >= minBarTime) {
      markers.push({
        time: activePaperPosition.openedBarTime as UTCTimestamp,
        position: activePaperPosition.side === 'long' ? 'belowBar' : 'aboveBar',
        color: '#3b82f6',
        shape: activePaperPosition.side === 'long' ? 'arrowUp' : 'arrowDown',
        text: activePaperPosition.side === 'long' ? 'LONG' : 'SHORT',
      })
    }

    markers.sort((a, b) => Number(a.time) - Number(b.time))
    candleSeries.setMarkers(markers)

    // Clear all previous PriceLines before redrawing
    for (const pl of priceLinesRef.current) {
      try {
        candleSeries.removePriceLine(pl)
      } catch {
        // Ignore already removed lines
      }
    }
    priceLinesRef.current = []

    const tfLabel = timeframe.toUpperCase()

    // Auto FVG PriceLines (latest 2 unmitigated FVGs)
    if (toggles.fvg) {
      for (const fvg of analysis.activeFvgs) {
        const isBull = fvg.type === 'bullish'
        const color = isBull ? '#26a69a' : '#ef5350'
        const tag = isBull ? '看漲' : '看跌'
        priceLinesRef.current.push(
          candleSeries.createPriceLine({
            price: fvg.top,
            color,
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: `${tfLabel} ${tag} FVG 上緣`,
          }),
          candleSeries.createPriceLine({
            price: fvg.bottom,
            color,
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: `${tfLabel} ${tag} FVG 下緣`,
          })
        )
      }
    }

    // Fib 0.618 PriceLine
    if (toggles.fib && analysis.fib) {
      priceLinesRef.current.push(
        candleSeries.createPriceLine({
          price: analysis.fib.level618,
          color: '#f59e0b',
          lineWidth: 2,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: `Fib 0.618 (${analysis.fib.direction === 'up' ? '回踩支撐' : '反彈壓力'})`,
        })
      )
    }

    // Sync HUD when not hovering
    const latest = barsRef.current[barsRef.current.length - 1]
    if (latest && !isHoveringRef.current) {
      setHud({
        open: latest.open,
        high: latest.high,
        low: latest.low,
        close: latest.close,
        volume: latest.volume,
        volMult: analysis.volMultiple,
        ema20: analysis.ema20,
        ema50: analysis.ema50,
        ema200: analysis.ema200,
        bbUpper: analysis.bbLatest?.upper ?? null,
        bbMiddle: analysis.bbLatest?.middle ?? null,
        bbLower: analysis.bbLatest?.lower ?? null,
        bbPercentB: analysis.bbLatest?.percentB ?? null,
        bbSqueeze: analysis.bbSqueeze,
        rsi: analysis.rsi14,
        macd: analysis.macdLatest?.macd ?? null,
        macdSignal: analysis.macdLatest?.signal ?? null,
      })
    }
  }, [analysis, toggles.ema, toggles.bb, toggles.fvg, toggles.fib, timeframe, symbol, paperTrades, activePaperPosition])

  // 6. Dedicated 3-line Paper Position overlay (Entry / TP / SL) strictly isolated in paperLinesRef
  useEffect(() => {
    const candleSeries = candleSeriesRef.current
    if (!candleSeries) return

    for (const pl of paperLinesRef.current) {
      try {
        candleSeries.removePriceLine(pl)
      } catch {
        // Ignore already removed lines
      }
    }
    paperLinesRef.current = []

    if (!activePaperPosition || activePaperPosition.symbol !== symbol) return

    const entryLine = candleSeries.createPriceLine({
      price: activePaperPosition.entryPrice,
      color: '#3b82f6',
      lineWidth: 2,
      lineStyle: LineStyle.Solid,
      axisLabelVisible: true,
      title: activePaperPosition.side === 'long' ? 'LONG 入場' : 'SHORT 入場',
    })
    const tpLine = candleSeries.createPriceLine({
      price: activePaperPosition.takeProfit,
      color: '#26a69a',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: '模擬 TP',
    })
    const slLine = candleSeries.createPriceLine({
      price: activePaperPosition.stopLoss,
      color: '#ef5350',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: '模擬 SL',
    })
    paperLinesRef.current.push(entryLine, tpLine, slLine)
  }, [activePaperPosition, symbol])

  // Bottom bar range presets
  const applyBarRange = (count: number | 'ALL') => {
    const chart = mainChartRef.current
    const total = barsRef.current.length
    if (!chart || total === 0) return

    if (count === 'ALL') {
      ignoreNextPaginationRef.current = true
      chart.timeScale().fitContent()
      window.setTimeout(() => {
        ignoreNextPaginationRef.current = false
      }, 900)
      return
    }

    chart.timeScale().setVisibleLogicalRange({
      from: Math.max(0, total - count) as Logical,
      to: (total + 5) as Logical,
    })
  }

  const subCount = (toggles.rsi ? 1 : 0) + (toggles.macd ? 1 : 0)
  const mainHeightClass = subCount === 0 ? 'h-full' : subCount === 1 ? 'h-[72%]' : 'h-[56%]'
  const subHeightClass = subCount === 1 ? 'h-[28%]' : 'h-[22%]'

  const refPrice = hud?.close ?? candles[candles.length - 1]?.close ?? 100
  const candlePct = hud && hud.open > 0 ? ((hud.close - hud.open) / hud.open) * 100 : null
  const isHudBull = hud ? hud.close >= hud.open : true

  const historyRangeText =
    candles.length > 0
      ? `已載入 ${formatTaipeiYearMonth(candles[0].time)} ~ ${formatTaipeiYearMonth(candles[candles.length - 1].time)} 共 ${candles.length.toLocaleString()} 根`
      : ''

  return (
    <section
      className="relative flex w-full h-full bg-[#131722] overflow-visible"
      aria-label="主圖表與畫線工作區"
    >
      {/* Left 44px Grouped Drawing Toolbar (overflow-visible so z-50 submenus never clip) */}
      <DrawingToolbar
        activeTool={activeTool}
        onSelectTool={setActiveTool}
        magnetEnabled={magnetEnabled}
        onToggleMagnet={() => setMagnetEnabled((v) => !v)}
        stayInDrawingMode={stayInDrawingMode}
        onToggleStayInDrawing={() => setStayInDrawingMode((v) => !v)}
        hideDrawings={hideDrawings}
        onToggleHideDrawings={() => setHideDrawings((v) => !v)}
        canUndo={canUndo}
        onUndo={onUndo}
        drawingsCount={drawings.length}
        onClearAllDrawings={onClearDrawings}
      />

      {/* Right Multi-Pane Chart Stack + Bottom 32px Independent Control Bar */}
      <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden">
        <div
          ref={captureAreaRef}
          className="relative flex-1 min-h-0 flex flex-col overflow-hidden"
        >
          {/* Floating Top-Left OHLCV + Indicator + History Span HUD */}
          <div className="pointer-events-none absolute top-2 left-2.5 z-20 flex flex-col gap-1 max-w-[calc(100%-86px)]">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 bg-[#131722]/85 backdrop-blur-xs px-2 py-1 rounded border border-[#2a2e39]/80 text-[11px]">
              <span className="font-semibold text-white">
                {symbol} · {timeframe}
              </span>
              {hud && (
                <>
                  <span className="font-mono-num text-[#848e9c]">
                    開 <span className={isHudBull ? 'text-[#26a69a]' : 'text-[#ef5350]'}>{formatPrice(hud.open, refPrice)}</span>
                  </span>
                  <span className="font-mono-num text-[#848e9c]">
                    高 <span className={isHudBull ? 'text-[#26a69a]' : 'text-[#ef5350]'}>{formatPrice(hud.high, refPrice)}</span>
                  </span>
                  <span className="font-mono-num text-[#848e9c]">
                    低 <span className={isHudBull ? 'text-[#26a69a]' : 'text-[#ef5350]'}>{formatPrice(hud.low, refPrice)}</span>
                  </span>
                  <span className="font-mono-num text-[#848e9c]">
                    收 <span className={isHudBull ? 'text-[#26a69a]' : 'text-[#ef5350]'}>{formatPrice(hud.close, refPrice)}</span>
                  </span>
                  {candlePct !== null && (
                    <span className={`font-mono-num font-medium ${isHudBull ? 'text-[#26a69a]' : 'text-[#ef5350]'}`}>
                      ({candlePct >= 0 ? '+' : ''}
                      {candlePct.toFixed(2)}%)
                    </span>
                  )}
                  <span className="font-mono-num text-[#848e9c]">
                    量 <span className="text-[#d1d4dc]">{formatVolume(hud.volume)}</span>
                    {hud.volMult !== null && (
                      <span
                        className={`ml-1 font-semibold ${
                          hud.volMult >= 2 ? 'text-[#f5c542]' : 'text-[#848e9c]'
                        }`}
                      >
                        {hud.volMult.toFixed(2)}x
                      </span>
                    )}
                  </span>
                </>
              )}
              {historyRangeText && (
                <span className="text-[10px] text-[#848e9c] border-l border-[#2a2e39] pl-2 font-mono-num">
                  {historyRangeText}
                </span>
              )}
              {loadingMoreHistory && (
                <span className="inline-flex items-center gap-1 text-[10px] text-[#38bdf8]">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  回溯歷史中...
                </span>
              )}
            </div>

            {hud && (
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 px-2 py-0.5 bg-[#131722]/75 rounded text-[10px] font-mono-num w-fit border border-[#2a2e39]/50">
                {toggles.ema && (
                  <>
                    <span className="text-[#f5c542]">EMA20: {formatPrice(hud.ema20, refPrice)}</span>
                    <span className="text-[#5c8dff]">EMA50: {formatPrice(hud.ema50, refPrice)}</span>
                    <span className="text-[#ce7de0]">EMA200: {formatPrice(hud.ema200, refPrice)}</span>
                  </>
                )}
                {toggles.bb && hud.bbUpper !== null && hud.bbLower !== null && (
                  <span className="text-[#22d3ee]">
                    BB(20,2): {formatPrice(hud.bbUpper, refPrice)} / {formatPrice(hud.bbMiddle, refPrice)} / {formatPrice(hud.bbLower, refPrice)}
                    {hud.bbPercentB !== null && ` (%B ${(hud.bbPercentB * 100).toFixed(0)}%)`}
                    {hud.bbSqueeze && (
                      <span className="ml-1 px-1 py-0.2 rounded bg-[#f5c542]/20 text-[#f5c542] font-semibold">
                        收口變盤
                      </span>
                    )}
                  </span>
                )}
                {hud.rsi !== null && (
                  <span className="text-[#c084fc]">RSI14: {hud.rsi.toFixed(1)}</span>
                )}
                {hud.macd !== null && hud.macdSignal !== null && (
                  <span className="text-[#60a5fa]">
                    MACD: {hud.macd.toFixed(2)} / {hud.macdSignal.toFixed(2)}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Main Candlestick + Volume Pane (Canvas overlay lives strictly inside here) */}
          <div className={`relative w-full ${mainHeightClass} min-h-0`}>
            <div ref={mainContainerRef} className="w-full h-full" />
            <DrawingCanvasOverlay
              chartRef={mainChartRef}
              candleSeriesRef={candleSeriesRef}
              containerRef={mainContainerRef}
              bars={candles}
              timeframe={timeframe}
              analysis={analysis}
              showWavesHarmonics={toggles.wavesHarmonics}
              isLogScale={isLogScale}
              activeTool={activeTool}
              magnetEnabled={magnetEnabled}
              stayInDrawingMode={stayInDrawingMode}
              hideDrawings={hideDrawings}
              drawings={drawings}
              onCommitHistory={onCommitHistory}
              onAddDrawing={onAddDrawing}
              onUpdateDrawing={onUpdateDrawing}
              onDeleteDrawing={onDeleteDrawing}
              onUndo={onUndo}
              onResetToCursor={() => setActiveTool('cursor')}
            />
          </div>

          {/* Optional RSI(14) Sub-Pane */}
          {toggles.rsi && (
            <div className={`relative w-full ${subHeightClass} min-h-0 border-t border-[#2a2e39]`}>
              <div className="pointer-events-none absolute top-1 left-2.5 z-10 text-[10px] font-mono-num text-[#c084fc] bg-[#131722]/80 px-1.5 py-0.5 rounded">
                RSI(14) {hud?.rsi !== null && hud?.rsi !== undefined ? hud.rsi.toFixed(1) : ''}
              </div>
              <div ref={rsiContainerRef} className="w-full h-full" />
            </div>
          )}

          {/* Optional MACD(12,26,9) Sub-Pane */}
          {toggles.macd && (
            <div className={`relative w-full ${subHeightClass} min-h-0 border-t border-[#2a2e39]`}>
              <div className="pointer-events-none absolute top-1 left-2.5 z-10 text-[10px] font-mono-num text-[#60a5fa] bg-[#131722]/80 px-1.5 py-0.5 rounded">
                MACD(12,26,9){' '}
                {hud?.macd !== null && hud?.macd !== undefined
                  ? `${hud.macd.toFixed(2)} / ${hud.macdSignal?.toFixed(2) ?? ''}`
                  : ''}
              </div>
              <div ref={macdContainerRef} className="w-full h-full" />
            </div>
          )}

          {/* Loading Overlay */}
          {loading && (
            <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#131722]/80 backdrop-blur-[2px]">
              <Loader2 className="w-8 h-8 text-[#26a69a] animate-spin mb-2" />
              <p className="text-xs font-medium text-[#d1d4dc]">
                正在同步 {symbol} ({timeframe}) 歷史 K 線與結構引擎...
              </p>
            </div>
          )}

          {/* Real-Data Connection Error Overlay (No Fake/Simulated Fallback) */}
          {!loading && dataError && (
            <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#131722]/90 backdrop-blur-[2px] px-6 text-center">
              <div className="max-w-md rounded-lg bg-[#1e222d] border border-[#ef5350]/60 p-4 space-y-2 shadow-2xl">
                <div className="text-sm font-bold text-[#ef5350]">
                  ⚠️ 無法取得真實行情數據（已停用模擬假數據）
                </div>
                <p className="text-xs text-[#d1d4dc] leading-relaxed">{dataError}</p>
                <p className="text-[11px] font-mono-num text-[#848e9c]">
                  上次真實數據時間：{lastRealDataAt ?? '尚無真實數據紀錄'}
                </p>
                {onRetryConnection && (
                  <button
                    type="button"
                    onClick={onRetryConnection}
                    className="mt-1 px-3 py-1.5 rounded bg-[#2962ff] hover:bg-[#3b72ff] text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    重試連線
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Independent Bottom 32px Quick Range & Scale Bar (strictly outside canvas) */}
        <div className="shrink-0 h-[32px] px-3 bg-[#1e222d] border-t border-[#2a2e39] flex items-center justify-between text-[11px]">
          <div className="flex items-center gap-1">
            {(
              [
                { label: '近 30 根', value: 30 },
                { label: '近 90 根', value: 90 },
                { label: '近 180 根', value: 180 },
                { label: '全部 ALL', value: 'ALL' },
              ] as const
            ).map((btn) => (
              <button
                key={btn.label}
                type="button"
                onClick={() => applyBarRange(btn.value)}
                className="px-2 py-0.5 rounded text-[#848e9c] hover:text-white hover:bg-[#2a2e39] transition-colors cursor-pointer font-mono-num"
              >
                {btn.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsLogScale((v) => !v)}
              aria-pressed={isLogScale}
              className={`px-2 py-0.5 rounded font-mono-num font-medium transition-colors cursor-pointer ${
                isLogScale
                  ? 'bg-[#2962ff] text-white'
                  : 'text-[#848e9c] hover:text-white hover:bg-[#2a2e39]'
              }`}
            >
              Log
            </button>
            <button
              type="button"
              onClick={() => {
                mainChartRef.current?.timeScale().fitContent()
                mainChartRef.current?.priceScale('right').applyOptions({ autoScale: true })
              }}
              className="px-2 py-0.5 rounded font-mono-num font-medium text-[#848e9c] hover:text-white hover:bg-[#2a2e39] transition-colors cursor-pointer"
            >
              Auto
            </button>
          </div>
        </div>
      </div>
    </section>
  )
})
