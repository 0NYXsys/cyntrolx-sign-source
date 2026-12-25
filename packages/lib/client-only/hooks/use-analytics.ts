/**
 * CyntrolX Sign sends no product analytics: upstream loaded posthog-js and sent events through
 * the `/ingest` proxy to PostHog Cloud whenever `NEXT_PUBLIC_POSTHOG_KEY` was set. The hook
 * keeps its shape so upstream call sites merge unchanged.
 */
export function useAnalytics() {
  const capture = (_event: string, _properties?: Record<string, unknown>) => {};

  const captureException = (_error: unknown, _properties?: Record<string, unknown>) => {};

  const startSessionRecording = (_eventFlag?: string) => {};

  const stopSessionRecording = () => {};

  return {
    capture,
    captureException,
    startSessionRecording,
    stopSessionRecording,
  };
}
