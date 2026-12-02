/**
 * Browser error reporting. Off unless VITE_SENTRY_DSN is set at build time, so
 * local development never reports. The Sentry SDK is loaded after the page has
 * loaded, in its own chunk, so it never delays the first paint; errors thrown
 * before then are not reported.
 * No tracing, replays or personal data are sent.
 */
export function startErrorReporting() {
  const dsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;
  if (!dsn) return;

  const load = () => {
    void import("@sentry/react").then((Sentry) => {
      Sentry.init({
        dsn,
        environment:
          (import.meta.env.VITE_SENTRY_ENVIRONMENT as string | undefined) ??
          import.meta.env.MODE,
        tracesSampleRate: 0,
        dataCollection: {
          userInfo: false,
          cookies: false,
          httpHeaders: false,
          httpBodies: [],
          urlQueryParams: false,
        },
      });
    });
  };

  if (document.readyState === "complete") load();
  else window.addEventListener("load", load, { once: true });
}
