import { NavLink, Outlet } from 'react-router-dom';
import clsx from 'clsx';
import { Bell, MapPin, PackageSearch, ShieldCheck, Star, UserRound } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { initials } from '../lib/format';

export default function AccountLayout() {
  const user = useAuthStore((state) => state.user);
  const isCustomer = user?.role === 'customer';

  const links = [
    { to: '/account', label: 'Profile & security', icon: UserRound, end: true },
    { to: '/account/addresses', label: 'Address book', icon: MapPin },
    ...(isCustomer
      ? [
          { to: '/orders', label: 'My orders', icon: PackageSearch },
          { to: '/account/reviews', label: 'My reviews', icon: Star },
        ]
      : []),
    { to: '/notifications', label: 'Notifications', icon: Bell },
  ];

  return (
    <div className="container-page py-8 lg:py-12">
      <div className="mb-8">
        <p className="label-caps mb-2 text-clay-600">Your account</p>
        <h1 className="text-4xl leading-tight text-forest-950 sm:text-5xl">Hello, {user?.name?.split(' ')[0]}</h1>
        <p className="mt-2 text-sm text-muted">Manage your details, delivery addresses, orders and reviews in one place.</p>
      </div>

      <div className="grid gap-8 lg:grid-cols-[250px_1fr]">
        <aside>
          <div className="card p-5 lg:sticky lg:top-24">
            <div className="flex items-center gap-3 border-b border-line/70 pb-4">
              <span className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-2xl bg-forest-900 text-sm font-bold text-ivory">
                {user?.avatarUrl ? <img src={user.avatarUrl} alt="" className="h-full w-full object-cover" /> : initials(user?.name)}
              </span>
              <div className="min-w-0">
                <p className="truncate font-semibold text-forest-950">{user?.name}</p>
                <p className="truncate text-xs text-muted">{user?.email}</p>
              </div>
            </div>
            <nav className="mt-3 space-y-1" aria-label="Account navigation">
              {links.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    clsx(
                      'flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors',
                      isActive ? 'bg-forest-900 text-ivory' : 'text-ink/75 hover:bg-sand/70 hover:text-ink',
                    )
                  }
                >
                  <item.icon className="h-4 w-4" aria-hidden="true" /> {item.label}
                </NavLink>
              ))}
            </nav>
            {user?.role === 'vendor' && (
              <p className="mt-4 flex items-start gap-2 rounded-xl bg-forest-50 px-3 py-2.5 text-[11.5px] leading-relaxed text-forest-800">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Vendor tools live in your studio dashboard.
              </p>
            )}
          </div>
        </aside>
        <div className="min-w-0">
          <Outlet />
        </div>
      </div>
    </div>
  );
}
