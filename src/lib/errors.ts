import { logger } from '@/lib/logger';
import { notify } from '@/lib/notifications';

export type AppErrorCode =
  | 'MICROPHONE_PERMISSION_DENIED'
  | 'MICROPHONE_NOT_FOUND'
  | 'MICROPHONE_BUSY'
  | 'RECORDING_START_FAILED'
  | 'RECORDING_SAVE_FAILED'
  | 'VOICEOVER_IMPORT_FAILED'
  | 'EXPORT_FAILED'
  | 'PREVIEW_PROXY_FAILED'
  | 'SCENE_ANALYSIS_FAILED'
  | 'THUMBNAIL_GENERATION_FAILED'
  | 'UNKNOWN';

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly userMessage: string;

  constructor(code: AppErrorCode, message: string, userMessage: string, cause: unknown) {
    super(message, { cause });
    this.name = 'AppError';
    this.code = code;
    this.userMessage = userMessage;
  }
}

export function toAppError(error: unknown, code: AppErrorCode, userMessage: string): AppError {
  if (error instanceof AppError) return error;
  const message = error instanceof Error ? error.message : String(error);
  return new AppError(code, message, userMessage, error);
}

function errorName(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('name' in error)) return undefined;
  return typeof error.name === 'string' ? error.name : undefined;
}

export function errorLogContext(error: unknown): Record<string, unknown> {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack,
      cause:
        error.cause instanceof Error
          ? { name: error.cause.name, message: error.cause.message }
          : error.cause,
    };
  }
  if (typeof error === 'object' && error !== null) {
    const message =
      'message' in error && typeof error.message === 'string' ? error.message : String(error);
    return { name: errorName(error), message };
  }

  return { name: typeof error, message: String(error) };
}

export async function reportUserError(
  error: unknown,
  options: {
    code: AppErrorCode;
    operation: string;
    title: string;
    userMessage: string;
    context?: Record<string, unknown>;
  },
): Promise<AppError> {
  const failure = toAppError(error, options.code, options.userMessage);
  logger.error(options.operation, {
    ...options.context,
    code: failure.code,
    cause: errorLogContext(error),
  });

  try {
    await notify({ title: options.title, body: failure.userMessage, native: false });
  } catch (notificationError) {
    logger.warn('Could not show an error notification', {
      code: failure.code,
      cause: errorLogContext(notificationError),
    });
  }

  return failure;
}

export function microphoneStartError(error: unknown): AppError {
  const name = errorName(error) ?? '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return toAppError(
      error,
      'MICROPHONE_PERMISSION_DENIED',
      'Allow microphone access in system settings, then try recording again.',
    );
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return toAppError(
      error,
      'MICROPHONE_NOT_FOUND',
      'Connect or enable a microphone, then try recording again.',
    );
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return toAppError(
      error,
      'MICROPHONE_BUSY',
      'The microphone is busy. Close other apps using it and try again.',
    );
  }

  return toAppError(
    error,
    'RECORDING_START_FAILED',
    'Recording could not start. Check your microphone and try again.',
  );
}
