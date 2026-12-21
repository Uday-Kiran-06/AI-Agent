'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { apiFetch, setStoredToken } from '@/lib/api';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('password123');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const doLogin = async (loginEmail: string, loginPass: string) => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ token: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: loginEmail, password: loginPass }),
      });
      setStoredToken(res.token);
      router.push('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md p-6 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-sm space-y-5">
        <div>
          <h1 className="text-xl font-bold">Sign in to Twiggy Genie</h1>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Your cravings. One conversation.
          </p>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-semibold text-[var(--text-muted)]">1-Click Demo Logins</div>
          <div className="grid gap-2">
            {[
              { email: 'aarav@twiggy.in', label: 'Aarav Sharma — Veg, No Peanuts (Bengaluru)' },
              { email: 'diya@twiggy.in', label: 'Diya Mehta — Jain (Mumbai)' },
              { email: 'kabir@twiggy.in', label: 'Kabir Reddy — Non-Veg, No Shellfish (Hyderabad)' },
            ].map((d) => (
              <button
                key={d.email}
                onClick={() => doLogin(d.email, 'password123')}
                disabled={loading}
                className="text-left px-3 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] hover:border-[var(--brand)] text-xs font-medium cursor-pointer"
              >
                {d.label}
              </button>
            ))}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void doLogin(email, password);
          }}
          className="space-y-3 pt-2 border-t border-[var(--border)]"
        >
          {error && <div className="text-xs text-red-500">{error}</div>}
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email address"
            className="w-full px-3 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm"
          />
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password"
            className="w-full px-3 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm"
          />
          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-xl bg-[var(--brand)] hover:bg-[var(--brand-hover)] text-white text-sm font-semibold cursor-pointer"
          >
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        <p className="text-xs text-center text-[var(--text-muted)]">
          New to Twiggy?{' '}
          <Link href="/signup" className="text-[var(--brand)] font-semibold underline">
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
}
