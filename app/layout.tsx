import type { Metadata } from 'next';
import './globals.css';
import './navigation.css';
import './black-theme.css';
import './lab-theme.css';
import './tracker.css';
import './night.css';
export const metadata: Metadata = { referrer:'no-referrer', title:'CastLab · Research workspace', description:'A shared laboratory journal for chitosan–geopolymer research.' };
export default function Layout({children}:{children:React.ReactNode}) {
  return <html lang="en" data-theme="dark" suppressHydrationWarning><body>{children}</body></html>;
}
