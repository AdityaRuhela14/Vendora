import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowRight, BadgeCheck, ShoppingBag, Store } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { apiErrorMessage } from '../lib/api';
import { toast } from '../store/toastStore';
import { safeNext } from '../components/RouteGuards';
import { Button, Field, Input, Notice } from '../components/ui';

const schema = z
  .object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80, 'Name is too long'),
    email: z
      .string()
      .trim()
      .min(1, 'Email is required')
      .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Enter a valid email address'),
    password: z
      .string()
      .min(8, 'Use at least 8 characters')
      .regex(/[A-Za-z]/, 'Include at least one letter')
      .regex(/[0-9]/, 'Include at least one number'),
    confirmPassword: z.string().min(1, 'Please confirm your password'),
  })
  .refine((data) => data.password === data.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match' });

export default function RegisterPage() {
  const registerUser = useAuthStore((state) => state.register);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [serverError, setServerError] = useState('');
  const nextParam = searchParams.get('next');
  const applyFlow = nextParam === '/sell';

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { name: '', email: '', password: '', confirmPassword: '' },
  });

  const onSubmit = async (values) => {
    setServerError('');
    try {
      const data = await registerUser({ name: values.name.trim(), email: values.email.trim(), password: values.password });
      toast.success(`Welcome to Vendora, ${data.user.name.split(' ')[0]}.`);
      navigate(safeNext(nextParam, applyFlow ? '/sell' : '/'), { replace: true });
    } catch (error) {
      setServerError(apiErrorMessage(error, 'We could not create your account. Please try again.'));
    }
  };

  return (
    <div className="container-page py-10 lg:py-16">
      <div className="mx-auto grid max-w-5xl overflow-hidden rounded-[2rem] border border-line bg-cream shadow-lift lg:grid-cols-[1.05fr_1fr]">
        <div className="p-7 sm:p-10">
          <p className="label-caps text-clay-600">{applyFlow ? 'Step 1 of 2 · Create your account' : 'Join Vendora'}</p>
          <h1 className="mt-2 text-3xl text-forest-950 sm:text-4xl">{applyFlow ? 'First, set up your login' : 'Create your account'}</h1>
          <p className="mt-2 text-sm text-muted">
            Already have an account?{' '}
            <Link to={`/login${nextParam ? `?next=${encodeURIComponent(nextParam)}` : ''}`} className="font-semibold text-forest-800 underline-offset-2 hover:underline">
              Sign in instead
            </Link>
          </p>

          {applyFlow && (
            <Notice tone="info" className="mt-5">
              After creating your account you’ll be taken straight to the vendor application. Approval upgrades your account to a vendor.
            </Notice>
          )}
          {serverError && (
            <Notice tone="error" className="mt-5">
              {serverError}
            </Notice>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4" noValidate>
            <Field label="Full name" htmlFor="name" error={errors.name?.message}>
              <Input id="name" autoComplete="name" placeholder="Ananya Sharma" {...register('name')} aria-invalid={Boolean(errors.name)} />
            </Field>
            <Field label="Email address" htmlFor="email" error={errors.email?.message}>
              <Input id="email" type="email" autoComplete="email" placeholder="you@example.com" {...register('email')} aria-invalid={Boolean(errors.email)} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Password" htmlFor="password" error={errors.password?.message} hint="At least 8 characters with a letter and a number.">
                <Input id="password" type="password" autoComplete="new-password" placeholder="••••••••" {...register('password')} aria-invalid={Boolean(errors.password)} />
              </Field>
              <Field label="Confirm password" htmlFor="confirmPassword" error={errors.confirmPassword?.message}>
                <Input id="confirmPassword" type="password" autoComplete="new-password" placeholder="••••••••" {...register('confirmPassword')} aria-invalid={Boolean(errors.confirmPassword)} />
              </Field>
            </div>
            <Button type="submit" size="lg" loading={isSubmitting} className="w-full" data-testid="register-submit">
              Create account <ArrowRight className="h-4 w-4" />
            </Button>
            <p className="text-center text-[11.5px] leading-relaxed text-muted">
              By creating an account you agree to shop fairly, respect makers’ policies and keep your login details private.
            </p>
          </form>
        </div>

        <div className="relative hidden flex-col justify-center overflow-hidden bg-clay-50 p-10 lg:flex">
          <div className="pointer-events-none absolute -bottom-24 -left-16 h-64 w-64 rounded-full bg-clay-200/60 blur-3xl" aria-hidden="true" />
          <p className="label-caps relative text-clay-700">One account, every role</p>
          <h2 className="relative mt-3 font-display text-[34px] leading-[1.1] text-forest-950">Shop the collection, or open your own studio.</h2>
          <ul className="relative mt-8 space-y-5 text-sm text-ink/75">
            <li className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cream text-clay-700 shadow-soft">
                <ShoppingBag className="h-4 w-4" />
              </span>
              <span>
                <strong className="block font-semibold text-forest-950">Shop with confidence</strong>
                Stock reserved while you pay, verified payments, easy refunds and disputes.
              </span>
            </li>
            <li className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cream text-clay-700 shadow-soft">
                <Store className="h-4 w-4" />
              </span>
              <span>
                <strong className="block font-semibold text-forest-950">Become a vendor</strong>
                Apply from your account at any time. Our team reviews every application.
              </span>
            </li>
            <li className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cream text-clay-700 shadow-soft">
                <BadgeCheck className="h-4 w-4" />
              </span>
              <span>
                <strong className="block font-semibold text-forest-950">Verified by moderation</strong>
                Products and reviews are checked before they appear in the marketplace.
              </span>
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
