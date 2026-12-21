import { ClerkProvider } from "@clerk/nextjs";
import type { Metadata } from "next";
import { Suspense } from "react";
import { HOME_DESCRIPTION, SHARE_IMAGE, SITE_NAME, SITE_URL } from "@/lib/site";
import "./globals.css";
import { Toaster } from "sonner";
import NavBar from "@/components/NavBar"; // <-- make sure this path exists
import PwaBootstrap from "@/components/PwaBootstrap";
import TutorChatPanel from "@/components/TutorChatPanel";
import WorkspaceContextSync from "@/components/WorkspaceContextSync";
import AppDialogHost from "@/components/AppDialog";

const iconVersion = "20261220";

export const metadata: Metadata = {
  // Relative canonical and Open Graph URLs resolve against the one canonical host.
  metadataBase: new URL(SITE_URL),
  title: SITE_NAME,
  description: HOME_DESCRIPTION,
  applicationName: SITE_NAME,
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: SITE_NAME,
  },
  // Google shows a site's favicon in search only if it is square and a multiple of 48px;
  // the PNGs give it that besides the multi-size .ico.
  icons: {
    icon: [
      { url: `/site-favicon.ico?v=${iconVersion}`, sizes: "any" },
      { url: `/icon-192.png?v=${iconVersion}`, type: "image/png", sizes: "192x192" },
      { url: `/icon-512.png?v=${iconVersion}`, type: "image/png", sizes: "512x512" },
    ],
    shortcut: `/site-logo.ico?v=${iconVersion}`,
    apple: `/site-logo.png?v=${iconVersion}`,
  },
  // Defaults for link previews. Titles and descriptions come from each page's own, so there is
  // no title or url here; pages with their own openGraph use shareMetadata (lib/site).
  openGraph: { type: "website", siteName: SITE_NAME, images: [SHARE_IMAGE] },
  twitter: { card: "summary_large_image", images: [SHARE_IMAGE] },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover" as const,
  themeColor: "#0f766e",
  interactiveWidget: "resizes-content" as const,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const pk = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  const content = (
    <html lang="en">
      <body className="min-h-screen bg-transparent text-slate-900">
        {!pk && (
          <div className="w-full bg-yellow-100 text-yellow-900 text-sm px-4 py-2 text-center">
            Missing NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY. Clerk cannot load in this environment.
          </div>
        )}
        <Suspense fallback={null}>
          <NavBar />
        </Suspense>
        <PwaBootstrap />
        {children}
        <Suspense fallback={null}>
          <WorkspaceContextSync />
        </Suspense>
        <Suspense fallback={null}>
          <TutorChatPanel />
        </Suspense>
        <Toaster richColors closeButton position="top-right" />
        <AppDialogHost />
      </body>
    </html>
  );

  if (!pk) {
    return content;
  }

  return (
    <ClerkProvider publishableKey={pk}>
      {content}
    </ClerkProvider>
  );
}
