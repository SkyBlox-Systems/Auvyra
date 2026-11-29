import Script from "next/script";
import type { SystemConfig } from "@/lib/system-config";

/** Both values passed strict patterns when saved, so neither can carry a script of its own. */
export function AnalyticsScripts({ analytics }: { analytics: SystemConfig["analytics"] }) {
  return (
    <>
      {analytics.plausibleDomain && <Script src="https://plausible.io/js/script.js" data-domain={analytics.plausibleDomain} strategy="afterInteractive" />}
      {analytics.googleId && (
        <>
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${analytics.googleId}`} strategy="afterInteractive" />
          <Script id="google-analytics" strategy="afterInteractive">
            {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag("js",new Date());gtag("config","${analytics.googleId}");`}
          </Script>
        </>
      )}
    </>
  );
}
