import '@/styles/fonts.css';
import '@/styles/site.css';
import '@/styles/extra.css';
import '@/styles/admin.css';
import '@/styles/admin-extra.css';
import type { Metadata, Viewport } from 'next';
import { Sprite } from '@/components/Icon';
import { ADMIN_SPRITE } from '@/components/admin/sprite';

// The admin panel has its own root layout: none of the public site's header, footer or scripts.
export const metadata: Metadata = {
  title: 'Админ-панель — управление сайтом GTC',
  robots: { index: false, follow: false },
  icons: { icon: [{ url: '/favicon.svg', type: 'image/svg+xml' }, { url: '/favicon.ico', sizes: '32x32' }] },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#ffffff' };

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" data-theme="light">
      <body>
        <Sprite />
        <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" dangerouslySetInnerHTML={{ __html: ADMIN_SPRITE }} />
        {children}
      </body>
    </html>
  );
}
