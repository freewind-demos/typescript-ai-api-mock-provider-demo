# AI API Mock Provider Demo

A mock AI API provider that logs all client requests and simulates AI responses including tool calling.

## Quick Start

```bash
pnpm install
pnpm dev
```

Then open http://localhost:3000

## Usage

Configure your AI client (Claude Code, Cursor, OpenAI SDK, etc.) to use:

- **Base URL**: `http://localhost:3001`
- **API Key**: Any value (e.g., `sk-test`)

## Supported APIs

### OpenAI Compatible
- `POST /v1/chat/completions` - Chat completions
- `GET /v1/models` - List models

### Anthropic Compatible
- `POST /v1/messages` - Messages API

## Features

- Logs all incoming requests with headers and body
- Simulates streaming responses
- Simulates tool calling when tools are provided
- Real-time log updates (polling every 1s)

## Test with curl

```bash
# Simple chat
curl -X POST http://localhost:3001/v1/chat/completions \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer sk-test" \
  -d '{"model":"gpt-4","messages":[{"role":"user","content":"hello"}]}'

# With tool calling
curl -X POST http://localhost:3001/v1/chat/completions \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer sk-test" \
  -d '{"model":"gpt-4","messages":[{"role":"user","content":"read a file"}],"tools":[{"type":"function","function":{"name":"read_file","parameters":{"type":"object","properties":{"path":{"type":"string"}}}}}]}'
```

## Architecture

- Frontend: Vite + React + Ant Design (port 3000)
- Backend: Express + TypeScript (port 3001)
- Vite proxies `/api` and `/v1` to Express
