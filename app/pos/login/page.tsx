'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { auth } from '@/lib/firebase';
import { getAdminProfile } from '@/services/adminService';
import { isActiveManager } from '@/services/managerService';
import { loadStaffAccess } from '@/lib/staffAccess';
import { staffHome } from '@/lib/featureRoutes';

/**
 * POS sign-in. Only two staff roles exist — Admin and store Manager — and both
 * are added by an Admin; there is no self-service "Request Access" anymore.
 */
export default function PosLoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      if (await getAdminProfile(cred.user.uid)) {
        router.push('/pos');
        return;
      } else if (await isActiveManager(cred.user.uid)) {
        const access = await loadStaffAccess(cred.user.uid);
        router.push(access ? staffHome(access.perms) : '/pos');
        return;
      }
      await signOut(auth);
      setError('This account has no POS access. Ask an admin to give you access.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      const badLogin = /user-not-found|invalid-credential|INVALID_LOGIN_CREDENTIALS|invalid-login-credentials|wrong-password/.test(msg);
      setError(badLogin ? 'Wrong email or password.' : msg || 'Login failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-neutral-100 flex items-center justify-center px-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-8">
        <div className="text-center mb-6">
          <p className="text-2xl font-extrabold text-neutral-900">DAJAJ POS</p>
          <p className="text-sm text-neutral-400 mt-1">Admin &amp; Manager sign-in</p>
        </div>

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="text-xs font-semibold text-neutral-500 uppercase tracking-wider">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="mt-1 w-full px-3 py-2.5 rounded-xl border border-neutral-300 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              placeholder="you@example.com"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-neutral-500 uppercase tracking-wider">Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="mt-1 w-full px-3 py-2.5 rounded-xl border border-neutral-300 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              placeholder="••••••"
            />
          </div>
          {error && <p className="text-sm text-red-600 font-medium">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 bg-orange-600 hover:bg-orange-700 text-white font-bold rounded-xl text-sm transition-colors disabled:opacity-50"
          >
            {loading ? 'Signing in…' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
}
