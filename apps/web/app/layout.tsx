import type { Metadata, Viewport } from 'next';
import { Cormorant_Garamond, Inter } from 'next/font/google';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { token } from '@/lib/api';
import './globals.css';

const serif = Cormorant_Garamond({ subsets: ['latin'], weight: ['400', '500', '600'], style: ['normal', 'italic'], variable: '--font-serif', display: 'swap' });
const sans = Inter({ subsets: ['latin'], variable: '--font-sans', display: 'swap' });

export const metadata: Metadata = {
  metadataBase: new URL(process.env.SITE_URL ?? 'https://thenetdfw.com'),
  title: { default: 'THE NET | A private business club for Dallas–Fort Worth', template: '%s | THE NET' },
  description: 'A private business club where Dallas–Fort Worth owners are seen, referred and measured by the business they generate together.',
  robots: process.env.PUBLIC_INDEXING === 'on' ? undefined : { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: '#04140f', width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const signedIn = !!(await token());
  return (
    <html lang="en" className={`${serif.variable} ${sans.variable}`}>
      <body>
        <Header signedIn={signedIn} />
        <main id="main">{children}</main>
        <Footer />
      </body>
    </html>
  );
}
