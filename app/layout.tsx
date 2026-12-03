import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CRE Property Platform",
  description: "Visual-first commercial real estate property management for retail & restaurant NNN portfolios",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
