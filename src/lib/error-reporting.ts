// Privacy-safe client error visibility: structured console logging only.
// No new data processor and no personal data: messages are truncated and any
// URL query strings (which can carry tokens) are stripped before logging.
// Follow-up: if an ops error sink is added later, report formatErrorForLog()
// output there; do not add a third-party crash reporter without legal review.
const PREFIX = '[kaamsetu:error]';

export function formatErrorForLog(error: unknown): string {
  const raw = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  const noQuery = raw.replace(/(https?:\/\/[^\s?]+)\?[^\s]*/g, '$1?[redacted]');
  return `${PREFIX} ${noQuery.slice(0, 300)}`;
}

let installed = false;

export function installGlobalErrorHandler(): void {
  if (installed) return;
  installed = true;
  const globalUtils = (globalThis as { ErrorUtils?: { getGlobalHandler?: () => (e: unknown, fatal?: boolean) => void; setGlobalHandler?: (h: (e: unknown, fatal?: boolean) => void) => void } }).ErrorUtils;
  if (globalUtils?.setGlobalHandler) {
    const previous = globalUtils.getGlobalHandler?.();
    globalUtils.setGlobalHandler((error, fatal) => {
      console.error(formatErrorForLog(error), fatal ? '(fatal)' : '');
      previous?.(error, fatal);
    });
  }
  const win = (globalThis as { window?: { addEventListener?: (type: string, listener: (event: unknown) => void) => void } }).window;
  win?.addEventListener?.('error', (event) => {
    const e = event as { error?: unknown; message?: string };
    console.error(formatErrorForLog(e.error ?? e.message ?? 'window error'));
  });
  win?.addEventListener?.('unhandledrejection', (event) => {
    console.error(formatErrorForLog((event as { reason?: unknown }).reason ?? 'unhandled rejection'));
  });
}
