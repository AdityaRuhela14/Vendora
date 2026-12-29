import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowRight, LockKeyhole, ShieldCheck, Sparkles, Store } from 'lucide-react';
import { useAuthStore, roleHome } from '../store/authStore';
import { apiErrorMessage } from '../lib/api';
import { toast } from '../store/toastStore';
import { safeNext } from '../components/RouteGuards';
import { Button, Field, Input, Notice } from '../components/ui';

const schema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Email is required')
    .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

const DEMO_ACCOUNTS = [
  { role: 'Shopper', email: 'customer@vendora.test', password: 'Customer@12345' },
  { role: 'Vendor', email: 'aranya@vendora.test', password: 'Vendor@12345' },
  { role: 'Admin', email: 'admin@vendora.test', password: 'Admin@12345' },
];

export default function LoginPage() {
  const login = useAuthStore((state) => state.login);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [serverError, setServerError] = useState('');

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } });

  const onSubmit = async (values) => {
    setServerError('');
    try {
      const data = await login({ email: values.email.trim(), password: values.password });
      toast.success(`Welcome back, ${data.user.name.split(' ')[0]}.`);
      navigate(safeNext(searchParams.get('next'), roleHome(data.user.role)), { replace: true });
    } catch (error) {
      setServerError(apiErrorMessage(error, 'We could not sign you in. Please check your details.'));
    }
  };

  const fillDemo = (account) => {
    setValue('email', account.email, { shouldValidate: true });
    setValue('password', account.password, { shouldValidate: true });
  };

  return (
    <div className="container-page py-10 lg:py-16">
      <div className="mx-auto grid max-w-5xl overflow-hidden rounded-[2rem] border border-line bg-cream shadow-lift lg:grid-cols-[1fr_1.05fr]">
        <div className="relative hidden flex-col justify-between overflow-hidden bg-forest-950 p-10 text-ivory lg:flex">
          <div className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-clay-500/25 blur-3xl" aria-hidden="true" />
          <div className="relative">
            <p className="label-caps text-clay-300">Welcome back</p>
            <h2 className="mt-4 font-display text-[38px] leading-[1.08] text-ivory">Your makers, orders and bag — right where you left them.</h2>
            <ul className="mt-8 space-y-4 text-sm text-ivory/75">
              <li className="flex items-start gap-3">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-clay-300" /> Track every order and chat-free fulfilment updates.
              </li>
              <li className="flex items-start gap-3">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-clay-300" /> Payments verified on our server before orders confirm.
              </li>
              <li className="flex items-start gap-3">
                <Store className="mt-0.5 h-4 w-4 shrink-0 text-clay-300" /> Vendors: manage products, stock and payouts in one studio.
              </li>
            </ul>
          </div>
          <p className="relative text-xs text-ivory/45">Sessions are protected with httpOnly cookies and CSRF protection.</p>
        </div>

        <div className="p-7 sm:p-10">
          <p className="label-caps text-clay-600">Sign in</p>
          <h1 className="mt-2 text-3xl text-forest-950 sm:text-4xl">Good to see you again</h1>
          <p className="mt-2 text-sm text-muted">
            New to Vendora?{' '}
            <Link to={`/register${searchParams.get('next') ? `?next=${encodeURIComponent(searchParams.get('next'))}` : ''}`} className="font-semibold text-forest-800 underline-offset-2 hover:underline">
              Create an account
            </Link>
          </p>

          {serverError && (
            <Notice tone="error" className="mt-5">
              {serverError}
            </Notice>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4" noValidate>
            <Field label="Email address" htmlFor="email" error={errors.email?.message}>
              <Input id="email" type="email" autoComplete="email" placeholder="you@example.com" {...register('email')} aria-invalid={Boolean(errors.email)} />
            </Field>
            <Field label="Password" htmlFor="password" error={errors.password?.message}>
              <Input id="password" type="password" autoComplete="current-password" placeholder="••••••••" {...register('password')} aria-invalid={Boolean(errors.password)} />
            </Field>
            <Button type="submit" size="lg" loading={isSubmitting} className="w-full">
              <LockKeyhole className="h-4 w-4" /> Sign in <ArrowRight className="h-4 w-4" />
            </Button>
          </form>

          {import.meta.env.DEV && (
            <div className="mt-7 rounded-2xl border border-dashed border-line bg-ivory/70 p-4">
              <p className="text-xs font-semibold text-forest-900">Seeded demo accounts (local development)</p>
              <p className="mt-1 text-[11px] leading-relaxed text-muted">
                Populated by <code className="rounded bg-sand px-1">npm run seed</code>. Click one to fill the form.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {DEMO_ACCOUNTS.map((account) => (
                  <button
                    key={account.role}
                    type="button"
                    onClick={() => fillDemo(account)}
                    className="rounded-full border border-line bg-cream px-3 py-1.5 text-xs font-semibold text-ink/75 transition-colors hover:border-forest-900/30 hover:text-forest-900"
                  >
                    {account.role}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
