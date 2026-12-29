import { Link, Outlet } from 'react-router-dom';
import { Clock, ShieldAlert, Store } from 'lucide-react';
import { useAuthStore } from '../../store/authStore';
import { Button, Notice } from '../../components/ui';

/**
 * Vendor console access gate. Backend vendor routes require an approved vendor,
 * so pending / rejected / suspended accounts get a clear status card instead of
 * a page full of 403 errors.
 */
export default function VendorGate() {
  const vendor = useAuthStore((state) => state.vendor);

  if (!vendor) return <Outlet />;

  if (vendor.status === 'approved') return <Outlet />;

  const meta = {
    pending: {
      icon: Clock,
      title: 'Your application is being reviewed',
      body: 'Our team checks every store before it goes live — usually within one working day. We’ll notify you as soon as there’s a decision.',
    },
    rejected: {
      icon: ShieldAlert,
      title: 'Your application needs a few changes',
      body: 'Update your store details and resubmit from the seller page. Once approved, your vendor studio unlocks automatically.',
    },
    suspended: {
      icon: ShieldAlert,
      title: 'Your store is currently suspended',
      body: 'Vendor tools are paused while your store is suspended. Check your notifications for the reason, or contact support for help.',
    },
  }[vendor.status] || {
    icon: Store,
    title: 'Vendor studio is not available yet',
    body: 'Your vendor account is not active. Visit the seller page to check your application status.',
  };

  const Icon = meta.icon;

  return (
    <div className="mx-auto max-w-2xl">
      <div className="card p-8 text-center sm:p-12">
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-forest-50 text-forest-800">
          <Icon className="h-7 w-7" aria-hidden="true" />
        </span>
        <p className="label-caps mt-5 text-clay-600">{vendor.businessName}</p>
        <h1 className="mt-1 text-3xl text-forest-950 sm:text-4xl">{meta.title}</h1>
        <p className="mx-auto mt-3 max-w-lg text-sm leading-relaxed text-muted">{meta.body}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button as={Link} to="/sell" variant="primary">
            Go to seller page
          </Button>
          <Button as={Link} to="/notifications" variant="secondary">
            View notifications
          </Button>
        </div>
      </div>
      <Notice tone="info" className="mt-5">
        Your account is signed in as a vendor, so the seller page shows your live application status and lets you resubmit if it was
        rejected.
      </Notice>
    </div>
  );
}
