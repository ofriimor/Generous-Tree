import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { ServiceWorker } from "@/components/sw-register";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "עץ נדיב", template: "%s · עץ נדיב" },
  description: "הכסף שלך. העתיד שלך. ניהול כסף, השקעות ויעדים במקום אחד.",
  applicationName: "עץ נדיב",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "עץ נדיב", statusBarStyle: "default" },
  icons: { icon: "/favicon.png", apple: "/icons/icon-180.png" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#FAF9F5",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="he" dir="rtl">
      <body>
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
