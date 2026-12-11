import type { Metadata } from "next";
import { Geist, Geist_Mono, Instrument_Serif, Archivo, IBM_Plex_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const display = Instrument_Serif({ variable: "--nf-display", subsets: ["latin"], weight: "400", style: ["normal", "italic"] });
const body = Archivo({ variable: "--nf-body", subsets: ["latin"], weight: ["400", "500", "700", "900"] });
const plex = IBM_Plex_Mono({ variable: "--nf-plex", subsets: ["latin"], weight: ["400", "500", "600"] });

export const metadata: Metadata = {
  title: "Lens",
  description: "Grounded AI answers with receipts",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${display.variable} ${body.variable} ${plex.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
