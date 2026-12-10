const ML_SERVICE_URL = process.env.ML_SERVICE_URL || 'http://127.0.0.1:8001'

export async function predictSavings(input) {
  const response = await fetch(`${ML_SERVICE_URL}/predict`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(5000)
  })
  if (!response.ok) throw new Error('Savings prediction service returned an error.')
  return response.json()
}
