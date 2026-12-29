import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  Bell,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  UserRound,
  X,
} from 'lucide-react';
import clsx from 'clsx';
import { useAuthStore } from '../store/authStore';
import { useCartStore } from '../store/cartStore';
import { toast } from '../store/toastStore';
import { usePublicSettings, useCategories, useUnreadCount } from '../lib/hooks';
import { connectSocket } from '../lib/socket';
import { initials } from '../lib/format';
import SearchBox from './SearchBox';
import Toaster from './Toaster';

const NAV = [
  { to: '/products', label: 'Shop all' },
  { to: '/vendors', label: 'Makers' },
  { to: '/sell', label: 'Sell on Vendora' },
];

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [pathname]);
  return null;
}

export default function SiteLayout() {
  const { user, status, logout } = useAuthStore();
  const cartCount = useCartStore((state) => state.cart.summary.itemCount);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [menuOpen, setMenuOpen] = useState(false);

  const { data: settings } = usePublicSettings();
  const { data: categories = [] } = useCategories();
  const isAuthed = status === 'authenticated' && Boolean(user);
  const { data: unread = 0 } = useUnreadCount(isAuthed);

  // Live notifications and order updates pushed from the API/worker processes.
  useEffect(() => {
    if (!user) return undefined;
    const socket = connectSocket();
    const onNotification = (payload) => {
      if (payload?.title || payload?.message) toast.info(payload.message || '', payload.title || 'Update');
      queryClient.invalidateQueries({ queryKey: ['unread'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    };
    const onOrderUpdated = () => {
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['order'] });
      queryClient.invalidateQueries({ queryKey: ['vendor-orders'] });
      queryClient.invalidateQueries({ queryKey: ['vendor-order'] });
      queryClient.invalidateQueries({ queryKey: ['admin-orders'] });
    };
    socket.on('notification', onNotification);
    socket.on('order:updated', onOrderUpdated);
    return () => {
      socket.off('notification', onNotification);
      socket.off('order:updated', onOrderUpdated);
    };
  }, [user, queryClient]);

  const closeMenu = () => setMenuOpen(false);

  const handleLogout = async () => {
    setMenuOpen(false);
    await logout();
    toast.info('You have been signed out.', 'Signed out');
    navigate('/');
  };

  const dashboardLink =
    user?.role === 'vendor'
      ? { to: '/vendor', label: 'Vendor studio', icon: LayoutDashboard }
      : user?.role === 'admin'
        ? { to: '/admin', label: 'Admin', icon: ShieldCheck }
        : { to: '/account', label: 'My account', icon: UserRound };

  const DashboardIcon = dashboardLink.icon;

  return (
    <div className="flex min-h-dvh flex-col">
      <ScrollToTop />
      {settings?.announcement && (
        <div className="bg-forest-950 px-4 py-2 text-center text-[12.5px] font-medium text-ivory/90">
          <Sparkles className="mr-1.5 inline h-3.5 w-3.5 text-clay-300" aria-hidden="true" />
          {settings.announcement}
        </div>
      )}

      <header className="sticky top-0 z-50 border-b border-line/80 bg-ivory/90 backdrop-blur-md">
        <div className="container-page flex h-16 items-center gap-4 lg:h-[72px]">
          <Link to="/" className="flex shrink-0 items-baseline gap-0.5 font-display text-[28px] font-semibold tracking-tight text-forest-950" aria-label="Vendora home">
            Vendora<span className="text-clay-500">.</span>
          </Link>

          <nav className="ml-4 hidden items-center gap-1 lg:flex" aria-label="Primary">
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  clsx(
                    'rounded-full px-3.5 py-2 text-sm font-medium transition-colors',
                    isActive ? 'bg-sand text-forest-950' : 'text-ink/70 hover:bg-sand/60 hover:text-ink',
                  )
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="mx-auto hidden w-full max-w-sm md:block">
            <SearchBox />
          </div>

          <div className="ml-auto flex items-center gap-1.5 md:ml-0">
            {isAuthed && (
              <Link
                to="/notifications"
                className="relative flex h-10 w-10 items-center justify-center rounded-full text-ink/75 transition-colors hover:bg-sand hover:text-ink"
                aria-label={`Notifications${unread > 0 ? ` (${unread} unread)` : ''}`}
              >
                <Bell className="h-[19px] w-[19px]" />
                {unread > 0 && (
                  <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-clay-500 px-1 text-[10px] font-bold text-white">
                    {unread > 9 ? '9+' : unread}
                  </span>
                )}
              </Link>
            )}

            <Link
              to="/cart"
              className="relative flex h-10 w-10 items-center justify-center rounded-full text-ink/75 transition-colors hover:bg-sand hover:text-ink"
              aria-label={`Shopping bag${cartCount > 0 ? ` (${cartCount} items)` : ''}`}
              data-testid="cart-link"
            >
              <ShoppingBag className="h-[19px] w-[19px]" />
              {user?.role === 'customer' && cartCount > 0 && (
                <span className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-forest-900 px-1 text-[10px] font-bold text-ivory">
                  {cartCount > 9 ? '9+' : cartCount}
                </span>
              )}
            </Link>

            {isAuthed ? (
              <div className="hidden items-center gap-1 sm:flex">
                <Link
                  to={dashboardLink.to}
                  className="flex items-center gap-2 rounded-full py-1 pl-1 pr-3 text-sm font-semibold text-forest-950 transition-colors hover:bg-sand"
                  title={dashboardLink.label}
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-forest-900 text-[11px] font-bold text-ivory">
                    {initials(user.name)}
                  </span>
                  <span className="hidden xl:inline">{dashboardLink.label}</span>
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex h-10 w-10 items-center justify-center rounded-full text-ink/60 transition-colors hover:bg-sand hover:text-ink"
                  aria-label="Sign out"
                  title="Sign out"
                >
                  <LogOut className="h-[18px] w-[18px]" />
                </button>
              </div>
            ) : (
              <Link
                to="/login"
                className="hidden h-10 items-center rounded-full bg-forest-900 px-5 text-sm font-semibold text-ivory transition-colors hover:bg-forest-800 sm:inline-flex"
              >
                Sign in
              </Link>
            )}

            <button
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              className="flex h-10 w-10 items-center justify-center rounded-full text-ink/80 transition-colors hover:bg-sand lg:hidden"
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={menuOpen}
            >
              {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {menuOpen && (
          <div className="border-t border-line bg-cream px-4 pb-5 pt-4 lg:hidden">
            <SearchBox className="mb-4 md:hidden" />
            <nav className="flex flex-col gap-1" aria-label="Mobile">
              {NAV.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={closeMenu}
                  className={({ isActive }) =>
                    clsx(
                      'flex items-center justify-between rounded-xl px-3 py-2.5 text-[15px] font-medium',
                      isActive ? 'bg-sand text-forest-950' : 'text-ink/80 hover:bg-sand/60',
                    )
                  }
                >
                  {item.label}
                  <ArrowUpRight className="h-4 w-4 opacity-50" />
                </NavLink>
              ))}
              <div className="my-2 h-px bg-line" />
              {isAuthed ? (
                <>
                  <Link to={dashboardLink.to} onClick={closeMenu} className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[15px] font-medium text-ink/80 hover:bg-sand/60">
                    <DashboardIcon className="h-4 w-4" /> {dashboardLink.label}
                  </Link>
                  <Link to="/notifications" onClick={closeMenu} className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[15px] font-medium text-ink/80 hover:bg-sand/60">
                    <Bell className="h-4 w-4" /> Notifications {unread > 0 && <span className="rounded-full bg-clay-500 px-1.5 text-[11px] font-bold text-white">{unread}</span>}
                  </Link>
                  <button type="button" onClick={handleLogout} className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[15px] font-medium text-red-700 hover:bg-red-50">
                    <LogOut className="h-4 w-4" /> Sign out
                  </button>
                </>
              ) : (
                <Link to="/login" onClick={closeMenu} className="flex h-11 items-center justify-center rounded-full bg-forest-900 text-sm font-semibold text-ivory">
                  Sign in
                </Link>
              )}
            </nav>
          </div>
        )}
      </header>

      <main className="flex-1">
        <Outlet />
      </main>

      <footer className="mt-20 border-t border-line bg-cream">
        <div className="container-page grid gap-10 py-14 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div>
            <Link to="/" className="font-display text-[26px] font-semibold tracking-tight text-forest-950">
              Vendora<span className="text-clay-500">.</span>
            </Link>
            <p className="mt-3 max-w-xs text-sm leading-relaxed text-muted">
              A considered marketplace for independent makers — transparent pricing, secure payments and stock you can
              actually trust.
            </p>
            <div className="mt-5 flex flex-wrap gap-2 text-[11px] font-semibold text-forest-800">
              <span className="rounded-full border border-forest-100 bg-forest-50 px-3 py-1">Secure Razorpay payments</span>
              <span className="rounded-full border border-forest-100 bg-forest-50 px-3 py-1">Verified makers</span>
            </div>
          </div>

          <div>
            <p className="label-caps text-muted">Shop</p>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li>
                <Link to="/products" className="text-ink/75 transition-colors hover:text-forest-800">
                  All products
                </Link>
              </li>
              {categories.slice(0, 5).map((c) => (
                <li key={c.id}>
                  <Link to={`/products?category=${encodeURIComponent(c.slug)}`} className="text-ink/75 transition-colors hover:text-forest-800">
                    {c.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <p className="label-caps text-muted">Marketplace</p>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li>
                <Link to="/vendors" className="text-ink/75 transition-colors hover:text-forest-800">
                  Meet the makers
                </Link>
              </li>
              <li>
                <Link to="/sell" className="text-ink/75 transition-colors hover:text-forest-800">
                  Sell on Vendora
                </Link>
              </li>
              <li>
                <Link to="/cart" className="text-ink/75 transition-colors hover:text-forest-800">
                  Your bag
                </Link>
              </li>
              <li>
                <Link to="/orders" className="text-ink/75 transition-colors hover:text-forest-800">
                  Track an order
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <p className="label-caps text-muted">Help</p>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li>
                <Link to="/account" className="text-ink/75 transition-colors hover:text-forest-800">
                  Account & addresses
                </Link>
              </li>
              <li>
                <Link to="/notifications" className="text-ink/75 transition-colors hover:text-forest-800">
                  Notifications
                </Link>
              </li>
              {settings?.supportEmail && (
                <li>
                  <a href={`mailto:${settings.supportEmail}`} className="text-ink/75 transition-colors hover:text-forest-800">
                    {settings.supportEmail}
                  </a>
                </li>
              )}
            </ul>
          </div>
        </div>

        <div className="border-t border-line/70">
          <div className="container-page flex flex-col items-center justify-between gap-2 py-5 text-xs text-muted sm:flex-row">
            <p>© {new Date().getFullYear()} {settings?.platformName || 'Vendora'}. Crafted for independent makers.</p>
            <p className="flex items-center gap-1.5">
              <Package className="h-3.5 w-3.5" /> All prices in INR, inclusive of GST where shown
            </p>
          </div>
        </div>
      </footer>

      <Toaster />
    </div>
  );
}

/** Small helper used by page CTAs to decide where an authenticated user should go. */
export function useRoleLink() {
  const user = useAuthStore((state) => state.user);
  if (!user) return null;
  if (user.role === 'admin') return { to: '/admin', label: 'Open admin', icon: ShieldCheck };
  if (user.role === 'vendor') return { to: '/vendor', label: 'Open vendor studio', icon: Store };
  return null;
}
