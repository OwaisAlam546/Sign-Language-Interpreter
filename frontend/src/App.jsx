import { lazy, Suspense } from 'react';
import Background from './components/Background.jsx';
import Cursor from './components/Cursor.jsx';
import ScrollProgress from './components/ScrollProgress.jsx';
import Navbar from './components/Navbar.jsx';
import Hero from './sections/Hero.jsx';
import LiveDemo from './sections/LiveDemo.jsx';
import HowItWorks from './sections/HowItWorks.jsx';
import SupportedGestures from './sections/SupportedGestures.jsx';
import Model from './sections/Model.jsx';
import Team from './sections/Team.jsx';
import ContactCTA from './sections/ContactCTA.jsx';
import Footer from './sections/Footer.jsx';
import WaveDivider from './components/WaveDivider.jsx';
import { useRouter } from './context/RouterContext.jsx';

const ContactPage = lazy(() => import('./sections/ContactPage.jsx'));
const AnalyticsPage = lazy(() => import('./sections/AnalyticsPage.jsx'));

function RouteLoadingFallback() {
  return (
    <div
      className="flex min-h-[60vh] items-center justify-center pt-24 font-mono text-xs uppercase tracking-widest text-slate-400"
      role="status"
      aria-live="polite"
    >
      Loading view…
    </div>
  );
}

export default function App() {
  const { path } = useRouter();
  const isContactPage = path === '/contact';
  const isAnalyticsPage = path === '/analytics';

  return (
    <div className="noise relative min-h-screen overflow-x-clip text-[var(--text-main)]">
      <Background />
      <Cursor />
      <ScrollProgress />
      <Navbar />

      <main className="relative z-10">
        {isAnalyticsPage ? (
          <Suspense fallback={<RouteLoadingFallback />}>
            <AnalyticsPage />
          </Suspense>
        ) : isContactPage ? (
          <Suspense fallback={<RouteLoadingFallback />}>
            <ContactPage />
          </Suspense>
        ) : (
          <>
            <Hero />
            <WaveDivider className="light-only-wave" flip={false} height={44} />
            <LiveDemo />
            <WaveDivider className="light-only-wave" flip={true} height={44} />
            <HowItWorks />
            <WaveDivider className="light-only-wave" flip={false} height={44} />
            <SupportedGestures />
            <WaveDivider className="light-only-wave" flip={true} height={44} />
            <Model />
            <WaveDivider className="light-only-wave" flip={false} height={44} />
            <Team />
            <WaveDivider className="light-only-wave" flip={true} height={44} />
            <ContactCTA />
          </>
        )}
      </main>

      <Footer />
    </div>
  );
}

