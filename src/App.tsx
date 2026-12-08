import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LanguageProvider, useLanguage } from './contexts/LanguageContext';
import { ToastProvider, useToastContext } from './contexts/ToastContext';
import { ProtectedRoute } from './components/ProtectedRoute';
import { OwnerRoute } from './components/OwnerRoute';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MobileTopNav } from './components/MobileTopNav';
import { TopNav } from './components/TopNav';
import { BottomNav } from './components/BottomNav';
import { QuickActionsProvider } from './components/QuickActionsContext';
import { Loading } from './components/Loading';
import { OfflineIndicator } from './components/OfflineIndicator';
import { Home } from './pages/Home';
import { DocumentMeta } from './components/DocumentMeta';
import { initSyncManager, onSyncFlush } from './lib/syncManager';
import { supabase } from './lib/supabase';

// Route-level code splitting: only the shell + Home load up front (stage 18 performance budget).
const named = <K extends string>(load: () => Promise<Record<K, React.ComponentType>>, name: K) =>
  lazy(() => load().then((m) => ({ default: m[name] })));
const Landing = named(() => import('./pages/Landing'), 'Landing');
const Invoices = named(() => import('./pages/Invoices'), 'Invoices');
const Clients = named(() => import('./pages/Clients'), 'Clients');
const Account = named(() => import('./pages/Account'), 'Account');
const Paywall = named(() => import('./pages/Paywall'), 'Paywall');
const Language = named(() => import('./pages/Language'), 'Language');
const PrivacyPolicy = named(() => import('./pages/PrivacyPolicy'), 'PrivacyPolicy');
const TermsOfService = named(() => import('./pages/TermsOfService'), 'TermsOfService');
const Settings = lazy(() => import('./pages/Settings'));
const Receipts = lazy(() => import('./pages/Receipts'));
const InvoiceForm = lazy(() =>
  import('./pages/InvoiceForm').then((module) => ({ default: module.InvoiceForm }))
);
const InvoiceView = lazy(() =>
  import('./pages/InvoiceView').then((module) => ({ default: module.InvoiceView }))
);
const ClientForm = lazy(() =>
  import('./pages/ClientForm').then((module) => ({ default: module.ClientForm }))
);
const ClientDetail = lazy(() => import('./pages/ClientDetail'));
const Onboarding = lazy(() =>
  import('./pages/Onboarding').then((module) => ({ default: module.Onboarding }))
);
const ClientInvoices = lazy(() =>
  import('./pages/ClientInvoices').then((module) => ({ default: module.ClientInvoices }))
);
const ReceiptForm = lazy(() => import('./pages/ReceiptForm'));
const PdfCreator = lazy(() => import('./pages/PdfCreator'));
const ScanReceipt = lazy(() => import('./pages/ScanReceipt'));
const Prices = lazy(() => import('./pages/Prices'));
const Calculator = lazy(() => import('./pages/Calculator'));
const CalculatorPage = lazy(() => import('./features/calculator/CalculatorPage'));
const Expenses = lazy(() => import('./pages/Expenses'));
const Payments = lazy(() => import('./pages/Payments'));
const Projects = lazy(() => import('./pages/Projects'));
const ProjectDetail = lazy(() => import('./pages/ProjectDetail'));
const Owner = lazy(() => import('./pages/Owner'));
const Contact = lazy(() => import('./pages/Contact'));
const Chat = lazy(() => import('./pages/Chat'));
const FinanceHome = lazy(() => import('./features/finance/FinanceHome'));
const CalendarPage = lazy(() => import('./features/calendar/CalendarPage'));
const ArchivePage = lazy(() => import('./features/archive/ArchivePage'));
const ProfileHome = lazy(() => import('./features/profile/ProfileHome'));
const PersonalProfilePage = lazy(() => import('./features/profile/PersonalProfilePage'));
const SecurityPage = lazy(() => import('./features/auth/SecurityPage'));
const LoginPage = lazy(() => import('./features/auth/LoginPage'));
const SignupPage = lazy(() => import('./features/auth/SignupPage'));
const ForgotPasswordPage = lazy(() => import('./features/auth/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('./features/auth/ResetPasswordPage'));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      gcTime: 24 * 60 * 60 * 1000,
      retry: (failureCount) => {
        if (!navigator.onLine) return false;
        return failureCount < 2;
      },
      networkMode: 'offlineFirst',
    },
    mutations: {
      networkMode: 'offlineFirst',
    },
  },
});

function SyncInit() {
  const { showSuccess } = useToastContext();

  useEffect(() => {
    onSyncFlush((count) => {
      showSuccess(`${count} ${count === 1 ? 'зміну синхронізовано' : 'змін синхронізовано'}`);
      queryClient.invalidateQueries();
    });

    initSyncManager();
  }, [showSuccess]);

  return null;
}

function RootPage() {
  const [loading, setLoading] = React.useState(true);
  const [authenticated, setAuthenticated] = React.useState(false);

  React.useEffect(() => {
    (async () => {
      const { data } = await supabase.auth.getSession();
      setAuthenticated(!!data.session);
      setLoading(false);
    })();

    const { data: listener } = supabase.auth.onAuthStateChange((_, session) => {
      setAuthenticated(!!session);
    });

    return () => listener.subscription.unsubscribe();
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: 'var(--cpc-bg)' }}>
        <div className="text-xl" style={{ color: 'var(--cpc-text)' }}>Завантаження...</div>
      </div>
    );
  }

  if (!authenticated) {
    return <Landing />;
  }

  return (
    <>
      <QuickActionsProvider>
        <TopNav />
        <MobileTopNav />
        <div className="cpc-app-main print:pt-0 print:pb-0">
          <Home />
        </div>
        <BottomNav />
      </QuickActionsProvider>
    </>
  );
}

function AppContent() {
  const location = useLocation();
  const { language } = useLanguage();

  const isPublicAuthPage =
    location.pathname === '/login' ||
    location.pathname === '/signup' ||
    location.pathname === '/forgot-password' ||
    location.pathname === '/reset-password' ||
    location.pathname === '/onboarding' ||
    location.pathname === '/privacy' ||
    location.pathname === '/terms';

  const isRoot = location.pathname === '/';
  const hideChrome =
    isPublicAuthPage ||
    location.pathname === '/pdf-creator' ||
    isRoot;

  const showAppChrome = !hideChrome;

  return (
    <div className="min-h-screen min-h-[100dvh] w-full max-w-[100vw] overflow-x-clip" style={{ background: 'var(--cpc-page)' }} key={language}>
      <DocumentMeta />
      <SyncInit />
      <OfflineIndicator />

      <QuickActionsProvider>
      {showAppChrome && (
        <ProtectedRoute>
          <>
            <TopNav />
            <MobileTopNav />
            <BottomNav />
          </>
        </ProtectedRoute>
      )}

      <div
        className={
          showAppChrome
            ? 'cpc-app-main print:pt-0 print:pb-0'
            : 'w-full min-w-0 max-w-[100vw] overflow-x-clip'
        }
      >
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/onboarding" element={<Onboarding />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/signup" element={<SignupPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/privacy" element={<PrivacyPolicy />} />
            <Route path="/terms" element={<TermsOfService />} />
            <Route path="/" element={<RootPage />} />

            <Route path="/invoices" element={<ProtectedRoute><Invoices /></ProtectedRoute>} />
            <Route path="/invoices/new" element={<ProtectedRoute><InvoiceForm /></ProtectedRoute>} />
            <Route path="/invoices/:id/edit" element={<ProtectedRoute><InvoiceForm /></ProtectedRoute>} />
            <Route path="/invoices/:id" element={<ProtectedRoute><InvoiceForm /></ProtectedRoute>} />
            <Route path="/invoices/:id/view" element={<ProtectedRoute><InvoiceView /></ProtectedRoute>} />
            <Route path="/invoices/:id/preview" element={<ProtectedRoute><InvoiceView /></ProtectedRoute>} />

            <Route path="/clients" element={<ProtectedRoute><Clients /></ProtectedRoute>} />
            <Route path="/clients/new" element={<ProtectedRoute><ClientForm /></ProtectedRoute>} />
            <Route path="/clients/:id/edit" element={<ProtectedRoute><ClientForm /></ProtectedRoute>} />
            <Route path="/clients/:id/invoices" element={<ProtectedRoute><ClientInvoices /></ProtectedRoute>} />
            <Route path="/clients/:id" element={<ProtectedRoute><ClientDetail /></ProtectedRoute>} />

            <Route path="/receipts" element={<ProtectedRoute><Receipts /></ProtectedRoute>} />
            <Route path="/scan" element={<ProtectedRoute><ScanReceipt /></ProtectedRoute>} />
            <Route path="/scanner" element={<Navigate to="/scan" replace />} />
            <Route path="/receipt/:id" element={<ProtectedRoute><ReceiptForm /></ProtectedRoute>} />
            <Route path="/pdf-creator" element={<ProtectedRoute><PdfCreator /></ProtectedRoute>} />
            <Route path="/prices" element={<ProtectedRoute><Prices /></ProtectedRoute>} />
            <Route path="/calculator" element={<ProtectedRoute><CalculatorPage /></ProtectedRoute>} />
            <Route path="/calculator/quick" element={<ProtectedRoute><Calculator /></ProtectedRoute>} />
            <Route path="/expenses" element={<ProtectedRoute><Expenses /></ProtectedRoute>} />
            <Route path="/payments" element={<ProtectedRoute><Payments /></ProtectedRoute>} />
            <Route path="/projects" element={<ProtectedRoute><Projects /></ProtectedRoute>} />
            <Route path="/projects/:id" element={<ProtectedRoute><ProjectDetail /></ProtectedRoute>} />
            <Route path="/calendar" element={<ProtectedRoute><CalendarPage /></ProtectedRoute>} />
            <Route path="/contact" element={<ProtectedRoute><Contact /></ProtectedRoute>} />
            <Route path="/chat" element={<ProtectedRoute><Chat /></ProtectedRoute>} />
            <Route path="/community" element={<Navigate to="/chat" replace />} />
            <Route
              path="/owner"
              element={
                <ProtectedRoute>
                  <OwnerRoute>
                    <Owner />
                  </OwnerRoute>
                </ProtectedRoute>
              }
            />

            <Route path="/finance" element={<ProtectedRoute><FinanceHome /></ProtectedRoute>} />
            <Route path="/profile" element={<ProtectedRoute><ProfileHome /></ProtectedRoute>} />
            <Route path="/profile/personal" element={<ProtectedRoute><PersonalProfilePage /></ProtectedRoute>} />
            <Route path="/profile/security" element={<ProtectedRoute><SecurityPage /></ProtectedRoute>} />
            <Route path="/profile/archive" element={<ProtectedRoute><ArchivePage /></ProtectedRoute>} />
            <Route path="/account" element={<ProtectedRoute><Account /></ProtectedRoute>} />
            <Route path="/language" element={<ProtectedRoute><Language /></ProtectedRoute>} />
            <Route path="/settings" element={<ProtectedRoute><Settings /></ProtectedRoute>} />
            <Route path="/paywall" element={<ProtectedRoute><Paywall /></ProtectedRoute>} />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </div>
      </QuickActionsProvider>
    </div>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <LanguageProvider>
        <ToastProvider>
          <BrowserRouter>
            <ErrorBoundary>
              <AppContent />
            </ErrorBoundary>
          </BrowserRouter>
        </ToastProvider>
      </LanguageProvider>
    </QueryClientProvider>
  );
}