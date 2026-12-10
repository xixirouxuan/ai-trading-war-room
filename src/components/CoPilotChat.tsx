import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  Bot,
  Check,
  Copy,
  Download,
  KeyRound,
  Loader2,
  Send,
  Settings,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react'
import type {
  CapitalFlowSnapshot,
  ChatMessage,
  KeyLevel,
  ResonanceResult,
  Timeframe,
} from '../types'
import { buildMarketSnapshotText, formatPrice } from '../utils/indicators'

const GEMINI_STORAGE_KEY = 'tv_copilot_v2_gemini'
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash'

const TRADING_SOUL_SYSTEM_PROMPT =
  '你是一位冷靜、客觀、極度重視風控的實戰操盤員副駕駛，精通威科夫理論（Spring/UTAD 與量價背離）、SMC/ICT（FVG 缺口與流動性獵殺）、費波那契與諧波（0.618/0.886/XABCD 反轉區）以及艾略特波浪位階。請用繁體中文直接切入重點，禁止空泛免責聲明，每次分析必須明確指出：(1) 當前結構與威科夫/波浪/諧波位階；(2) 多空共振是否成立；(3) 具體進場條件、結構失效止損點與盈虧比評估，若盈虧比低於 2:1 應直接建議觀望。'

const QUICK_PROMPTS = [
  '🔍 深度解讀當前共振結構',
  '🛡️ 評估左側試單與止損風控',
  '🌊 推演突破與跌破雙向劇本',
]

interface GeminiConfig {
  apiKey: string
  model: string
}

function loadGeminiConfig(): GeminiConfig {
  try {
    const raw = localStorage.getItem(GEMINI_STORAGE_KEY)
    if (!raw) return { apiKey: '', model: DEFAULT_GEMINI_MODEL }
    const parsed = JSON.parse(raw) as Partial<GeminiConfig>
    return {
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      model:
        typeof parsed.model === 'string' && parsed.model.trim()
          ? parsed.model.trim()
          : DEFAULT_GEMINI_MODEL,
    }
  } catch {
    return { apiKey: '', model: DEFAULT_GEMINI_MODEL }
  }
}

/**
 * Lightweight markdown text renderer supporting **bold** and bullet/line breaks
 */
function renderFormattedText(text: string): ReactNode {
  const lines = text.split('\n')
  return lines.map((line, lineIdx) => {
    const isBullet = /^\s*[-*•]\s+/.test(line)
    const content = isBullet ? line.replace(/^\s*[-*•]\s+/, '') : line
    const parts = content.split(/(\*\*[^*]+\*\*)/g).map((seg, segIdx) => {
      if (seg.startsWith('**') && seg.endsWith('**') && seg.length > 4) {
        return (
          <strong key={segIdx} className="font-semibold text-white">
            {seg.slice(2, -2)}
          </strong>
        )
      }
      return <span key={segIdx}>{seg}</span>
    })

    if (isBullet) {
      return (
        <div key={lineIdx} className="flex items-start gap-1.5 pl-1 my-0.5">
          <span className="text-[#26a69a] shrink-0">•</span>
          <span className="flex-1">{parts}</span>
        </div>
      )
    }

    return (
      <div key={lineIdx} className={line.trim() === '' ? 'h-2' : 'my-0.5'}>
        {parts}
      </div>
    )
  })
}

interface CoPilotChatProps {
  symbol: string
  timeframe: Timeframe
  currentPrice: number
  priceChange24h: number | null
  analysis: ResonanceResult | null
  keyLevels: KeyLevel[]
  capitalFlow?: CapitalFlowSnapshot
  pendingAutoPrompt?: string | null
  onConsumeAutoPrompt?: () => void
}

const WELCOME_MESSAGE: ChatMessage = {
  id: 'welcome',
  role: 'model',
  text: '操盤副駕駛已就緒。每次提問自動夾帶當前**即時盤面快照**（日線方向、EMA、布林帶、BTC/ETH 資金流、FVG、威科夫、波浪/諧波與八維共振清單），並僅傳送最近 **6 則有效對話**節省額度。',
  timestamp: new Date().toLocaleTimeString('zh-TW', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
  }),
}

export function CoPilotChat({
  symbol,
  timeframe,
  currentPrice,
  priceChange24h,
  analysis,
  keyLevels,
  capitalFlow,
  pendingAutoPrompt,
  onConsumeAutoPrompt,
}: CoPilotChatProps) {
  const [config, setConfig] = useState<GeminiConfig>(loadGeminiConfig)
  const [keyDraft, setKeyDraft] = useState(config.apiKey)
  const [modelDraft, setModelDraft] = useState(config.model)
  const [showSettings, setShowSettings] = useState(false)
  const [savedNotice, setSavedNotice] = useState(false)

  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME_MESSAGE])
  const [input, setInput] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)

  const bottomRef = useRef<HTMLDivElement | null>(null)
  const sendPromptRef = useRef<(text: string) => Promise<void>>(async () => {})

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, isSending])

  useEffect(() => {
    if (!pendingAutoPrompt) return
    onConsumeAutoPrompt?.()
    void sendPromptRef.current(pendingAutoPrompt)
  }, [pendingAutoPrompt, onConsumeAutoPrompt])

  const [copiedSummary, setCopiedSummary] = useState(false)

  const buildCurrentSummary = () => {
    if (!analysis) return `標的: ${symbol} (${timeframe}) 現價: ${formatPrice(currentPrice, currentPrice)} — 尚無完整指標快照`
    return buildMarketSnapshotText({
      symbol,
      timeframe,
      currentPrice,
      priceChange24h,
      analysis,
      keyLevels,
      capitalFlow,
    })
  }

  const handleCopySummary = async () => {
    const text = buildCurrentSummary()
    try {
      await navigator.clipboard.writeText(text)
      setCopiedSummary(true)
      window.setTimeout(() => setCopiedSummary(false), 1800)
    } catch {
      // Fallback: download if clipboard blocked
      handleDownloadSummary()
    }
  }

  const handleDownloadSummary = () => {
    const text = buildCurrentSummary()
    const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `warroom_summary_${symbol.toLowerCase()}_${timeframe}.md`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  const handleSaveConfig = (e: FormEvent) => {
    e.preventDefault()
    const next: GeminiConfig = {
      apiKey: keyDraft.trim(),
      model: modelDraft.trim() || DEFAULT_GEMINI_MODEL,
    }
    setConfig(next)
    try {
      localStorage.setItem(GEMINI_STORAGE_KEY, JSON.stringify(next))
    } catch {
      // Ignore storage errors
    }
    setSavedNotice(true)
    setStatusMessage(null)
    window.setTimeout(() => {
      setSavedNotice(false)
      setShowSettings(false)
    }, 750)
  }

  const sendPrompt = async (promptText: string) => {
    const trimmed = promptText.trim()
    if (!trimmed || isSending) return

    if (!config.apiKey.trim()) {
      setStatusMessage('請先點擊右上角齒輪設定 Gemini API Key，即可啟動即時 AI 操盤副駕駛。')
      setShowSettings(true)
      return
    }

    setStatusMessage(null)
    const nowTime = new Date().toLocaleTimeString('zh-TW', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
    })

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: nowTime,
    }

    // Build strictly alternating user/model history (max 6 messages, excluding welcome & error bubbles)
    const cleanHistory = messages
      .filter((m) => m.id !== 'welcome' && !m.isError)
      .slice(-6)

    const alternating: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = []
    for (const m of cleanHistory) {
      if (alternating.length === 0 && m.role !== 'user') continue
      const prev = alternating[alternating.length - 1]
      if (prev && prev.role === m.role) {
        prev.parts[0].text += `\n${m.text}`
      } else {
        alternating.push({ role: m.role, parts: [{ text: m.text }] })
      }
    }
    // Ensure final history item is 'model' before appending the new 'user' turn
    if (alternating.length > 0 && alternating[alternating.length - 1].role === 'user') {
      alternating.pop()
    }

    setMessages((prev) => [...prev, userMsg])
    setInput('')
    setIsSending(true)

    try {
      const snapshot = analysis
        ? buildMarketSnapshotText({
            symbol,
            timeframe,
            currentPrice,
            priceChange24h,
            analysis,
            keyLevels,
            capitalFlow,
          })
        : `【即時盤面快照】\n標的: ${symbol} | 週期: ${timeframe} | 現價: ${formatPrice(currentPrice, currentPrice)}`

      const contents = [
        ...alternating,
        {
          role: 'user' as const,
          parts: [{ text: `${snapshot}\n\n【操盤員提問】\n${trimmed}` }],
        },
      ]

      const encodedKey = encodeURIComponent(config.apiKey.trim())
      const encodedModel = encodeURIComponent(config.model.trim() || DEFAULT_GEMINI_MODEL)
      const isDev = import.meta.env.DEV
      const endpoints = isDev
        ? [
            `/gemini-api/v1beta/models/${encodedModel}:generateContent?key=${encodedKey}`,
            `https://generativelanguage.googleapis.com/v1beta/models/${encodedModel}:generateContent?key=${encodedKey}`,
          ]
        : [
            `https://generativelanguage.googleapis.com/v1beta/models/${encodedModel}:generateContent?key=${encodedKey}`,
          ]

      const payload = JSON.stringify({
        systemInstruction: {
          parts: [{ text: TRADING_SOUL_SYSTEM_PROMPT }],
        },
        contents,
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: 1500,
        },
      })

      let responseData: {
        error?: { message?: string }
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
      } | null = null
      let lastError: Error | null = null

      for (const endpoint of endpoints) {
        try {
          const res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: payload,
          })
          const contentType = res.headers.get('content-type') ?? ''
          if (!contentType.includes('application/json')) {
            throw new Error(`非 JSON 回應 (HTTP ${res.status})`)
          }
          const json = await res.json()
          if (!res.ok) {
            throw new Error(json?.error?.message || `HTTP ${res.status}`)
          }
          responseData = json
          break
        } catch (err) {
          lastError = err instanceof Error ? err : new Error('Gemini API 請求失敗')
        }
      }

      if (!responseData) {
        throw lastError ?? new Error('無法連線至 Gemini API')
      }

      const replyText =
        responseData.candidates?.[0]?.content?.parts
          ?.map((p) => p.text ?? '')
          .join('')
          .trim() || '模型未回傳分析內容，請稍後再試。'

      setMessages((prev) => [
        ...prev,
        {
          id: `m-${Date.now()}`,
          role: 'model',
          text: replyText,
          timestamp: new Date().toLocaleTimeString('zh-TW', {
            hour12: false,
            hour: '2-digit',
            minute: '2-digit',
          }),
        },
      ])
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : '未知錯誤'
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'model',
          isError: true,
          text: `⚠️ **API 請求失敗**：${errMsg}`,
          timestamp: new Date().toLocaleTimeString('zh-TW', {
            hour12: false,
            hour: '2-digit',
            minute: '2-digit',
          }),
        },
      ])
    } finally {
      setIsSending(false)
    }
  }

  useEffect(() => {
    sendPromptRef.current = sendPrompt
  })

  const scoreColor = !analysis
    ? 'text-[#848e9c]'
    : analysis.score >= 60
      ? 'text-[#26a69a]'
      : analysis.score <= 40
        ? 'text-[#ef5350]'
        : 'text-[#f5c542]'

  return (
    <div className="flex flex-col h-full bg-[#1e222d]">
      {/* Sticky Mini Status Bar */}
      <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 bg-[#131722] border-b border-[#2a2e39]">
        <div className="flex items-center gap-1.5 min-w-0 text-[11px]">
          <span className="font-semibold text-white">{symbol}</span>
          <span className="text-[#848e9c] font-mono-num">{timeframe}</span>
          <span className="font-mono-num text-[#d1d4dc]">
            {formatPrice(currentPrice, currentPrice)}
          </span>
          {analysis && (
            <span className={`font-mono-num font-semibold truncate ${scoreColor}`}>
              {analysis.score}分
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setMessages([WELCOME_MESSAGE])}
            title="清除對話"
            aria-label="清除對話"
            className="p-1.5 rounded text-[#848e9c] hover:text-white hover:bg-[#2a2e39] transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setKeyDraft(config.apiKey)
              setModelDraft(config.model)
              setShowSettings((s) => !s)
            }}
            title="設定 Gemini API Key 與模型"
            aria-label="設定 Gemini API Key 與模型"
            aria-expanded={showSettings}
            className={`p-1.5 rounded transition-colors cursor-pointer ${
              showSettings || !config.apiKey
                ? 'text-[#f5c542] bg-[#f5c542]/10'
                : 'text-[#848e9c] hover:text-white hover:bg-[#2a2e39]'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* External AI / 藸寶 No-Key Summary Export Bar */}
      <div className="shrink-0 px-3 py-2 bg-[#181c27] border-b border-[#2a2e39] space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-semibold text-[#d1d4dc]">
            免 Key 摘要匯出（給藸寶 / 外部 AI）
          </span>
          <a
            href="./status.json"
            target="_blank"
            rel="noopener noreferrer"
            className="text-[10px] font-mono-num text-[#38bdf8] hover:underline"
          >
            /status.json ↗
          </a>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => void handleCopySummary()}
            className="inline-flex items-center justify-center gap-1 px-2 py-1 rounded bg-[#131722] hover:bg-[#2a2e39] border border-[#2a2e39] text-[11px] font-medium text-[#d1d4dc] transition-colors cursor-pointer"
          >
            {copiedSummary ? (
              <>
                <Check className="w-3 h-3 text-[#26a69a]" />
                已複製快照
              </>
            ) : (
              <>
                <Copy className="w-3 h-3 text-[#38bdf8]" />
                複製盤面摘要
              </>
            )}
          </button>
          <button
            type="button"
            onClick={handleDownloadSummary}
            className="inline-flex items-center justify-center gap-1 px-2 py-1 rounded bg-[#131722] hover:bg-[#2a2e39] border border-[#2a2e39] text-[11px] font-medium text-[#d1d4dc] transition-colors cursor-pointer"
          >
            <Download className="w-3 h-3 text-[#26a69a]" />
            匯出摘要 MD
          </button>
        </div>
      </div>

      {/* Expandable Gemini API Key & Model Settings */}
      {showSettings && (
        <form
          onSubmit={handleSaveConfig}
          className="shrink-0 p-3 bg-[#131722] border-b border-[#2a2e39] space-y-2"
        >
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#d1d4dc]">
            <KeyRound className="w-3.5 h-3.5 text-[#f5c542]" />
            選填：網頁內建 Gemini 對話設定（存於本機）
          </div>
          <input
            type="password"
            value={keyDraft}
            onChange={(e) => setKeyDraft(e.target.value)}
            placeholder="貼上 Gemini API Key (AIza...)"
            autoComplete="off"
            aria-label="Gemini API Key"
            className="w-full bg-[#1e222d] border border-[#2a2e39] focus:border-[#26a69a] focus:outline-none rounded px-2.5 py-1.5 text-xs font-mono-num text-white placeholder:text-[#848e9c]"
          />
          <div className="flex gap-1.5">
            <input
              type="text"
              value={modelDraft}
              onChange={(e) => setModelDraft(e.target.value)}
              placeholder="模型代號，例如 gemini-2.5-flash"
              aria-label="Gemini 模型代號"
              className="flex-1 min-w-0 bg-[#1e222d] border border-[#2a2e39] focus:border-[#26a69a] focus:outline-none rounded px-2.5 py-1.5 text-xs font-mono-num text-white placeholder:text-[#848e9c]"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-[#26a69a] hover:bg-[#2bbbad] text-white text-xs font-medium transition-colors cursor-pointer shrink-0"
            >
              {savedNotice ? <Check className="w-3.5 h-3.5" /> : null}
              {savedNotice ? '已儲存' : '儲存'}
            </button>
          </div>
        </form>
      )}

      {/* Token-Saving Info Strip */}
      <div className="shrink-0 flex items-center justify-between px-3 py-1 bg-[#181c27] border-b border-[#2a2e39]/70 text-[10px] text-[#848e9c]">
        <span className="inline-flex items-center gap-1 truncate">
          <Sparkles className="w-3 h-3 text-[#26a69a] shrink-0" />
          <span className="truncate">{config.model} · 近 6 則省額度</span>
        </span>
        <span className={config.apiKey ? 'text-[#26a69a] shrink-0' : 'text-[#f5c542] shrink-0'}>
          {config.apiKey ? 'Key 已就緒' : '未設定 Key'}
        </span>
      </div>

      {/* Scrollable Chat History */}
      <div className="warroom-scroll flex-1 overflow-y-auto p-3 space-y-3">
        {statusMessage && (
          <div className="rounded-md bg-[#f5c542]/10 border border-[#f5c542]/30 px-3 py-2 text-xs text-[#f5c542]">
            {statusMessage}
          </div>
        )}

        {messages.map((msg) => {
          const isUser = msg.role === 'user'
          return (
            <div
              key={msg.id}
              className={`flex gap-2 ${isUser ? 'flex-row-reverse' : 'flex-row'}`}
            >
              <div
                className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                  isUser
                    ? 'bg-[#2962ff]/25 text-[#5c8dff]'
                    : msg.isError
                      ? 'bg-[#ef5350]/20 text-[#ef5350]'
                      : 'bg-[#26a69a]/20 text-[#26a69a]'
                }`}
              >
                {isUser ? <User className="w-3.5 h-3.5" /> : <Bot className="w-3.5 h-3.5" />}
              </div>

              <div
                className={`max-w-[86%] rounded-lg px-3 py-2 text-xs leading-relaxed ${
                  isUser
                    ? 'bg-[#2962ff]/20 border border-[#2962ff]/35 text-[#eef2ff]'
                    : msg.isError
                      ? 'bg-[#ef5350]/10 border border-[#ef5350]/35 text-[#fca5a5]'
                      : 'bg-[#131722] border border-[#2a2e39] text-[#d1d4dc]'
                }`}
              >
                <div className="break-words">{renderFormattedText(msg.text)}</div>
                <div
                  className={`text-[10px] text-[#848e9c] mt-1 font-mono-num ${
                    isUser ? 'text-right' : 'text-left'
                  }`}
                >
                  {msg.timestamp}
                </div>
              </div>
            </div>
          )
        })}

        {isSending && (
          <div className="flex items-center gap-2 text-xs text-[#848e9c] pl-8">
            <Loader2 className="w-3.5 h-3.5 text-[#26a69a] animate-spin" />
            正在注入即時結構數據並分析...
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Quick Prompts & Input */}
      <div className="shrink-0 p-2.5 bg-[#131722] border-t border-[#2a2e39] space-y-2">
        <div className="flex flex-wrap gap-1.5">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q}
              type="button"
              disabled={isSending}
              onClick={() => void sendPrompt(q)}
              className="text-[11px] px-2 py-1 rounded bg-[#1e222d] hover:bg-[#2a2e39] border border-[#2a2e39] text-[#d1d4dc] transition-colors cursor-pointer disabled:opacity-50"
            >
              {q}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            void sendPrompt(input)
          }}
          className="flex items-end gap-1.5"
        >
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void sendPrompt(input)
              }
            }}
            placeholder="輸入盤面問題（Enter 送出）"
            aria-label="輸入操盤副駕駛提問"
            rows={1}
            className="chat-textarea flex-1 min-w-0 bg-[#1e222d] border border-[#2a2e39] focus:border-[#26a69a] focus:outline-none rounded-md px-2.5 py-2 text-xs text-white placeholder:text-[#848e9c]"
          />
          <button
            type="submit"
            disabled={isSending || !input.trim()}
            aria-label="發送提問"
            className="h-9 w-9 inline-flex items-center justify-center rounded-md bg-[#26a69a] hover:bg-[#2bbbad] disabled:opacity-40 text-white transition-colors cursor-pointer shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  )
}
