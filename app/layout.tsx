import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://fireworkmaster.100dayaichallenge.com"),
  title: "Fireworks Master",
  description:
    "Light up the sky. Aim, launch, and time the perfect burst in this 60-second fireworks game celebrating America's 250th.",
  openGraph: {
    title: "Fireworks Master",
    description:
      "Aim, launch, and time the perfect burst. A 60-second fireworks game for America's 250th.",
    url: "/",
    siteName: "Fireworks Master",
    images: [{ url: "/hero.png", width: 1536, height: 1024, alt: "Fireworks Master" }],
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Fireworks Master",
    description:
      "Aim, launch, and time the perfect burst. A 60-second fireworks game for America's 250th.",
    images: ["/hero.png"],
  },
};

export const viewport: Viewport = {
  themeColor: "#05070f",
  width: "device-width",
  initialScale: 1,
  // Lock zoom so rapid taps aim/launch instead of pinch-zooming the page.
  maximumScale: 1,
  userScalable: false,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${geistSans.variable} h-full antialiased`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
