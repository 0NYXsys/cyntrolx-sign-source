type CaptureServerEventOptions = {
  event: string;
  userId?: number;
  organisationId?: string;
  teamId?: number;
  properties?: Record<string, unknown>;
};

/**
 * CyntrolX Sign sends no product analytics. Upstream sent these events to PostHog Cloud
 * (eu.i.posthog.com) whenever `NEXT_PUBLIC_POSTHOG_KEY` was set; the call sites are kept
 * so upstream merges stay small.
 */
export const captureServerEvent = (_options: CaptureServerEventOptions) => {};
