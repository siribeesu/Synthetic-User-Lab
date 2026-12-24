import { env } from '../config/env.js';

export class AIServiceError extends Error {
  status: number;
  details?: unknown;
  constructor(message: string, status = 502, details?: unknown) {
    super(message);
    this.name = 'AIServiceError';
    this.status = status;
    this.details = details;
  }
}

export async function callAIService<TResponse>(
  endpoint: string,
  body: unknown,
  method: 'POST' | 'GET' = 'POST'
): Promise<TResponse> {
  const url = `${env.aiServiceUrl}${endpoint}`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Internal-API-Key': env.aiServiceApiKey,
  };

  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: method === 'POST' ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    throw new AIServiceError(
      `AI service unreachable at ${env.aiServiceUrl}. Ensure the Python FastAPI service is running.`,
      503,
      String(err)
    );
  }

  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = { detail: text };
  }

  if (!res.ok) {
    const message =
      parsed?.detail || parsed?.message || `AI service error (${res.status})`;
    throw new AIServiceError(message, res.status, parsed);
  }

  return parsed as TResponse;
}
