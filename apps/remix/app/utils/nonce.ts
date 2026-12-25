import { createContext as createReactContext, useContext } from 'react';
import { createContext, useRouteLoaderData } from 'react-router';

/**
 * Per-request CSP nonce. Set by the root route middleware, read with
 * `context.get(nonceContext)` in loaders/actions and `entry.server`.
 */
export const nonceContext = createContext<string>('');

/**
 * Returns the supplied CSP nonce only when rendering on the server.
 *
 * Browsers strip the `nonce` attribute from `getAttribute()` after CSP
 * processing for security (so reflected XSS can't read the nonce back out
 * of the DOM), but React 18's hydration reads via `getAttribute` and warns
 * about a mismatch when the JSX prop is non-empty:
 *
 *     Prop `nonce` did not match. Server: "" Client: "abc..."
 *
 * Returning `undefined` on the client makes React treat the prop as
 * "no attribute" — `shouldRemoveAttribute` short-circuits for nullish
 * values (see `react-dom/cjs/react-dom.development.js` `shouldRemoveAttribute`),
 * and the hydration prop-diff branch is skipped entirely.
 *
 * The nonce only matters at the moment the script/style is parsed by the
 * browser. After that it's an inert attribute, so dropping it on the
 * client has no functional impact. Subsequent dynamically-injected
 * scripts inherit trust via `'strict-dynamic'`.
 */
export const nonce = (value: string | undefined): string | undefined => (typeof window === 'undefined' ? value : '');

/**
 * The same per-request nonce, provided by `entry.server` around the whole document. The root loader does not run for an
 * address that matches no route (React Router renders the root error boundary straight away), so on a 404 the root
 * loader data, and with it the nonce, is missing: every inline script the shell renders would go out without one and
 * the browser would refuse it under `script-src 'nonce-…'`. The shell falls back to this context. Server render only:
 * the client passes nothing (see `nonce()` above).
 */
export const DocumentNonceContext = createReactContext<string | undefined>(undefined);

/**
 * Reads the per-request CSP nonce surfaced by the root loader. Use this
 * inside any non-root route component that needs to render a `<style>`,
 * `<script>`, or other element that the CSP gates by nonce.
 *
 * Centralised here so the cast is in one place — if the root loader's
 * `nonce` field is ever renamed/removed, only this function needs updating
 * (and TypeScript will catch it at the cast site).
 */
export const useCspNonce = (): string | undefined => {
  const rootData = useRouteLoaderData('root') as { nonce?: string } | undefined;
  const documentNonce = useContext(DocumentNonceContext);

  return rootData?.nonce || documentNonce;
};
