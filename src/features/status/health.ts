interface HealthResponse {
  status: 'ok'
}

function isHealthy(value: unknown): value is HealthResponse {
  return typeof value === 'object' && value !== null && 'status' in value && value.status === 'ok'
}

export async function checkHealth(signal: AbortSignal): Promise<boolean> {
  const response = await fetch('/api/v1/health', {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal,
  })
  if (!response.ok) return false
  const body: unknown = await response.json()
  return isHealthy(body)
}
