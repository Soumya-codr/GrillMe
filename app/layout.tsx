import "./globals.css";
import type { Metadata } from "next";
import { Caveat, Instrument_Serif, Inter } from "next/font/google";

const sans = Inter({ subsets: ["latin"], variable: "--font-sans" });
const serif = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["normal", "italic"], variable: "--font-serif" });
const hand = Caveat({ subsets: ["latin"], weight: ["500", "700"], variable: "--font-hand" });

export const metadata: Metadata = {
  title: "GrillMe: the resume you can actually defend",
  description: "Every AI tool makes your resume look better. GrillMe checks if it's true.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${serif.variable} ${hand.variable}`} suppressHydrationWarning>
      {/* Browser extensions add attributes to <body>; that is not our markup. */}
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
