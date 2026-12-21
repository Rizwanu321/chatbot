import type { Metadata } from "next";

import { APP_NAME } from "@data";
import { Providers } from "@providers";

import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: `${APP_NAME} — Private Enterprise RAG`,
    template: `%s | ${APP_NAME}`,
  },
  description:
    "Private per-user AI knowledge assistant with grounded citations, document management, and governance approvals.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-dvh overflow-x-hidden bg-background font-sans antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
