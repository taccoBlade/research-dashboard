import type { Metadata } from 'next';
import './globals.css';
import './navigation.css';
import './black-theme.css';
import './lab-theme.css';
import './tracker.css';
export const metadata: Metadata = { title:'CastLab · Research workspace', description:'A shared laboratory journal for chitosan–geopolymer research.' };
export default function Layout({children}:{children:React.ReactNode}) {
  return <html lang="en" data-theme="light" suppressHydrationWarning><body>{children}</body></html>;
}
