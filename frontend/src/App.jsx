import { lazy, Suspense, useEffect } from 'react';
import Background from './components/Background.jsx';
import Cursor from './components/Cursor.jsx';
import ScrollProgress from './components/ScrollProgress.jsx';
import Navbar from './components/Navbar.jsx';
import Hero from './sections/Hero.jsx';
import LiveDemo from './sections/LiveDemo.jsx';
import WaveDivider from './components/WaveDivider.jsx';
import { useRouter } from './context/RouterContext.jsx';

const loadHowItWorks = () => import('./sections/HowItWorks.jsx');
const loadSupportedGestures = () => import('./sections/SupportedGestures.jsx');
const loadModel = () => import('./sections/Model.jsx');
const loadTeam = () => import('./sections/Team.jsx');
const loadContactCTA = () => import('./sections/ContactCTA.jsx');
const loadFooter = () => import('./sections/Footer.jsx');

const HowItWorks = lazy(loadHowItWorks);
const SupportedGestures = lazy(loadSupportedGestures);
const Model = lazy(loadModel);
const Team = lazy(loadTeam);
const ContactCTA = lazy(loadContactCTA);
const Footer = lazy(loadFooter);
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

function SectionLoadingFallback() {
  return <div className="min-h-[320px]" aria-hidden="true" />;
}

export default function App() {
  const { path } = useRouter();
  const isContactPage = path === '/contact';
  const isAnalyticsPage = path === '/analytics';

  // Warm below-the-fold chunks during browser idle time so initial Hero/Demo render isn't delayed,
  // while smooth scrolling or hash jumps find sections already loaded.
  useEffect(() => {
    const preload = () => {
      loadHowItWorks();
      loadSupportedGestures();
      loadModel();
      loadTeam();
      loadContactCTA();
      loadFooter();
    };
    const id = typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function'
      ? window.requestIdleCallback(preload, { timeout: 400 })
      : setTimeout(preload, 200);
    return () => {
      if (typeof window !== 'undefined' && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(id);
      } else {
        clearTimeout(id);
      }
    };
  }, []);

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
            <Suspense fallback={<SectionLoadingFallback />}>
              <HowItWorks />
              <WaveDivider className="light-only-wave" flip={false} height={44} />
              <SupportedGestures />
              <WaveDivider className="light-only-wave" flip={true} height={44} />
              <Model />
              <WaveDivider className="light-only-wave" flip={false} height={44} />
              <Team />
              <WaveDivider className="light-only-wave" flip={true} height={44} />
              <ContactCTA />
            </Suspense>
          </>
        )}
      </main>

      <Suspense fallback={<div className="min-h-[120px]" aria-hidden="true" />}>
        <Footer />
      </Suspense>
    </div>
  );
}
