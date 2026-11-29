import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/instrument-sans";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";

import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: { default: "Auvyra — Your station. Your sound. Your platform.", template: "%s · Auvyra" },
  description:
    "The open-source platform for building, managing and customizing your radio station website. Powered by AzuraCast, designed for everyone.",
};

export const viewport: Viewport = { themeColor: "#09090F" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
