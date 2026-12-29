import type { Metadata, Viewport } from "next";
import "./globals.css";
import { FeedbackHost } from "@/components/shared/FeedbackHost";

export const metadata: Metadata = {
  title: "AI Movie Studio 2",
  description: "Professional AI Filmmaking Workstation",
};

export const viewport: Viewport = {
  themeColor: "#0a0a0f",
  colorScheme: "dark",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="bg-studio-bg text-studio-text antialiased">
        {children}
        <FeedbackHost />
      </body>
    </html>
  );
}
