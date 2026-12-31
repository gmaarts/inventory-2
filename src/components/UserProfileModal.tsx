import { useRef, useState } from 'react';
import { Check, KeyRound, LogOut, Trash2, Upload, UserCog, X } from 'lucide-react';
import type { UserProfile } from '../types';

const DEFAULT_AVATAR = '/src/assets/images/avatar_store_staff_1797591365998.jpg';

interface UserProfileModalProps {
  profile: UserProfile | null;
  fallbackName: string;
  fallbackEmail: string;
  fallbackPhotoUrl: string;
  branchLocation: string;
  onClose: () => void;
  onSave: (payload: {
    name: string;
    roleTitle: string;
    phone: string;
    avatarUrl: string;
  }) => Promise<void>;
  onUpdatePassword: (payload: {
    currentPassword: string;
    newPassword: string;
  }) => Promise<string>;
  onSignOut: () => Promise<void>;
}

async function resizeAvatarToDataUrl(file: File): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
    throw new Error('Please upload a PNG, JPG, WebP, or GIF image.');
  }
  if (file.size > 3 * 1024 * 1024) {
    throw new Error('Image file must be under 3 MB.');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read uploaded image.'));
      el.src = objectUrl;
    });
    const size = 192;
    const ratio = Math.min(1, size / img.width, size / img.height);
    const w = Math.max(1, Math.round(img.width * ratio));
    const h = Math.max(1, Math.round(img.height * ratio));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas image processing unavailable.');
    ctx.drawImage(img, 0, 0, w, h);
    let dataUrl = canvas.toDataURL('image/png');
    if (dataUrl.length > 160000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function UserProfileModal({
  profile,
  fallbackName,
  fallbackEmail,
  fallbackPhotoUrl,
  branchLocation,
  onClose,
  onSave,
  onUpdatePassword,
  onSignOut,
}: UserProfileModalProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [name, setName] = useState(profile?.name || fallbackName || 'Manager');
  const [roleTitle, setRoleTitle] = useState(profile?.roleTitle || 'Store Manager');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [avatarUrl, setAvatarUrl] = useState(profile?.avatarUrl || fallbackPhotoUrl || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Password & recovery state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState('');
  const [pwSuccess, setPwSuccess] = useState('');

  const email = profile?.email || fallbackEmail;
  const previewSrc = avatarUrl || DEFAULT_AVATAR;
  const hasPassword = Boolean(profile?.hasPassword);

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const dataUrl = await resizeAvatarToDataUrl(file);
      setAvatarUrl(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load profile photo.');
    } finally {
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Display name is required.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave({
        name: name.trim(),
        roleTitle: roleTitle.trim() || 'Store Manager',
        phone: phone.trim(),
        avatarUrl: avatarUrl.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setSaving(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError('');
    setPwSuccess('');
    if (hasPassword && !currentPassword) {
      setPwError('Enter your current password.');
      return;
    }
    if (newPassword.length < 8) {
      setPwError('New password must be at least 8 characters long.');
      return;
    }
    setPwSaving(true);
    try {
      const message = await onUpdatePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setPwSuccess(message);
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'Failed to update password.');
    } finally {
      setPwSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-slate-950/50 z-50 flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
        <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <UserCog className="w-4 h-4 text-slate-700" />
            <h3 className="text-sm font-display font-semibold text-slate-900">
              Edit User Profile
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 divide-y divide-slate-100">
          <form id="profile-details-form" onSubmit={handleSubmit} className="p-4 space-y-3 text-xs">
            {error && (
              <div className="px-2.5 py-1.5 rounded bg-red-50 border border-red-200 text-red-700">
                {error}
              </div>
            )}

            {/* Avatar Upload & Preview */}
            <div className="flex items-center gap-3 p-2.5 rounded-lg border border-slate-200 bg-slate-50/70">
              <img
                src={previewSrc}
                alt={name || 'Profile'}
                referrerPolicy="no-referrer"
                className="w-14 h-14 rounded-full object-cover border border-slate-300 bg-white shrink-0"
              />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={handleFilePick}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="h-7 px-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Upload className="w-3 h-3" />
                    <span>Change Photo</span>
                  </button>
                  {avatarUrl && (
                    <button
                      type="button"
                      onClick={() => setAvatarUrl('')}
                      className="h-7 px-2 border border-slate-200 bg-white hover:bg-red-50 hover:text-red-700 rounded text-[11px] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Reset</span>
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={avatarUrl.startsWith('data:image/') ? '' : avatarUrl}
                  onChange={(e) => setAvatarUrl(e.target.value)}
                  placeholder={
                    avatarUrl.startsWith('data:image/')
                      ? 'Custom photo selected'
                      : 'Or paste photo URL (https://...)'
                  }
                  className="w-full h-7 px-2 bg-white border border-slate-200 rounded text-[11px] font-mono"
                />
              </div>
            </div>

            {/* Profile Fields */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="col-span-2">
                <label className="block text-[11px] text-slate-600 mb-0.5">Display Name *</label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your full name"
                  className="w-full h-8 px-2.5 border border-slate-200 rounded"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-0.5">Job Role / Title</label>
                <input
                  type="text"
                  maxLength={60}
                  value={roleTitle}
                  onChange={(e) => setRoleTitle(e.target.value)}
                  placeholder="e.g. Store Manager"
                  className="w-full h-8 px-2.5 border border-slate-200 rounded"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-0.5">
                  Phone Number <span className="text-slate-400">(SMS OTP)</span>
                </label>
                <input
                  type="text"
                  maxLength={32}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+254 7XX XXX XXX"
                  className="w-full h-8 px-2.5 border border-slate-200 rounded font-mono"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-[11px] text-slate-600 mb-0.5">
                  Signed-in Email · Branch
                </label>
                <div className="h-8 px-2.5 border border-slate-200 rounded bg-slate-50 text-slate-600 flex items-center justify-between font-mono text-[11px]">
                  <span className="truncate">{email || 'Authenticated User'}</span>
                  <span className="text-slate-400 font-sans shrink-0 ml-2">{branchLocation}</span>
                </div>
              </div>
            </div>
          </form>

          {/* Password & Recovery Section */}
          <form onSubmit={handlePasswordSubmit} className="p-4 space-y-2.5 text-xs bg-slate-50/50">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-medium text-slate-800">
                <KeyRound className="w-3.5 h-3.5 text-blue-600" />
                <span>Password &amp; Recovery</span>
              </div>
              <span
                className={`text-[11px] font-medium ${
                  hasPassword ? 'text-emerald-700' : 'text-slate-500'
                }`}
              >
                {hasPassword ? 'Password enabled' : 'Google Sign-In only'}
              </span>
            </div>

            {pwError && (
              <div className="px-2.5 py-1.5 rounded bg-red-50 border border-red-200 text-red-700 text-[11px]">
                {pwError}
              </div>
            )}
            {pwSuccess && (
              <div className="px-2.5 py-1.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px]">
                {pwSuccess}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {hasPassword && (
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">
                    Current Password
                  </label>
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Current password"
                    className="w-full h-8 px-2.5 bg-white border border-slate-200 rounded"
                  />
                </div>
              )}
              <div className={hasPassword ? '' : 'sm:col-span-2'}>
                <label className="block text-[11px] text-slate-600 mb-0.5">
                  {hasPassword ? 'New Password (min 8 chars)' : 'Set Account Password (min 8 chars)'}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="password"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Min 8 characters"
                    className="flex-1 min-w-0 h-8 px-2.5 bg-white border border-slate-200 rounded"
                  />
                  {!hasPassword && (
                    <button
                      type="submit"
                      disabled={pwSaving}
                      className="h-8 px-3 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded text-[11px] font-medium shrink-0 cursor-pointer"
                    >
                      {pwSaving ? 'Saving...' : 'Set Password'}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {hasPassword && (
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <p className="text-[11px] text-slate-500">
                  Reset codes use your profile email or phone via Settings → Email / SMTP or SMS &amp; OTP Gateway.
                </p>
                <button
                  type="submit"
                  disabled={pwSaving}
                  className="h-7 px-3 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded text-[11px] font-medium shrink-0 cursor-pointer whitespace-nowrap"
                >
                  {pwSaving ? 'Updating...' : 'Update Password'}
                </button>
              </div>
            )}
            {!hasPassword && (
              <p className="text-[11px] text-slate-500">
                Add a password to sign in without Google. Recovery codes use Settings → Email / SMTP or SMS &amp; OTP Gateway.
              </p>
            )}
          </form>
        </div>

        <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onSignOut()}
            className="h-8 px-2.5 border border-slate-200 bg-white hover:bg-red-50 hover:text-red-700 text-slate-600 rounded text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 px-3 border border-slate-200 bg-white hover:bg-slate-100 rounded text-xs font-medium text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="profile-details-form"
              disabled={saving}
              className="h-8 px-3.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Save Profile'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

