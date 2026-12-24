import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { ApiError, PASSWORD_CHANGE_EVENT, SESSION_ENDED_EVENT } from '../lib/api';
import { closeLiveUpdates } from '../lib/liveUpdates';
import { lazy, Suspense } from 'react';
import { Layout } from './components/Layout';
import { Toaster } from './components/ui/Toaster';
import { Login } from './components/Login';
import { SessionLock } from './components/SessionLock';
import { SessionTimeout } from './components/SessionTimeout';
import { ConfirmHost } from './components/common/ConfirmDialog';
import { fetchCurrentUser, type CurrentUserResponse, type LockedAccount } from './services/authApi';

const AdminDashboard = lazy(() => import('../admin/pages/AdminDashboard').then((module) => ({ default: module.AdminDashboard })));
const MemberDashboard = lazy(() => import('../member/pages/MemberDashboard').then((module) => ({ default: module.MemberDashboard })));
const MemberProfile = lazy(() => import('../member/pages/MemberProfile').then((module) => ({ default: module.MemberProfile })));
const LoanStatus = lazy(() => import('../member/pages/LoanStatus').then((module) => ({ default: module.LoanStatus })));
const Transaction = lazy(() => import('../member/pages/Transaction').then((module) => ({ default: module.Transaction })));
const MembershipManagement = lazy(() => import('../admin/pages/MembershipManagement').then((module) => ({ default: module.MembershipManagement })));
const LoansPayments = lazy(() => import('../admin/pages/LoansPayments').then((module) => ({ default: module.LoansPayments })));
const MachineryOperations = lazy(() => import('../admin/pages/MachineryOperations').then((module) => ({ default: module.MachineryOperations })));
const KadiwaStore = lazy(() => import('../admin/pages/KadiwaStore').then((module) => ({ default: module.KadiwaStore })));
const Analytics = lazy(() => import('../admin/pages/Analytics').then((module) => ({ default: module.Analytics })));
const OCRScanner = lazy(() => import('../admin/pages/OCRScanner').then((module) => ({ default: module.OCRScanner })));
const Settings = lazy(() => import('../admin/pages/Settings').then((module) => ({ default: module.Settings })));
const MemberSettings = lazy(() => import('../member/pages/MemberSettings').then((module) => ({ default: module.MemberSettings })));
const Savings = lazy(() => import('../admin/pages/Savings').then((module) => ({ default: module.Savings })));
const RentalBooking = lazy(() => import('../member/pages/RentalBooking').then((module) => ({ default: module.RentalBooking })));
const MemberAttendance = lazy(() => import('../member/pages/MemberAttendance').then((module) => ({ default: module.MemberAttendance })));
const MemberSavings = lazy(() => import('../member/pages/MemberSavings').then((module) => ({ default: module.MemberSavings })));
const MemberDues = lazy(() => import('../member/pages/MemberDues').then((module) => ({ default: module.MemberDues })));
const Dues = lazy(() => import('../admin/pages/Dues').then((module) => ({ default: module.Dues })));
const PayOnline = lazy(() => import('../member/pages/PayOnline').then((module) => ({ default: module.PayOnline })));
const OnlinePayments = lazy(() => import('../admin/pages/OnlinePayments').then((module) => ({ default: module.OnlinePayments })));
const AccountManagement = lazy(() => import('../admin/pages/AccountManagement').then((module) => ({ default: module.AccountManagement })));
const Reports = lazy(() => import('../admin/pages/Reports').then((module) => ({ default: module.Reports })));
const OperationRecord = lazy(() => import('../admin/pages/OperationRecord').then((module) => ({ default: module.OperationRecord })));
const Trucking = lazy(() => import('../admin/pages/OperationRecord').then((module) => ({ default: module.Trucking })));
const FinancialRecordRedirect = lazy(() => import('../admin/pages/OperationRecord').then((module) => ({ default: module.FinancialRecordRedirect })));
const Attendance = lazy(() => import('../admin/pages/Attendance').then((module) => ({ default: module.Attendance })));
// Cash Ledger: a module of its own (src/cash-ledger); this line, its route below and its sidebar item are all that link it in.
const CashLedger = lazy(() => import('../cash-ledger/CashLedger').then((module) => ({ default: module.CashLedger })));
const PatronageDividends = lazy(() => import('../admin/pages/PatronageDividends').then((module) => ({ default: module.PatronageDividends })));
const About = lazy(() => import('../app/components/About').then((module) => ({ default: module.About })));
const VendorHistory = lazy(() => import('../vendor/pages/VendorHistory').then((module) => ({ default: module.VendorHistory })));
const VendorActivity = lazy(() => import('../vendor/pages/VendorActivity').then((module) => ({ default: module.VendorActivity })));
const VendorAnalytics = lazy(() => import('../vendor/pages/VendorAnalytics').then((module) => ({ default: module.VendorAnalytics })));
const VendorKadiwa = lazy(() => import('../vendor/pages/VendorKadiwa').then((module) => ({ default: module.VendorKadiwa })));

/** vendor: a Kadiwa store vendor, who only sends the day's sales and expenses for review. */
export type UserRole = 'admin' | 'member' | 'vendor';

/** Where each role lands after signing in. */
export const homePath = (role: UserRole) => (role === 'admin' ? '/admin-dashboard' : role === 'vendor' ? '/vendor' : '/member-dashboard');
/** The app's role for the server's role on the account. */
export const roleFromServer = (role: string | undefined): UserRole | null => (role === 'ADMIN' ? 'admin' : role === 'MEMBER' ? 'member' : role === 'VENDOR' ? 'vendor' : null);

function RoleRoute({ userRole, allowedRole, children }: { userRole: UserRole; allowedRole: UserRole; children: ReactNode }) {
  return userRole === allowedRole ? children : <Navigate to={homePath(userRole)} replace />;
}

// While the server requires a password change, only Settings is reachable
// (the backend enforces the same rule on every API request).
function PasswordChangeGate({ required, children }: { required: boolean; children: ReactNode }) {
  const location = useLocation();
  if (required && location.pathname !== '/settings') return <Navigate to="/settings" replace />;
  return children;
}

export default function App() {
  const [userRole, setUserRole] = useState<UserRole>('member');
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [mustChangePassword, setMustChangePassword] = useState(false);
  // Why the last session ended (e.g. inactivity), shown on the login page.
  const [loginNotice, setLoginNotice] = useState<string | null>(null);
  // The page was opened or refreshed while the session is locked (20 minutes
  // without activity): the lock screen first, then the same page.
  const [lockedAccount, setLockedAccount] = useState<LockedAccount | null>(null);
  // Signed in, or locked: an ended session is worth telling the person about.
  const signedInRef = useRef(false);

  useEffect(() => {
    signedInRef.current = isAuthenticated || lockedAccount !== null;
  }, [isAuthenticated, lockedAccount]);

  // What the server says about this browser's session.
  const applyCurrentUser = ({ user, code, message, locked }: CurrentUserResponse) => {
    const role = roleFromServer(user?.role);
    if (role) {
      setUserRole(role);
      setMustChangePassword(Boolean(user?.must_change_password));
      setLockedAccount(null);
      setIsAuthenticated(true);
    } else if (code === 'SESSION_LOCKED' && locked) {
      setLockedAccount(locked);
    } else if (code === 'SESSION_IDLE_TIMEOUT' && message) {
      // Reopened or refreshed after a server without the lock screen ended the session.
      setLoginNotice(message);
    }
  };

  // Unlocked from the lock screen shown at page load: open the page that was asked for.
  const openAfterUnlock = () => {
    fetchCurrentUser()
      .then((result) => {
        if (roleFromServer(result.user?.role)) applyCurrentUser(result);
        else window.location.reload();
      })
      .catch(() => window.location.reload());
  };

  useEffect(() => {
    fetchCurrentUser()
      .then(applyCurrentUser)
      .catch((error) => {
        setIsAuthenticated(false);
        // A server that still answers 401 when signed out (before this change was deployed).
        if (error instanceof ApiError && error.code === 'SESSION_IDLE_TIMEOUT') setLoginNotice(error.message);
      })
      .finally(() => setIsAuthReady(true));
  }, []);

  useEffect(() => {
    const onSessionEnded = (event: Event) => {
      const message = (event as CustomEvent<string>).detail || 'Your session has ended. Please sign in again.';
      closeLiveUpdates();
      if (signedInRef.current) {
        toast.error(message);
        setLoginNotice(message);
      }
      setIsAuthenticated(false);
      setLockedAccount(null);
      setMustChangePassword(false);
    };
    const onPasswordChangeRequired = () => setMustChangePassword(true);
    window.addEventListener(SESSION_ENDED_EVENT, onSessionEnded);
    window.addEventListener(PASSWORD_CHANGE_EVENT, onPasswordChangeRequired);
    return () => {
      window.removeEventListener(SESSION_ENDED_EVENT, onSessionEnded);
      window.removeEventListener(PASSWORD_CHANGE_EVENT, onPasswordChangeRequired);
    };
  }, []);

  const handleLogin = (role: UserRole, requiresPasswordChange: boolean) => {
    setUserRole(role);
    setMustChangePassword(requiresPasswordChange);
    setLoginNotice(null);
    setIsAuthenticated(true);
  };

  if (!isAuthReady) return null;

  if (lockedAccount && !isAuthenticated) {
    return (
      <>
        <Toaster />
        <SessionLock
          displayName={lockedAccount.display_name}
          username={lockedAccount.username}
          idleMinutes={Math.round(lockedAccount.idleTimeoutSeconds / 60)}
          onUnlocked={openAfterUnlock}
        />
      </>
    );
  }

  return (
    <BrowserRouter>
      <Toaster />
      <ConfirmHost />
      {/* A Kadiwa vendor stays signed in until they log out: never locked for inactivity. */}
      {isAuthenticated && userRole !== 'vendor' && <SessionTimeout />}
      <Suspense fallback={<div className="flex min-h-screen items-center justify-center text-sm text-gray-500">Loading...</div>}>
        <Routes>
        <Route
          path="/"
          element={
            isAuthenticated ? (
              <Navigate to={homePath(userRole)} replace />
            ) : (
              <Login onLogin={handleLogin} notice={loginNotice} />
            )
          }
        />
        <Route path="/reset-password" element={<Login onLogin={handleLogin} notice={loginNotice} />} />
        <Route
          path="/login"
          element={
            isAuthenticated ? (
              <Navigate to={homePath(userRole)} replace />
            ) : (
              <Login onLogin={handleLogin} notice={loginNotice} />
            )
          }
        />
        {/* A Kadiwa vendor has the sidebar too, with their one page: the day's sales form. */}
        <Route element={isAuthenticated ? <PasswordChangeGate required={mustChangePassword}><Layout userRole={userRole} setUserRole={setUserRole} setIsAuthenticated={setIsAuthenticated} /></PasswordChangeGate> : <Navigate to="/login" replace />}>
          <Route path="/vendor" element={<RoleRoute userRole={userRole} allowedRole="vendor"><VendorKadiwa /></RoleRoute>} />
          <Route path="/vendor/analytics" element={<RoleRoute userRole={userRole} allowedRole="vendor"><VendorAnalytics /></RoleRoute>} />
          <Route path="/vendor/history" element={<RoleRoute userRole={userRole} allowedRole="vendor"><VendorHistory /></RoleRoute>} />
          <Route path="/vendor/activity" element={<RoleRoute userRole={userRole} allowedRole="vendor"><VendorActivity /></RoleRoute>} />
          <Route path="/admin-dashboard" element={<RoleRoute userRole={userRole} allowedRole="admin"><AdminDashboard /></RoleRoute>} />
          <Route path="/dashboard" element={<RoleRoute userRole={userRole} allowedRole="admin"><AdminDashboard /></RoleRoute>} />
          {/* About: Mission & Vision, the organizational chart, and the policy and legal documents. Administrators edit it. */}
          <Route path="/about" element={userRole === 'vendor' ? <Navigate to="/vendor" replace /> : <About editable={userRole === 'admin'} />} />
          <Route path="/admin/chart" element={<Navigate to="/about?tab=chart" replace />} />
          <Route path="/admin/accounts" element={<RoleRoute userRole={userRole} allowedRole="admin"><AccountManagement /></RoleRoute>} />
          <Route path="/member-dashboard" element={<RoleRoute userRole={userRole} allowedRole="member"><MemberDashboard userRole={userRole} /></RoleRoute>} />
          <Route path="/member-profile" element={<RoleRoute userRole={userRole} allowedRole="member"><MemberProfile userRole={userRole} /></RoleRoute>} />
          <Route path="/loan-status" element={<RoleRoute userRole={userRole} allowedRole="member"><LoanStatus userRole={userRole} /></RoleRoute>} />
          <Route path="/transaction" element={<RoleRoute userRole={userRole} allowedRole="member"><Transaction userRole={userRole} /></RoleRoute>} />
          <Route path="/rental-booking" element={<RoleRoute userRole={userRole} allowedRole="member"><RentalBooking userRole={userRole} /></RoleRoute>} />
          <Route path="/activity-log" element={<RoleRoute userRole={userRole} allowedRole="member"><Navigate to="/settings?tab=activity" replace /></RoleRoute>} />
          <Route path="/membership" element={<RoleRoute userRole={userRole} allowedRole="admin"><MembershipManagement userRole={userRole} /></RoleRoute>} />
          <Route path="/attendance" element={<RoleRoute userRole={userRole} allowedRole="admin"><Attendance userRole={userRole} /></RoleRoute>} />
          <Route path="/loans" element={<RoleRoute userRole={userRole} allowedRole="admin"><LoansPayments userRole={userRole} /></RoleRoute>} />
          <Route path="/machinery" element={<RoleRoute userRole={userRole} allowedRole="admin"><MachineryOperations userRole={userRole} /></RoleRoute>} />
          <Route path="/kadiwa" element={<RoleRoute userRole={userRole} allowedRole="admin"><KadiwaStore userRole={userRole} /></RoleRoute>} />
          <Route path="/analytics" element={<RoleRoute userRole={userRole} allowedRole="admin"><Analytics userRole={userRole} /></RoleRoute>} />
          <Route path="/reports" element={<RoleRoute userRole={userRole} allowedRole="admin"><Reports /></RoleRoute>} />
          <Route path="/ocr" element={<RoleRoute userRole={userRole} allowedRole="admin"><OCRScanner userRole={userRole} /></RoleRoute>} />
          <Route path="/admin/savings" element={<RoleRoute userRole={userRole} allowedRole="admin"><Savings userRole={userRole} view="total" /></RoleRoute>} />
          <Route path="/admin/dues" element={<RoleRoute userRole={userRole} allowedRole="admin"><Dues /></RoleRoute>} />
          <Route path="/member/dues" element={<RoleRoute userRole={userRole} allowedRole="member"><MemberDues /></RoleRoute>} />
          <Route path="/member/pay-online" element={<RoleRoute userRole={userRole} allowedRole="member"><PayOnline /></RoleRoute>} />
          <Route path="/admin/online-payments" element={<RoleRoute userRole={userRole} allowedRole="admin"><OnlinePayments /></RoleRoute>} />
          <Route path="/operation-record" element={<RoleRoute userRole={userRole} allowedRole="admin"><OperationRecord /></RoleRoute>} />
          <Route path="/trucking" element={<RoleRoute userRole={userRole} allowedRole="admin"><Trucking /></RoleRoute>} />
          {/* The old Financial Record addresses: ?record=trucking goes to Trucking, the rest to Operation Record. */}
          <Route path="/financial-record" element={<RoleRoute userRole={userRole} allowedRole="admin"><FinancialRecordRedirect /></RoleRoute>} />
          <Route path="/admin/financial-record" element={<RoleRoute userRole={userRole} allowedRole="admin"><FinancialRecordRedirect /></RoleRoute>} />
          <Route path="/cash-ledger/*" element={<RoleRoute userRole={userRole} allowedRole="admin"><CashLedger /></RoleRoute>} />
          <Route path="/patronage-dividends" element={<RoleRoute userRole={userRole} allowedRole="admin"><PatronageDividends /></RoleRoute>} />
          <Route path="/admin/dashboard" element={<RoleRoute userRole={userRole} allowedRole="admin"><AdminDashboard /></RoleRoute>} />
          <Route path="/admin/members" element={<RoleRoute userRole={userRole} allowedRole="admin"><MembershipManagement userRole={userRole} /></RoleRoute>} />
          <Route path="/admin/attendance" element={<RoleRoute userRole={userRole} allowedRole="admin"><Attendance userRole={userRole} /></RoleRoute>} />
          <Route path="/admin/loans" element={<RoleRoute userRole={userRole} allowedRole="admin"><LoansPayments userRole={userRole} /></RoleRoute>} />
          <Route path="/admin/machinery" element={<RoleRoute userRole={userRole} allowedRole="admin"><MachineryOperations userRole={userRole} /></RoleRoute>} />
          <Route path="/admin/kadiwa" element={<RoleRoute userRole={userRole} allowedRole="admin"><KadiwaStore userRole={userRole} /></RoleRoute>} />
          <Route path="/admin/analytics" element={<RoleRoute userRole={userRole} allowedRole="admin"><Analytics userRole={userRole} /></RoleRoute>} />
          <Route path="/admin/reports" element={<RoleRoute userRole={userRole} allowedRole="admin"><Reports /></RoleRoute>} />
          <Route path="/admin/ocr" element={<RoleRoute userRole={userRole} allowedRole="admin"><OCRScanner userRole={userRole} /></RoleRoute>} />
          <Route path="/admin/settings" element={<RoleRoute userRole={userRole} allowedRole="admin"><Settings userRole={userRole} /></RoleRoute>} />
          <Route path="/member/dashboard" element={<RoleRoute userRole={userRole} allowedRole="member"><MemberDashboard userRole={userRole} /></RoleRoute>} />
          <Route path="/member/profile" element={<RoleRoute userRole={userRole} allowedRole="member"><MemberProfile userRole={userRole} /></RoleRoute>} />
          <Route path="/member/loans" element={<RoleRoute userRole={userRole} allowedRole="member"><LoanStatus userRole={userRole} /></RoleRoute>} />
          <Route path="/member/transactions" element={<RoleRoute userRole={userRole} allowedRole="member"><Transaction userRole={userRole} /></RoleRoute>} />
          <Route path="/member/rental-booking" element={<RoleRoute userRole={userRole} allowedRole="member"><RentalBooking userRole={userRole} /></RoleRoute>} />
          <Route path="/member/attendance" element={<RoleRoute userRole={userRole} allowedRole="member"><MemberAttendance /></RoleRoute>} />
          <Route path="/member/savings" element={<RoleRoute userRole={userRole} allowedRole="member"><MemberSavings /></RoleRoute>} />
          <Route path="/member/settings" element={<RoleRoute userRole={userRole} allowedRole="member"><MemberSettings mustChangePassword={mustChangePassword} /></RoleRoute>} />
          <Route path="/settings" element={userRole === 'vendor' ? <Navigate to="/vendor" replace /> : userRole === 'admin' ? <Settings userRole={userRole} mustChangePassword={mustChangePassword} /> : <MemberSettings mustChangePassword={mustChangePassword} />} />
        </Route>
        <Route path="*" element={<Navigate to={isAuthenticated ? homePath(userRole) : '/login'} replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
