import express, { Request, Response } from 'express'
import cors from 'cors'
import { inspect } from 'util'

const app = express()
const PORT = 3001

const INCOMING_LOG_MAX_CHARS = 80_000

app.use(cors())
app.use(express.json({ limit: '25mb' }))

interface LogEntry {
  id: string
  timestamp: string
  method: string
  path: string
  headers: Record<string, string | string[] | undefined>
  body: unknown
  clientIp: string
  response?: unknown
}

function truncate(str: string, maxLen: number): string {
  if (!str) return ''
  return str.length > maxLen ? str.slice(0, maxLen) + '...' : str
}

function truncateValue(val: unknown, maxLen: number = 2000): unknown {
  if (typeof val === 'string') return truncate(val, maxLen)
  if (Array.isArray(val)) return val.map(v => truncateValue(v, maxLen))
  if (val && typeof val === 'object') {
    const result: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(val)) {
      result[k] = truncateValue(v, maxLen)
    }
    return result
  }
  return val
}

const logs: LogEntry[] = []
const MAX_LOGS = 200

app.get('/api/logs', (_req: Request, res: Response) => {
  res.json(logs)
})

app.post('/api/clear', (_req: Request, res: Response) => {
  logs.length = 0
  res.json({ success: true })
})

function addLog(entry: Omit<LogEntry, 'id' | 'timestamp'>): LogEntry {
  const log: LogEntry = {
    id: Date.now().toString() + Math.random().toString(36).slice(2, 8),
    timestamp: new Date().toISOString(),
    ...entry,
  }
  logs.unshift(log)
  if (logs.length > MAX_LOGS) logs.pop()
  return log
}

function extractHeaders(req: Request): Record<string, string | string[] | undefined> {
  const headers: Record<string, string | string[] | undefined> = {}
  for (const [key, value] of Object.entries(req.headers)) {
    if (!['host', 'connection', 'accept-encoding'].includes(key)) {
      headers[key] = value
    }
  }
  return headers
}

/** 从请求体里抽出便于扫一眼的结构化信息（消息块类型、tool、顶层字段等）。 */
function extractStructuredRequestInfo(path: string, body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { note: 'body 非对象', typeof: typeof body }
  }
  const b = body as Record<string, unknown>

  if (path.includes('/v1/messages')) {
    const out: Record<string, unknown> = {
      flavor: 'anthropic_messages',
      topLevelKeys: Object.keys(b),
    }
    for (const k of [
      'model',
      'max_tokens',
      'stream',
      'temperature',
      'top_p',
      'top_k',
      'stop_sequences',
      'tool_choice',
      'thinking',
      'output_config',
      'context_management',
    ] as const) {
      if (b[k] !== undefined) out[k] = b[k]
    }
    if (b.metadata && typeof b.metadata === 'object' && !Array.isArray(b.metadata)) {
      out.metadata_keys = Object.keys(b.metadata as object)
    }
    const sys = b.system
    if (typeof sys === 'string') {
      out.system = { shape: 'string', length: sys.length }
    } else if (Array.isArray(sys)) {
      out.system = {
        shape: 'blocks',
        block_count: sys.length,
        block_types: sys.map((x: { type?: string }) => x?.type ?? '?'),
      }
    } else if (sys != null) {
      out.system = { shape: typeof sys }
    }

    const messages = b.messages
    if (Array.isArray(messages)) {
      out.message_count = messages.length
      out.messages_summary = messages.map((m: Record<string, unknown>, i: number) => {
        const role = m?.role
        const c = m?.content
        if (typeof c === 'string') {
          return { index: i, role, content: { shape: 'string', length: c.length } }
        }
        if (!Array.isArray(c)) {
          return { index: i, role, content: { shape: c === null || c === undefined ? String(c) : typeof c } }
        }
        const content_blocks = c.map((block: Record<string, unknown>) => {
          const t = block?.type as string | undefined
          if (t === 'text') {
            const text = block.text
            return { type: 'text', length: typeof text === 'string' ? text.length : 0 }
          }
          if (t === 'tool_use') {
            const input = block.input
            return {
              type: 'tool_use',
              id: block.id,
              name: block.name,
              input_keys:
                input && typeof input === 'object' && !Array.isArray(input)
                  ? Object.keys(input as object)
                  : [],
            }
          }
          if (t === 'tool_result') {
            const content = block.content
            return {
              type: 'tool_result',
              tool_use_id: block.tool_use_id,
              is_error: block.is_error,
              content_shape: Array.isArray(content) ? 'array' : typeof content,
              content_len: typeof content === 'string' ? content.length : undefined,
            }
          }
          if (t === 'image') {
            const src = block.source as Record<string, unknown> | undefined
            return {
              type: 'image',
              source_type: src?.type,
              media_type: src?.media_type,
            }
          }
          if (t === 'document') {
            return { type: 'document', source_type: (block.source as Record<string, unknown> | undefined)?.type }
          }
          if (t === 'thinking') {
            const th = block.thinking
            return {
              type: 'thinking',
              length: typeof th === 'string' ? th.length : 0,
              has_signature: !!block.signature,
            }
          }
          if (t === 'redacted_thinking') return { type: 'redacted_thinking' }
          if (t === 'server_tool_use') {
            return { type: 'server_tool_use', id: block.id, name: block.name }
          }
          return {
            type: t ?? 'unknown',
            keys: block && typeof block === 'object' ? Object.keys(block) : [],
          }
        })
        return { index: i, role, content_blocks }
      })
    }

    const tools = b.tools
    if (Array.isArray(tools)) {
      out.tools_count = tools.length
      out.tools = tools.map((t: Record<string, unknown>) => ({
        name: t.name,
        description_len: typeof t.description === 'string' ? t.description.length : undefined,
        input_schema_keys:
          t.input_schema && typeof t.input_schema === 'object' && !Array.isArray(t.input_schema)
            ? Object.keys(t.input_schema as object)
            : [],
      }))
    }
    return out
  }

  if (path.includes('/v1/chat/completions')) {
    const out: Record<string, unknown> = {
      flavor: 'openai_chat_completions',
      topLevelKeys: Object.keys(b),
    }
    for (const k of [
      'model',
      'stream',
      'temperature',
      'top_p',
      'max_tokens',
      'tool_choice',
      'parallel_tool_calls',
      'response_format',
      'user',
      'n',
    ] as const) {
      if (b[k] !== undefined) out[k] = b[k]
    }
    const messages = b.messages
    if (Array.isArray(messages)) {
      out.message_count = messages.length
      out.messages_summary = messages.map((m: Record<string, unknown>, i: number) => {
        const role = m.role
        const content = m.content
        const name = m.name
        const tool_calls = m.tool_calls
        const tool_call_id = m.tool_call_id
        const summary: Record<string, unknown> = { index: i, role }
        if (name != null) summary.name = name
        if (tool_call_id != null) summary.tool_call_id = tool_call_id
        if (typeof content === 'string') {
          summary.content = { shape: 'string', length: content.length }
        } else if (Array.isArray(content)) {
          summary.content = {
            shape: 'parts',
            part_types: content.map((p: { type?: string }) => (p as { type?: string })?.type ?? '?'),
          }
        } else if (content != null) {
          summary.content = { shape: typeof content }
        }
        if (Array.isArray(tool_calls)) {
          summary.tool_calls = tool_calls.map((tc: Record<string, unknown>) => ({
            id: tc.id,
            type: tc.type,
            function_name: (tc.function as Record<string, unknown> | undefined)?.name,
          }))
        }
        return summary
      })
    }
    const tools = b.tools
    if (Array.isArray(tools)) {
      out.tools_count = tools.length
      out.tools = tools.map((t: Record<string, unknown>) => {
        const fn = t.function as Record<string, unknown> | undefined
        return {
          type: t.type,
          function_name: fn?.name,
          description_len: typeof fn?.description === 'string' ? (fn.description as string).length : undefined,
        }
      })
    }
    return out
  }

  return {
    flavor: 'unknown',
    topLevelKeys: Object.keys(b),
  }
}

/** 控制台打印客户端发来的 JSON（过长截断，避免刷屏/爆内存）。 */
function logIncomingClientPayload(path: string, body: unknown) {
  let compact = ''
  try {
    compact = JSON.stringify(body)
  } catch {
    compact = inspect(body)
  }
  const bytes = Buffer.byteLength(compact, 'utf8')
  console.log(`[incoming] 消息长度 ${(bytes / 1024).toFixed(2)}k（${bytes} 字节）`)

  try {
    const structured = extractStructuredRequestInfo(path, body)
    console.log('[incoming] 结构化信息')
    console.log(JSON.stringify(structured, null, 2))
  } catch (e) {
    console.log('[incoming] 结构化信息解析失败', e)
  }

  console.log('\n' + '='.repeat(72))
  console.log(`[incoming] ${path}  ${new Date().toISOString()}`)
  try {
    let text = JSON.stringify(body, null, 2)
    const fullLen = text.length
    if (text.length > INCOMING_LOG_MAX_CHARS) {
      text = text.slice(0, INCOMING_LOG_MAX_CHARS) + `\n… [truncated, was ${fullLen} chars]`
    }
    console.log(text)
  } catch {
    console.log(inspect(body, { depth: 8, maxArrayLength: 50, breakLength: 120 }))
  }
  console.log('='.repeat(72) + '\n')
}

function writeAnthropicSse(res: Response, eventName: string, data: Record<string, unknown>) {
  if (res.writableEnded) return
  res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`)
}

/** 流式只回复一个文本块 OK（符合 Anthropic SSE 结束序列）。 */
function sendAnthropicStreamOk(res: Response, model: string) {
  const msgId = 'msg_' + Date.now().toString(36)
  writeAnthropicSse(res, 'message_start', {
    type: 'message_start',
    message: {
      id: msgId,
      type: 'message',
      role: 'assistant',
      content: [],
      model,
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 },
    },
  })
  writeAnthropicSse(res, 'content_block_start', {
    type: 'content_block_start',
    index: 0,
    content_block: { type: 'text', text: '' },
  })
  writeAnthropicSse(res, 'content_block_delta', {
    type: 'content_block_delta',
    index: 0,
    delta: { type: 'text_delta', text: 'OK' },
  })
  writeAnthropicSse(res, 'content_block_stop', { type: 'content_block_stop', index: 0 })
  writeAnthropicSse(res, 'message_delta', {
    type: 'message_delta',
    delta: { stop_reason: 'end_turn', stop_sequence: null },
    usage: { output_tokens: 1 },
  })
  writeAnthropicSse(res, 'message_stop', { type: 'message_stop' })
}

// OpenAI compatible /v1/chat/completions
app.post('/v1/chat/completions', (req: Request, res: Response) => {
  logIncomingClientPayload('/v1/chat/completions', req.body)

  const log = addLog({
    method: req.method,
    path: '/v1/chat/completions',
    headers: extractHeaders(req),
    body: truncateValue(req.body, 8000),
    clientIp: req.ip || 'unknown',
  })

  const { stream, model } = req.body

  if (stream) {
    res.setHeader('Content-Type', 'text/event-stream')
    res.setHeader('Cache-Control', 'no-cache')
    res.setHeader('Connection', 'keep-alive')
    res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { role: 'assistant', content: 'OK' }, finish_reason: null }] })}\n\n`)
    res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`)
    res.write('data: [DONE]\n\n')
    log.response = { streamed: true, text: 'OK' }
    res.end()
    return
  }

  const response = {
    id: 'chatcmpl-' + Date.now().toString(36),
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: model || 'gpt-4',
    choices: [{
      index: 0,
      message: { role: 'assistant', content: 'OK' },
      finish_reason: 'stop',
    }],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
  }
  log.response = response
  res.json(response)
})

// Anthropic compatible /v1/messages
app.post('/v1/messages', (req: Request, res: Response) => {
  logIncomingClientPayload('/v1/messages', req.body)

  const log = addLog({
    method: req.method,
    path: '/v1/messages',
    headers: extractHeaders(req),
    body: truncateValue(req.body, 8000),
    clientIp: req.ip || 'unknown',
  })

  const { stream } = req.body
  const model = typeof req.body.model === 'string' ? req.body.model : 'claude-3-5-sonnet-20241022'

  if (stream) {
    res.setHeader('Content-Type', 'text/event-stream')
    res.setHeader('Cache-Control', 'no-cache')
    res.setHeader('Connection', 'keep-alive')
    sendAnthropicStreamOk(res, model)
    log.response = { streamed: true, text: 'OK' }
    res.end()
    return
  }

  const response = {
    id: 'msg_' + Date.now().toString(36),
    type: 'message',
    role: 'assistant',
    content: [{ type: 'text', text: 'OK' }],
    stop_reason: 'end_turn',
    model,
    usage: { input_tokens: 1, output_tokens: 1 },
  }
  log.response = response
  res.json(response)
})

app.get('/v1/models', (_req: Request, res: Response) => {
  res.json({
    object: 'list',
    data: [
      { id: 'gpt-4', object: 'model', created: 1687882411, owned_by: 'openai' },
      { id: 'gpt-3.5-turbo', object: 'model', created: 1677610602, owned_by: 'openai' },
      { id: 'claude-3-5-sonnet-20241022', object: 'model', created: 1729052160, owned_by: 'anthropic' },
    ],
  })
})

app.get('/v1/models/:model', (req: Request, res: Response) => {
  const { model } = req.params
  res.json({
    id: model,
    object: 'model',
    created: 1687882411,
    owned_by: 'openai',
  })
})

app.listen(PORT, () => {
  console.log(`Mock AI API Server running on http://localhost:${PORT}`)
  console.log(`API endpoints:`)
  console.log(`  - GET  /api/logs     - Get all request logs`)
  console.log(`  - POST /api/clear   - Clear all logs`)
  console.log(`  - POST /v1/chat/completions - OpenAI compatible (logs body + replies OK)`)
  console.log(`  - POST /v1/messages  - Anthropic compatible (logs body + replies OK)`)
  console.log(`  - GET  /v1/models    - List models`)
})
