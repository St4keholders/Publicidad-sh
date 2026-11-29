export interface RetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  isRetryable?: (error: unknown) => boolean;
}

export function isTransientError(error: unknown): boolean {
  if (!error) return false;

  const errObj = error as { status?: number; statusCode?: number; code?: string; message?: string };
  const status = errObj.status ?? errObj.statusCode;

  if (typeof status === "number") {
    if (status === 429) return true;
    if (status >= 500 && status <= 599) return true;
  }

  const code = errObj.code;
  if (code && ["ECONNRESET", "ETIMEDOUT", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT"].includes(code)) {
    return true;
  }

  const msg = errObj.message?.toLowerCase() || "";
  if (
    msg.includes("rate limit") ||
    msg.includes("too many requests") ||
    msg.includes("econnreset") ||
    msg.includes("etimedout") ||
    msg.includes("fetch failed") ||
    msg.includes("network error")
  ) {
    return true;
  }

  return false;
}

export async function withExponentialBackoff<T>(
  operation: (attempt: number) => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const maxRetries = options.maxRetries ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 500;
  const maxDelayMs = options.maxDelayMs ?? 4000;
  const isRetryable = options.isRetryable ?? isTransientError;

  let attempt = 0;

  while (true) {
    try {
      return await operation(attempt + 1);
    } catch (error: unknown) {
      attempt++;
      if (attempt > maxRetries || !isRetryable(error)) {
        throw error;
      }

      const expDelay = Math.min(baseDelayMs * Math.pow(2, attempt - 1), maxDelayMs);
      const jitter = Math.random() * (expDelay * 0.5);
      const totalDelay = Math.round(expDelay + jitter);
      await new Promise((resolve) => setTimeout(resolve, totalDelay));
    }
  }
}
