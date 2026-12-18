import type { Metadata, Viewport } from 'next';
import { Cormorant_Garamond, Inter } from 'next/font/google';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { SponsorBand } from '@/components/SponsorBand';
import { InstallApp } from '@/components/InstallApp';
import { token, api } from '@/lib/api';
import { SHARE_IMAGE } from '@/lib/seo';
import './globals.css';

const serif = Cormorant_Garamond({ subsets: ['latin'], weight: ['400', '500', '600'], style: ['normal', 'italic'], variable: '--font-serif', display: 'swap' });
const sans = Inter({ subsets: ['latin'], variable: '--font-sans', display: 'swap' });

export const metadata: Metadata = {
  metadataBase: new URL(process.env.SITE_URL ?? 'https://thenetdfw.com'),
  title: { default: 'THE NET | The Dallas–Fort Worth business network ecosystem', template: '%s | THE NET' },
  description: 'A business network ecosystem where Dallas–Fort Worth members place each other on their platforms and in front of each other\'s audiences.',
  icons: { icon: '/app-icon-192.png', apple: '/app-icon-192.png' },
  openGraph: { siteName: 'THE NET', type: 'website', locale: 'en_US', images: [SHARE_IMAGE] },
  twitter: { card: 'summary_large_image', images: ['/twitter-image'] },
  robots: process.env.PUBLIC_INDEXING === 'on' ? undefined : { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: '#04140f', width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const signedIn = !!(await token());
  const brand = await liveBrand();
  const sp = await api<{ sponsors: { name: string; slug: string; tierKey: string }[] }>('/v1/spotlight/sponsors/current', { auth: false });
  return (
    <html lang="en" className={`${serif.variable} ${sans.variable}`}>
      <body>
        {brand ? <style>{brand}</style> : null}
        <Header signedIn={signedIn} />
        <main id="main">{children}</main>
        <SponsorBand sponsors={sp.ok ? sp.data.sponsors : []} />
        <Footer />
        <InstallApp />
      </body>
    </html>
  );
}

// White label: when an administrator makes a brand version live, its checked colors and fonts replace the default design.
type Brand = { live: boolean; colors: { dark: string; accent: string; light: string; ink: string }; headingFont: string; bodyFont: string };
const HEX = /^#[0-9a-f]{6}$/i;
async function liveBrand() {
  const r = await api<{ brand: Brand }>('/v1/ecosystem/branding', { auth: false });
  if (!r.ok || !r.data.brand.live) return null;
  const { colors: c, headingFont, bodyFont } = r.data.brand;
  if (![c.dark, c.accent, c.light, c.ink].every(x => HEX.test(x))) return null;
  const font = (f: string) => f === 'Inter' ? "var(--font-sans), Inter, Arial, sans-serif" : f === 'Georgia' ? "Georgia, 'Times New Roman', serif" : f === 'system' ? 'system-ui, sans-serif' : "var(--font-serif), 'Cormorant Garamond', Georgia, serif";
  return `:root{--emerald-950:${c.dark};--gold-500:${c.accent};--ivory-100:${c.light};--ink:${c.ink};--serif:${font(headingFont)};--sans:${font(bodyFont)}}`;
}
