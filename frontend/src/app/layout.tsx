import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { APP_NAME } from "@/lib/brand";

const inter = localFont({
  src: "../../public/fonts/signal/Geist-latin.woff2",
  variable: "--font-inter",
  weight: "300 700",
  display: "swap",
});

export const metadata: Metadata = {
  title: `${APP_NAME} — Turn Documents, CSVs & URLs into Living Interfaces`,
  description:
    `Upload documents, query multiple CSVs, mount reusable folders, or paste any URL — ${APP_NAME} transforms your context into interactive OpenUI interfaces.`,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
