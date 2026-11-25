import type { Metadata } from "next";
import { Geist, Geist_Mono, Instrument_Serif, Nunito } from "next/font/google";

import { MascotCompanion } from "@/components/mascot/companion";
import { ThemeProvider } from "@/components/theme-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { APP_DESCRIPTION, APP_NAME } from "@/lib/brand";
import { appUrl } from "@/lib/env";

import "./globals.css";
import "./palettes.css";

const geistSans = Geist({
  subsets: ["latin"],
  variable: "--font-sans",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
});

const editorial = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-editorial",
});

const warm = Nunito({
  subsets: ["latin"],
  weight: ["400", "600", "700"],
  variable: "--font-warm",
});

const paletteScript = `try{var m={a:"stripe",b:"editorial",c:"warm",stripe:"stripe",editorial:"editorial",warm:"warm"};var q=new URLSearchParams(location.search).get("theme");var s=localStorage.getItem("postly-palette");var p=(q&&m[q])||(s&&m[s])||"stripe";if(q&&m[q])localStorage.setItem("postly-palette",p);document.documentElement.dataset.palette=p;}catch(e){}`;

export const metadata: Metadata = {
  metadataBase: new URL(appUrl()),
  title: { default: APP_NAME, template: `%s · ${APP_NAME}` },
  description: APP_DESCRIPTION,
  openGraph: {
    siteName: APP_NAME,
    type: "website",
    title: APP_NAME,
    description: APP_DESCRIPTION,
  },
  twitter: { card: "summary_large_image", title: APP_NAME, description: APP_DESCRIPTION },
  robots: { index: true, follow: true },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} ${editorial.variable} ${warm.variable} h-full antialiased`} suppressHydrationWarning>
      <body className="min-h-full bg-background text-foreground">
        <script dangerouslySetInnerHTML={{ __html: paletteScript }} />
        <ThemeProvider>
          <TooltipProvider>
            {children}
            <MascotCompanion />
            <Toaster />
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
