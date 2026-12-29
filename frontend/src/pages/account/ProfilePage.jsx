import { useState } from 'react';
import { KeyRound, Save, ShieldCheck, UploadCloud } from 'lucide-react';
import { api, unwrap, apiErrorMessage } from '../../lib/api';
import { useAuthStore } from '../../store/authStore';
import { toast } from '../../store/toastStore';
import { Button, Field, Input, Notice, SafeImage } from '../../components/ui';
import { uploadImageFiles } from '../../components/ImageUploader';

const PHONE_RE = /^[+]?[0-9][0-9\s\-()]{6,19}$/;

export default function ProfilePage() {
  const { user, refreshMe } = useAuthStore();
  const [profile, setProfile] = useState(() => ({ name: user?.name || '', phone: user?.phone || '', avatarUrl: user?.avatarUrl || '' }));
  const [profileErrors, setProfileErrors] = useState({});
  const [profileError, setProfileError] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [passwordErrors, setPasswordErrors] = useState({});
  const [passwordError, setPasswordError] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const handleAvatarFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const [uploaded] = await uploadImageFiles([file], 'avatars');
      if (uploaded?.url) {
        setProfile((prev) => ({ ...prev, avatarUrl: uploaded.url }));
        toast.success('Photo uploaded — save your profile to apply it.');
      }
    } catch (error) {
      toast.error(apiErrorMessage(error, 'Could not upload that image.'));
    } finally {
      setUploading(false);
    }
  };

  const saveProfile = async (event) => {
    event.preventDefault();
    setProfileError('');
    const errors = {};
    if (profile.name.trim().length < 2) errors.name = 'Name must be at least 2 characters';
    if (profile.phone.trim() && !PHONE_RE.test(profile.phone.trim())) errors.phone = 'Enter a valid phone number, or leave it blank';
    setProfileErrors(errors);
    if (Object.keys(errors).length) return;
    setSavingProfile(true);
    try {
      await api.patch('/auth/me', {
        name: profile.name.trim(),
        phone: profile.phone.trim(),
        avatarUrl: profile.avatarUrl.trim(),
      });
      await refreshMe();
      toast.success('Profile updated.');
    } catch (error) {
      setProfileError(apiErrorMessage(error, 'We could not update your profile.'));
    } finally {
      setSavingProfile(false);
    }
  };

  const savePassword = async (event) => {
    event.preventDefault();
    setPasswordError('');
    const errors = {};
    if (!passwords.currentPassword) errors.currentPassword = 'Enter your current password';
    if (passwords.newPassword.length < 8) errors.newPassword = 'Use at least 8 characters';
    else if (!/[A-Za-z]/.test(passwords.newPassword) || !/[0-9]/.test(passwords.newPassword)) errors.newPassword = 'Include at least one letter and one number';
    if (passwords.newPassword !== passwords.confirmPassword) errors.confirmPassword = 'Passwords do not match';
    setPasswordErrors(errors);
    if (Object.keys(errors).length) return;
    setSavingPassword(true);
    try {
      unwrap(await api.post('/auth/change-password', { currentPassword: passwords.currentPassword, newPassword: passwords.newPassword }));
      setPasswords({ currentPassword: '', newPassword: '', confirmPassword: '' });
      toast.success('Password changed. Your session has been refreshed.', 'Password updated');
    } catch (error) {
      setPasswordError(apiErrorMessage(error, 'We could not change your password.'));
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="space-y-6">
      <form onSubmit={saveProfile} className="card p-6 sm:p-8" noValidate>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="label-caps text-clay-600">Personal details</p>
            <h2 className="mt-1 text-3xl text-forest-950">Your profile</h2>
          </div>
          <ShieldCheck className="h-5 w-5 text-forest-700" aria-hidden="true" />
        </div>

        {profileError && (
          <Notice tone="error" className="mt-4">
            {profileError}
          </Notice>
        )}

        <div className="mt-6 flex flex-col gap-6 sm:flex-row">
          <div className="flex flex-col items-center gap-3">
            <div className="h-24 w-24 overflow-hidden rounded-3xl border border-line bg-sand">
              <SafeImage src={profile.avatarUrl} alt="Profile photo" className="h-full w-full object-cover" />
            </div>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line bg-cream px-3 py-1.5 text-xs font-semibold text-forest-900 transition-colors hover:border-forest-900/30">
              <UploadCloud className="h-3.5 w-3.5" /> {uploading ? 'Uploading…' : 'Upload photo'}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleAvatarFile} disabled={uploading} />
            </label>
            {profile.avatarUrl && (
              <button type="button" onClick={() => setProfile((p) => ({ ...p, avatarUrl: '' }))} className="text-[11px] font-semibold text-clay-700 underline-offset-2 hover:underline">
                Remove photo
              </button>
            )}
          </div>

          <div className="flex-1 space-y-4">
            <Field label="Full name" htmlFor="profile-name" required error={profileErrors.name}>
              <Input id="profile-name" value={profile.name} onChange={(e) => setProfile((p) => ({ ...p, name: e.target.value }))} maxLength={80} autoComplete="name" />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="field-label">Email address</p>
                <div className="flex h-11 items-center rounded-xl border border-line bg-ivory px-3.5 text-sm text-muted">{user?.email}</div>
                <p className="mt-1 text-xs text-muted">Email is used to sign in and cannot be changed here.</p>
              </div>
              <Field label="Phone number" htmlFor="profile-phone" error={profileErrors.phone} hint="Used to prefill checkout and vendor applications.">
                <Input id="profile-phone" value={profile.phone} onChange={(e) => setProfile((p) => ({ ...p, phone: e.target.value }))} placeholder="+91 98765 43210" autoComplete="tel" />
              </Field>
            </div>
            <Field label="Avatar image URL" htmlFor="profile-avatar" hint="You can also upload a photo — JPEG, PNG or WebP up to 5 MB.">
              <Input id="profile-avatar" value={profile.avatarUrl} onChange={(e) => setProfile((p) => ({ ...p, avatarUrl: e.target.value }))} placeholder="https://…" />
            </Field>
          </div>
        </div>

        <div className="mt-6 flex justify-end border-t border-line/70 pt-5">
          <Button type="submit" loading={savingProfile}>
            <Save className="h-4 w-4" /> Save profile
          </Button>
        </div>
      </form>

      <form onSubmit={savePassword} className="card p-6 sm:p-8" noValidate>
        <p className="label-caps text-clay-600">Security</p>
        <h2 className="mt-1 text-3xl text-forest-950">Change password</h2>
        <p className="mt-1.5 text-sm text-muted">Use at least 8 characters with a letter and a number. You’ll stay signed in on this device.</p>

        {passwordError && (
          <Notice tone="error" className="mt-4">
            {passwordError}
          </Notice>
        )}

        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          <Field label="Current password" htmlFor="current-password" required error={passwordErrors.currentPassword}>
            <Input id="current-password" type="password" autoComplete="current-password" value={passwords.currentPassword} onChange={(e) => setPasswords((p) => ({ ...p, currentPassword: e.target.value }))} />
          </Field>
          <Field label="New password" htmlFor="new-password" required error={passwordErrors.newPassword}>
            <Input id="new-password" type="password" autoComplete="new-password" value={passwords.newPassword} onChange={(e) => setPasswords((p) => ({ ...p, newPassword: e.target.value }))} />
          </Field>
          <Field label="Confirm new password" htmlFor="confirm-password" required error={passwordErrors.confirmPassword}>
            <Input id="confirm-password" type="password" autoComplete="new-password" value={passwords.confirmPassword} onChange={(e) => setPasswords((p) => ({ ...p, confirmPassword: e.target.value }))} />
          </Field>
        </div>

        <div className="mt-6 flex justify-end border-t border-line/70 pt-5">
          <Button type="submit" variant="secondary" loading={savingPassword}>
            <KeyRound className="h-4 w-4" /> Update password
          </Button>
        </div>
      </form>
    </div>
  );
}
