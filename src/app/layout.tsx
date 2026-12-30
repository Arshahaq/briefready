import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import "@fontsource-variable/space-grotesk";
import "@fontsource/permanent-marker";
import "./globals.css";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";

export const metadata: Metadata = {
  title: { default: "BriefReady: turn vague client requests into clear briefs", template: "%s | BriefReady" },
  description:
    "Turn unclear project requests into structured briefs, verified requirements and the right questions before development begins.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={GeistSans.variable} data-scroll-behavior="smooth">
      <body>
        <a href="#main" className="btn btn-primary sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50">
          Skip to content
        </a>
        <SiteHeader />
        <main id="main">{children}</main>
        <SiteFooter />
      </body>
    </html>
  );
}
