export interface LogEntry {
  id: string
  timestamp: string
  method: string
  path: string
  headers: Record<string, string | string[] | undefined>
  body: unknown
  clientIp: string
  response?: unknown
}
