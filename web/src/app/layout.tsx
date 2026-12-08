import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'LabGuard Admin Dashboard',
  description: 'Centralized Windows Kiosk & Laboratory Management System',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
