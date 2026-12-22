import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { KonamiProvider } from "@/context/KonamiContext";
import { EasterEgg } from "@/components/EasterEgg";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const LINK_CARD_ALT =
  "Michael Roberts, software engineer, beside a photorealistic Earth seen from orbit";

// Most sites use the first image, so the large card leads. The others are for
// apps that pick by size, and for linking to directly.
// Regenerate with `npm run cards`.
const linkCards = [
  { url: "/og/card-large.jpg", width: 1200, height: 630 },
  { url: "/og/card-medium.jpg", width: 800, height: 420 },
  { url: "/og/card-mobile.jpg", width: 600, height: 600 },
].map((card) => ({ ...card, type: "image/jpeg", alt: LINK_CARD_ALT }));

export const metadata: Metadata = {
  title: "Orbit — Michael Roberts",
  description: "Software engineer, builder, and lifelong learner.",
  icons: {
    icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>👋</text></svg>",
  },
  metadataBase: new URL("https://orbitfolio.dev"),
  openGraph: {
    title: "Michael Roberts — Orbit",
    description: "Software engineer, builder, and lifelong learner.",
    type: "website",
    siteName: "Orbit",
    images: linkCards,
  },
  twitter: {
    card: "summary_large_image",
    title: "Michael Roberts — Orbit",
    description: "Software engineer, builder, and lifelong learner.",
    images: [linkCards[0]],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <KonamiProvider>
          <EasterEgg />
          {children}
        </KonamiProvider>
        <Analytics />
      </body>
    </html>
  );
}
