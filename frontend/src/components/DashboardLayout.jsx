import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import {
  BadgePercent,
  BarChart3,
  Bell,
  Boxes,
  ClipboardList,
  Cog,
  FileClock,
  FolderTree,
  LayoutGrid,
  LogOut,
  MessageSquareWarning,
  PackageCheck,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Star,
  Store,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { useUnreadCount } from '../lib/hooks';
import { initials } from '../lib/format';
import { toast } from '../store/toastStore';
import { useCartStore } from '../store/cartStore';
import { disconnectSocket } from '../lib/socket';

export const VENDOR_NAV = [
  { to: '/vendor', label: 'Overview', icon: BarChart3, end: true },
  { to: '/vendor/products', label: 'Products', icon: PackageCheck },
  { to: '/vendor/inventory', label: 'Inventory', icon: Boxes },
  { to: '/vendor/orders', label: 'Orders', icon: ClipboardList },
  { to: '/vendor/profile', label: 'Storefront', icon: Store },
];

export const ADMIN_NAV = [
  {
    section: 'Overview',
    items: [{ to: '/admin', label: 'Dashboard', icon: LayoutGrid, end: true }],
  },
  {
    section: 'Marketplace',
    items: [
      { to: '/admin/vendor-applications', label: 'Vendor applications', icon: Store },
      { to: '/admin/vendors', label: 'Vendors', icon: PackageCheck },
      { to: '/admin/products', label: 'Product moderation', icon: ShieldCheck },
      { to: '/admin/categories', label: 'Categories', icon: FolderTree },
      { to: '/admin/reviews', label: 'Reviews', icon: Star },
    ],
  },
  {
    section: 'Commerce',
    items: [
      { to: '/admin/orders', label: 'Orders', icon: ShoppingBag },
      { to: '/admin/refunds', label: 'Refunds', icon: RotateCcw },
      { to: '/admin/disputes', label: 'Disputes', icon: MessageSquareWarning },
      { to: '/admin/coupons', label: 'Coupons', icon: BadgePercent },
    ],
  },
  {
    section: 'People & system',
    items: [
      { to: '/admin/users', label: 'Users', icon: Users },
      { to: '/admin/audit', label: 'Audit logs', icon: FileClock },
      { to: '/admin/settings', label: 'Settings & queues', icon: Cog },
    ],
  },
];

const ROLE_META = {
  vendor: { title: 'Vendor studio', subtitle: 'Your storefront, inventory and fulfilment', icon: Wallet },
  admin: { title: 'Admin console', subtitle: 'Marketplace operations and moderation', icon: ShieldCheck },
};

/**
 * Shared shell for the vendor and admin consoles: persistent sidebar on desktop,
 * scrollable tab bar on smaller screens, live unread badge and session controls.
 */
export default function DashboardLayout({ variant = 'vendor' }) {
  const { user, logout } = useAuthStore();
  const navigate = useNavigate();
  const location = useLocation();
  const meta = ROLE_META[variant];
  const { data: unread = 0 } = useUnreadCount(Boolean(user));
  const isVendor = variant === 'vendor';
  const flatItems = isVendor ? VENDOR_NAV : ADMIN_NAV.flatMap((group) => group.items);

  const activeItem =
    flatItems.find((item) => (item.end ? location.pathname === item.to : location.pathname.startsWith(item.to))) || flatItems[0];

  const handleLogout = async () => {
    await logout();
    disconnectSocket();
    useCartStore.getState().reset();
    toast.info('You have been signed out.', 'Signed out');
    navigate('/');
  };

  const linkClass = ({ isActive }) =>
    clsx(
      'flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13.5px] font-medium transition-colors',
      isActive ? 'bg-ivory text-forest-950 shadow-soft' : 'text-ivory/70 hover:bg-forest-800/60 hover:text-ivory',
    );

  const tabClass = ({ isActive }) =>
    clsx(
      'inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-4 text-[13px] font-semibold transition-colors',
      isActive ? 'bg-forest-900 text-ivory' : 'border border-line bg-cream text-ink/70 hover:text-ink',
    );

  const HeaderIcon = meta.icon;

  return (
    <div className="min-h-dvh bg-ivory lg:flex">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col bg-forest-950 text-ivory lg:flex">
        <div className="px-5 pb-5 pt-6">
          <Link to="/" className="font-display text-[26px] font-semibold tracking-tight text-ivory">
            Vendora<span className="text-clay-400">.</span>
          </Link>
          <p className="mt-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-clay-300">{meta.title}</p>
        </div>

        <nav className="no-scrollbar flex-1 overflow-y-auto px-3 pb-4" aria-label={`${meta.title} navigation`}>
          {isVendor ? (
            <div className="space-y-1">
              {VENDOR_NAV.map((item) => (
                <NavLink key={item.to} to={item.to} end={item.end} className={linkClass}>
                  <item.icon className="h-4 w-4" aria-hidden="true" />
                  {item.label}
                </NavLink>
              ))}
            </div>
          ) : (
            ADMIN_NAV.map((group) => (
              <div key={group.section} className="mb-5">
                <p className="mb-1.5 px-3 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-ivory/40">{group.section}</p>
                <div className="space-y-0.5">
                  {group.items.map((item) => (
                    <NavLink key={item.to} to={item.to} end={item.end} className={linkClass}>
                      <item.icon className="h-4 w-4" aria-hidden="true" />
                      {item.label}
                    </NavLink>
                  ))}
                </div>
              </div>
            ))
          )}
        </nav>

        <div className="border-t border-forest-800/70 p-3">
          <div className="flex items-center gap-2.5 rounded-xl px-2 py-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-clay-500 text-xs font-bold text-white">
              {initials(user?.name)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{user?.name}</p>
              <p className="truncate text-[11px] text-ivory/50">{user?.email}</p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="flex h-8 w-8 items-center justify-center rounded-full text-ivory/60 transition-colors hover:bg-forest-800 hover:text-ivory"
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
          <Link
            to="/"
            className="mt-1 flex items-center justify-center rounded-xl border border-forest-800 px-3 py-2 text-xs font-semibold text-ivory/75 transition-colors hover:border-ivory/40 hover:text-ivory"
          >
            ← Back to the marketplace
          </Link>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        {/* Top bar */}
        <header className="sticky top-0 z-40 border-b border-line/80 bg-ivory/90 backdrop-blur-md">
          <div className="flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
            <Link to="/" className="font-display text-2xl font-semibold tracking-tight text-forest-950 lg:hidden">
              Vendora<span className="text-clay-500">.</span>
            </Link>
            <div className="hidden min-w-0 lg:block">
              <p className="flex items-center gap-2 text-[15px] font-semibold text-forest-950">
                <HeaderIcon className="h-4 w-4 text-clay-600" aria-hidden="true" />
                {activeItem?.label || meta.title}
              </p>
              <p className="truncate text-xs text-muted">{meta.subtitle}</p>
            </div>

            <div className="ml-auto flex items-center gap-1.5">
              <Link
                to="/notifications"
                className="relative flex h-10 w-10 items-center justify-center rounded-full text-ink/70 transition-colors hover:bg-sand hover:text-ink"
                aria-label={`Notifications${unread > 0 ? ` (${unread} unread)` : ''}`}
              >
                <Bell className="h-[18px] w-[18px]" />
                {unread > 0 && (
                  <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-clay-500 px-1 text-[10px] font-bold text-white">
                    {unread > 9 ? '9+' : unread}
                  </span>
                )}
              </Link>
              <Link
                to={isVendor ? '/vendor/profile' : '/admin/settings'}
                className="flex items-center gap-2 rounded-full py-1 pl-1 pr-3 transition-colors hover:bg-sand"
                title={user?.name}
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-forest-900 text-[11px] font-bold text-ivory">
                  {initials(user?.name)}
                </span>
                <span className="hidden max-w-32 truncate text-sm font-semibold text-forest-950 xl:inline">{user?.name}</span>
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="flex h-10 w-10 items-center justify-center rounded-full text-ink/60 transition-colors hover:bg-sand hover:text-ink lg:hidden"
                aria-label="Sign out"
              >
                <LogOut className="h-[18px] w-[18px]" />
              </button>
            </div>
          </div>

          {/* Mobile / tablet navigation */}
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto px-4 pb-3 sm:px-6 lg:hidden">
            {flatItems.map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end} className={tabClass}>
                <item.icon className="h-3.5 w-3.5" aria-hidden="true" />
                {item.label}
              </NavLink>
            ))}
          </div>
        </header>

        <div className="px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </div>
      </div>
    </div>
  );
}
