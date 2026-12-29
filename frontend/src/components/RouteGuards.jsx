import { Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { useAuthStore, roleHome } from '../store/authStore';
import { PageLoader } from './ui';

/** Only allows safe, same-origin relative paths (prevents open redirects via ?next=). */
export function safeNext(next, fallback = '/') {
  if (typeof next !== 'string' || !next.startsWith('/') || next.startsWith('//')) return fallback;
  return next;
}

export function ProtectedRoute({ roles, children }) {
  const { user, status } = useAuthStore();
  const location = useLocation();

  if (status === 'loading') return <PageLoader label="Checking your session…" />;
  if (!user) {
    const next = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }
  if (roles && !roles.includes(user.role)) return <Navigate to={roleHome(user.role)} replace />;
  return children;
}

export function GuestOnly({ children }) {
  const { user, status } = useAuthStore();
  const [params] = useSearchParams();

  if (status === 'loading') return <PageLoader label="Checking your session…" />;
  if (user) return <Navigate to={safeNext(params.get('next'), roleHome(user.role))} replace />;
  return children;
}
