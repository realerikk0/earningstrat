import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "EarningStrat",
  description: "A minimal weekly US earnings calendar."
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
