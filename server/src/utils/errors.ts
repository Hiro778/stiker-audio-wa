export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export function toErrorPayload(err: unknown): {
  statusCode: number;
  code: string;
  message: string;
  details?: Record<string, unknown>;
} {
  if (err instanceof AppError) {
    return {
      statusCode: err.statusCode,
      code: err.code,
      message: err.message,
      ...(err.details ? { details: err.details } : {}),
    };
  }
  const msg = err instanceof Error ? err.message : 'Unexpected server error';
  return {
    statusCode: 500,
    code: 'INTERNAL_ERROR',
    message: msg,
  };
}
