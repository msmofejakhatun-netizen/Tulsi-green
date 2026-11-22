import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Tulsi Green — Attendance & Payroll',
  description:
    'Tulsi Green — Smart Attendance & Payroll platform with live GPS geofencing, WebRTC selfie verification, dynamic manager permissions, and automated payroll management.',
  openGraph: {
    title: 'Tulsi Green — Attendance & Payroll',
    description:
      'Tulsi Green — Smart Attendance & Payroll platform with live GPS geofencing, WebRTC selfie verification, dynamic manager permissions, and automated payroll management.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Tulsi Green — Attendance & Payroll',
    description:
      'Tulsi Green — Smart Attendance & Payroll platform with live GPS geofencing, WebRTC selfie verification, dynamic manager permissions, and automated payroll management.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 font-sans antialiased" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
