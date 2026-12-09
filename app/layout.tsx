import type { Metadata, Viewport } from 'next';
import PWARegister from '@/components/PWARegister';
import './globals.css';

export const viewport: Viewport = {
  themeColor: '#06110C',
  width: 'device-width',
  initialScale: 1,
};

export const metadata: Metadata = {
  title: 'Tulsi Greens — Attendance & Payroll',
  description:
    'Tulsi Greens — Smart Workforce Attendance & Payroll platform with live GPS geofencing, WebRTC selfie verification, dynamic manager permissions, and automated payroll management.',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Tulsi Greens',
  },
  icons: {
    icon: [
      { url: '/tulsi-leaf-mark.png', type: 'image/png' },
      { url: '/icon-192x192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512x512.png', sizes: '512x512', type: 'image/png' },
      { url: '/icon.svg', type: 'image/svg+xml' },
    ],
    shortcut: ['/icon-192x192.png'],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  openGraph: {
    title: 'Tulsi Greens — Attendance & Payroll',
    description:
      'Tulsi Greens — Smart Workforce Attendance & Payroll platform with live GPS geofencing, WebRTC selfie verification, dynamic manager permissions, and automated payroll management.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Tulsi Greens — Attendance & Payroll',
    description:
      'Tulsi Greens — Smart Workforce Attendance & Payroll platform with live GPS geofencing, WebRTC selfie verification, dynamic manager permissions, and automated payroll management.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body
        className="min-h-screen bg-[#06110C] text-[#F5F5F0] font-sans antialiased"
        suppressHydrationWarning
      >
        {children}
        <PWARegister />
      </body>
    </html>
  );
}
