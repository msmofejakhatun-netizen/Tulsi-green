import type { Metadata, Viewport } from 'next';
import PWARegister from '@/components/PWARegister';
import './globals.css';

export const viewport: Viewport = {
  themeColor: '#0F5132',
  width: 'device-width',
  initialScale: 1,
};

export const metadata: Metadata = {
  title: 'Tulsi Green — Attendance & Payroll',
  description:
    'Tulsi Green — Smart Workforce Attendance & Payroll platform with live GPS geofencing, WebRTC selfie verification, dynamic manager permissions, and automated payroll management.',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Tulsi Green',
  },
  icons: {
    icon: [
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  openGraph: {
    title: 'Tulsi Green — Attendance & Payroll',
    description:
      'Tulsi Green — Smart Workforce Attendance & Payroll platform with live GPS geofencing, WebRTC selfie verification, dynamic manager permissions, and automated payroll management.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Tulsi Green — Attendance & Payroll',
    description:
      'Tulsi Green — Smart Workforce Attendance & Payroll platform with live GPS geofencing, WebRTC selfie verification, dynamic manager permissions, and automated payroll management.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body
        className="min-h-screen bg-slate-50 text-slate-900 font-sans antialiased"
        suppressHydrationWarning
      >
        {children}
        <PWARegister />
      </body>
    </html>
  );
}
