import { useState, useEffect } from 'react'
import { Card, Typography, Layout, Space, Button, Collapse, Tag, Badge, Alert, Divider, Descriptions, Input, Tooltip } from 'antd'
import { DeleteOutlined, CopyOutlined, ReloadOutlined, ApiOutlined, MessageOutlined, ToolOutlined } from '@ant-design/icons'
import type { LogEntry } from '../server/types'

const { Header, Content, Sider } = Layout
const { Title, Text, Paragraph } = Typography
const { Panel } = Collapse

const BASE_URL = 'http://localhost:3001'
const API_KEY = 'sk-mock-test-key-12345'

export default function App() {
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [copied, setCopied] = useState(false)

  const fetchLogs = async () => {
    try {
      const res = await fetch('/api/logs')
      const data = await res.json()
      setLogs(data)
    } catch (e) {
      console.error('Failed to fetch logs:', e)
    }
  }

  useEffect(() => {
    fetchLogs()
    const interval = setInterval(fetchLogs, 1000)
    return () => clearInterval(interval)
  }, [])

  const clearLogs = async () => {
    await fetch('/api/clear', { method: 'POST' })
    setLogs([])
  }

  const copyConfig = () => {
    const config = `API Key: ${API_KEY}
Base URL: ${BASE_URL}`
    navigator.clipboard.writeText(config)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const testApi = async () => {
    setLoading(true)
    try {
      await fetch('/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${API_KEY}`
        },
        body: JSON.stringify({
          model: 'gpt-4',
          messages: [{ role: 'user', content: 'Hello, this is a test message' }],
          stream: false
        })
      })
      await fetch('/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${API_KEY}`
        },
        body: JSON.stringify({
          model: 'gpt-4',
          messages: [{ role: 'user', content: 'What is the weather?' }],
          tools: [{
            type: 'function',
            function: {
              name: 'get_weather',
              parameters: {
                type: 'object',
                properties: {
                  location: { type: 'string', description: 'City name' }
                }
              }
            }
          }]
        })
      })
      await fetchLogs()
    } finally {
      setLoading(false)
    }
  }

  const formatJson = (obj: unknown) => JSON.stringify(obj, null, 2)

  const renderLogCard = (log: LogEntry) => {
    const isAnthropic = log.path === '/v1/messages'
    const isToolCall = log.body && typeof log.body === 'object' && (
      (log.body as any).tools || (log.body as any).tool_choice
    )

    return (
      <Card
        key={log.id}
        size="small"
        style={{ marginBottom: 12 }}
        title={
          <Space>
            <Tag color={log.method === 'POST' ? 'blue' : 'green'}>{log.method}</Tag>
            <Text strong>{log.path}</Text>
            <Tag>{log.clientIp}</Tag>
          </Space>
        }
        extra={
          <Text type="secondary" style={{ fontSize: 12 }}>
            {new Date(log.timestamp).toLocaleTimeString()}
          </Text>
        }
      >
        <Collapse ghost size="small">
          <Panel header="Headers" key="headers">
            <pre style={{ fontSize: 11, background: '#f5f5f5', padding: 8, borderRadius: 4, overflow: 'auto' }}>
              {formatJson(log.headers)}
            </pre>
          </Panel>
          <Panel header="Request Body" key="body">
            <pre style={{ fontSize: 11, background: '#f5f5f5', padding: 8, borderRadius: 4, overflow: 'auto', maxHeight: 400 }}>
              {formatJson(log.body)}
            </pre>
          </Panel>
          {log.response && (
            <Panel header="Response" key="response">
              <pre style={{ fontSize: 11, background: '#f0fff0', padding: 8, borderRadius: 4, overflow: 'auto', maxHeight: 400 }}>
                {formatJson(log.response)}
              </pre>
            </Panel>
          )}
        </Collapse>
      </Card>
    )
  }

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Header style={{ background: '#001529', padding: '0 24px', display: 'flex', alignItems: 'center' }}>
        <Space>
          <ApiOutlined style={{ fontSize: 24, color: '#fff' }} />
          <Title level={4} style={{ color: '#fff', margin: 0 }}>AI API Mock Provider</Title>
        </Space>
      </Header>
      <Layout>
        <Sider width={400} style={{ background: '#fff', padding: 16, borderLeft: '1px solid #f0f0f0' }}>
          <Space direction="vertical" style={{ width: '100%' }} size="large">
            <Card title="Configuration" size="small">
              <Descriptions column={1} size="small">
                <Descriptions.Item label="API Key">
                  <Input.Password value={API_KEY} size="small" style={{ width: 200 }} />
                </Descriptions.Item>
                <Descriptions.Item label="Base URL">
                  <Text copyable={{ text: BASE_URL }}>{BASE_URL}</Text>
                </Descriptions.Item>
              </Descriptions>
              <Button
                icon={<CopyOutlined />}
                onClick={copyConfig}
                size="small"
                style={{ marginTop: 8 }}
              >
                {copied ? 'Copied!' : 'Copy Config'}
              </Button>
            </Card>

            <Card title="Quick Test" size="small">
              <Paragraph type="secondary" style={{ fontSize: 12 }}>
                Click to send test requests to the mock API and see the interaction logs.
              </Paragraph>
              <Button
                type="primary"
                icon={<ReloadOutlined />}
                onClick={testApi}
                loading={loading}
                block
              >
                Send Test Requests
              </Button>
            </Card>

            <Card title="Supported APIs" size="small">
              <Space direction="vertical" style={{ width: '100%' }}>
                <div>
                  <Text strong><MessageOutlined /> OpenAI Compatible</Text>
                  <br />
                  <Text type="secondary" style={{ fontSize: 11 }}>POST /v1/chat/completions</Text>
                  <br />
                  <Text type="secondary" style={{ fontSize: 11 }}>GET /v1/models</Text>
                </div>
                <Divider style={{ margin: '8px 0' }} />
                <div>
                  <Text strong><ToolOutlined /> Anthropic Compatible</Text>
                  <br />
                  <Text type="secondary" style={{ fontSize: 11 }}>POST /v1/messages</Text>
                </div>
                <Divider style={{ margin: '8px 0' }} />
                <div>
                  <Text strong>Tool Calling</Text>
                  <br />
                  <Text type="secondary" style={{ fontSize: 11 }}>
                    When tools are provided, returns tool_call/tool_use response
                  </Text>
                </div>
                <Divider style={{ margin: '8px 0' }} />
                <div>
                  <Text strong>Streaming</Text>
                  <br />
                  <Text type="secondary" style={{ fontSize: 11 }}>
                    Set stream=true for SSE streaming response
                  </Text>
                </div>
              </Space>
            </Card>

            <Alert
              type="info"
              message="How to use"
              description={
                <div style={{ fontSize: 11 }}>
                  <p>1. Configure your AI client to use Base URL: <Text code>{BASE_URL}</Text></p>
                  <p>2. Use any API key (e.g., <Text code>sk-test</Text>)</p>
                  <p>3. All requests will appear in the logs panel</p>
                  <p>4. Use tools in requests to see tool_call behavior</p>
                </div>
              }
            />
          </Space>
        </Sider>

        <Content style={{ padding: 16 }}>
          <Card
            title={
              <Space>
                <span>Request Logs</span>
                <Badge count={logs.length} style={{ backgroundColor: '#1890ff' }} />
              </Space>
            }
            extra={
              <Button
                danger
                icon={<DeleteOutlined />}
                onClick={clearLogs}
                size="small"
              >
                Clear
              </Button>
            }
          >
            {logs.length === 0 ? (
              <div style={{ textAlign: 'center', padding: 48, color: '#999' }}>
                <ApiOutlined style={{ fontSize: 48 }} />
                <Paragraph type="secondary">No requests yet. Configure your AI client to start.</Paragraph>
              </div>
            ) : (
              <div style={{ maxHeight: 'calc(100vh - 200px)', overflow: 'auto' }}>
                {logs.map(renderLogCard)}
              </div>
            )}
          </Card>
        </Content>
      </Layout>
    </Layout>
  )
}
