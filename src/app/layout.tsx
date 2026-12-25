import type { Metadata, Viewport } from "next";
import "@fontsource-variable/manrope";
import "./globals.css";
import { Providers } from "@/components/providers";

export const metadata: Metadata = {
  title: {
    default: "Sri Amman Traders ERP",
    template: "%s · Sri Amman Traders ERP",
  },
  description:
    "Billing, GST invoicing, inventory, purchases, payments and financial reporting for Sri Amman Traders.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#0f2742",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN">
      <body className="min-h-screen font-sans">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
