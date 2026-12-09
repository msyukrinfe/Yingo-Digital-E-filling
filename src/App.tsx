import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { PWAProvider } from './contexts/PWAContext';
import { isFirebaseConfigured } from './services/firebase';
import { ErrorBoundary } from './components/feedback/ErrorBoundary';
import { ConfigRequiredView } from './components/ui/ConfigRequiredView';
import { PWAStatusBanners } from './components/pwa/PWAStatusBanners';
import { AuthPage } from './features/auth/AuthPage';
import { AccountStatusGate } from './features/auth/AccountStatusGate';
import { AppLayout } from './layouts/AppLayout';
import type { UserRole } from './types/saraban';

const DashboardPage = lazy(() =>
  import('./features/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const InboundPage = lazy(() =>
  import('./features/inbound/InboundPage').then((m) => ({ default: m.InboundPage }))
);
const OutboundPage = lazy(() =>
  import('./features/outbound/OutboundPage').then((m) => ({ default: m.OutboundPage }))
);
const OrdersPage = lazy(() =>
  import('./features/orders/OrdersPage').then((m) => ({ default: m.OrdersPage }))
);
const CertificatesPage = lazy(() =>
  import('./features/certificates/CertificatesPage').then((m) => ({ default: m.CertificatesPage }))
);
const DiplomasPage = lazy(() =>
  import('./features/diplomas/DiplomasPage').then((m) => ({ default: m.DiplomasPage }))
);
const TasksPage = lazy(() =>
  import('./features/tasks/TasksPage').then((m) => ({ default: m.TasksPage }))
);
const ArchivePage = lazy(() =>
  import('./features/archive/ArchivePage').then((m) => ({ default: m.ArchivePage }))
);
const StaffDirectoryPage = lazy(() =>
  import('./features/staff/StaffDirectoryPage').then((m) => ({ default: m.StaffDirectoryPage }))
);
const ReportsPage = lazy(() =>
  import('./features/reports/ReportsPage').then((m) => ({ default: m.ReportsPage }))
);
const NotificationsPage = lazy(() =>
  import('./features/notifications/NotificationsPage').then((m) => ({
    default: m.NotificationsPage,
  }))
);
const AdminPage = lazy(() =>
  import('./features/administration/AdminPage').then((m) => ({ default: m.AdminPage }))
);

function RouteLoading() {
  return (
    <div className="p-16 flex items-center justify-center gap-2 text-slate-500">
      <Loader2 className="w-5 h-5 animate-spin text-[#1E3A8A]" />
      <span>กำลังโหลดหน้าจอ...</span>
    </div>
  );
}

function RoleGuard({ roles, children }: { roles: UserRole[]; children: React.ReactNode }) {
  const { hasAnyRole } = useAuth();
  if (!hasAnyRole(roles)) {
    return <Navigate to="/dashboard" replace />;
  }
  return <>{children}</>;
}

function AuthenticatedShell() {
  const { authReady, firebaseUser } = useAuth();

  if (!isFirebaseConfigured) {
    return <ConfigRequiredView />;
  }

  if (!authReady) {
    return (
      <div className="min-h-[100dvh] bg-[#F1F5F9] flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-slate-600 text-sm">
          <Loader2 className="w-5 h-5 animate-spin text-[#1E3A8A]" />
          <span>กำลังตรวจสอบสถานะการเข้าสู่ระบบ...</span>
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <Routes>
        <Route path="/login" element={<AuthPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  return (
    <AccountStatusGate>
      <AppLayout>
        <Suspense fallback={<RouteLoading />}>
          <Routes>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/inbound" element={<InboundPage />} />
            <Route path="/outbound" element={<OutboundPage />} />
            <Route path="/orders" element={<OrdersPage />} />
            <Route path="/certificates" element={<CertificatesPage />} />
            <Route path="/diplomas" element={<DiplomasPage />} />
            <Route path="/tasks" element={<TasksPage />} />
            <Route path="/archive" element={<ArchivePage />} />
            <Route path="/staff" element={<StaffDirectoryPage />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route
              path="/admin"
              element={
                <RoleGuard roles={['SYSTEM_ADMIN']}>
                  <AdminPage />
                </RoleGuard>
              }
            />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </Suspense>
      </AppLayout>
    </AccountStatusGate>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <PWAProvider>
        <BrowserRouter>
          <AuthProvider>
            <AuthenticatedShell />
            <PWAStatusBanners />
          </AuthProvider>
        </BrowserRouter>
      </PWAProvider>
    </ErrorBoundary>
  );
}
