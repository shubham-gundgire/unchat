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

const title = `${APP_NAME} — Build apps and live dashboards with AI`;
const description = `Ask ${APP_NAME} to analyze your files, research the web, or build an interactive app. Explore the results on a live board and share them with a link.`;

export const metadata: Metadata = {
  title,
  description,
  openGraph: { title, description, siteName: APP_NAME, type: "website" },
  twitter: { card: "summary", title, description },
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
