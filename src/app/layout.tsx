import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Open Skies',
  description:
    'A browser flight simulator: fly real aircraft over a true-scale 3D Earth, alone or with friends.',
  applicationName: 'Open Skies',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [{ url: '/icon.svg', type: 'image/svg+xml' }],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180' }],
  },
  appleWebApp: { capable: true, title: 'Open Skies', statusBarStyle: 'black-translucent' },
  formatDetection: { telephone: false },
};

// Pinch-zoom and double-tap zoom would fight the flight controls, so page scaling is off;
// viewport-fit=cover lets the world extend under notches (UI uses the safe-area insets).
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  minimumScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: '#0a0e14',
  colorScheme: 'dark',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
