import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import { cookies } from "next/headers";
import { OfflineGate } from "@/components/OfflineGate";
import { Splash } from "@/components/Splash";
import { THEME_COOKIE, parseTheme } from "@/lib/theme";
import "./globals.css";

// Geist: a neutral interface typeface, chosen over Space Grotesk for an enterprise feel.
const geist = Geist({
  variable: "--font-geist",
  subsets: ["latin"],
});

// Vercel sets VERCEL_ENV to "preview" on preview deployments, so the browser
// tab reads "Cadence Beta" there and plain "Cadence" in production.
const appName = process.env.VERCEL_ENV === "preview" ? "Cadence Beta" : "Cadence";

// BA (preview) gets an amber-ringed favicon so it is easy to tell apart from GA
// (production) at a glance. The icons live in public/ (GA) and public/ba/ (BA).
const isBeta = process.env.VERCEL_ENV === "preview";
const iconDir = isBeta ? "/ba" : "";

export const metadata: Metadata = {
  title: { default: appName, template: `%s · ${appName}` },
  description: "The rhythm of work. Daily updates, timesheets, leave and approvals in one calm workspace.",
  applicationName: appName,
  // iOS home-screen apps: open full screen with the app's own name.
  appleWebApp: { capable: true, title: appName, statusBarStyle: "black" },
  icons: {
    icon: [{ url: `${iconDir}/favicon.ico`, sizes: "any" }],
    apple: `${iconDir}/apple-icon.png`,
  },
};

export const viewport: Viewport = {
  themeColor: "#121214",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // The saved choice is applied on the server, so the page never flashes the wrong theme.
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <html lang="en" data-theme={theme} suppressHydrationWarning>
      <head>
        {/* Installed app only, once per launch: tells the CSS to show the opening animation before first paint. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{if((matchMedia("(display-mode: standalone)").matches||navigator.standalone)&&!sessionStorage.getItem("cadence-splash"))document.documentElement.dataset.splash="1"}catch(e){}`,
          }}
        />
      </head>
      <body className={`${geist.variable} antialiased`}>
        <Splash />
        <OfflineGate />
        {children}
      </body>
    </html>
  );
}
