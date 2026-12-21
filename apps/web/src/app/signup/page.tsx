'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { apiFetch, setStoredToken } from '@/lib/api';

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [address, setAddress] = useState('');
  const [diet, setDiet] = useState<'veg' | 'jain' | 'eggetarian' | 'nonveg'>('veg');
  const [allergens, setAllergens] = useState('');
  const [budget, setBudget] = useState(500);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ token: string }>('/api/auth/signup', {
        method: 'POST',
        body: JSON.stringify({
          name,
          email,
          password,
          city,
          address: address || `Central ${city}`,
          diet,
          allergens: allergens
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          defaultBudgetInr: Number(budget),
        }),
      });
      setStoredToken(res.token);
      router.push('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Signup failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md p-6 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-sm space-y-3.5"
      >
        <div>
          <h1 className="text-xl font-bold">Create your Twiggy profile</h1>
          <p className="text-xs text-[var(--text-muted)]">
            Set your dietary & allergen guardrails once — enforced everywhere.
          </p>
        </div>

        {error && <div className="text-xs text-red-500">{error}</div>}

        <input
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Full name"
          className="w-full px-3 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm"
        />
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
          minLength={6}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password (min 6 chars)"
          className="w-full px-3 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm"
        />

        <div className="grid grid-cols-2 gap-2">
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="px-3 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm"
          >
            {['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={diet}
            onChange={(e) => setDiet(e.target.value as typeof diet)}
            className="px-3 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm"
          >
            <option value="veg">Vegetarian</option>
            <option value="jain">Jain</option>
            <option value="eggetarian">Eggetarian</option>
            <option value="nonveg">Non-Veg</option>
          </select>
        </div>

        <input
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="Delivery address"
          className="w-full px-3 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm"
        />
        <input
          value={allergens}
          onChange={(e) => setAllergens(e.target.value)}
          placeholder="Allergens (comma-separated, e.g. peanuts, dairy)"
          className="w-full px-3 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm"
        />
        <input
          type="number"
          min={100}
          value={budget}
          onChange={(e) => setBudget(Number(e.target.value))}
          placeholder="Default budget (₹)"
          className="w-full px-3 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm"
        />

        <button
          type="submit"
          disabled={loading}
          className="w-full py-2.5 rounded-xl bg-[var(--brand)] hover:bg-[var(--brand-hover)] text-white text-sm font-semibold cursor-pointer"
        >
          {loading ? 'Creating account...' : 'Create Account'}
        </button>

        <p className="text-xs text-center text-[var(--text-muted)]">
          Already have an account?{' '}
          <Link href="/login" className="text-[var(--brand)] font-semibold underline">
            Sign in
          </Link>
        </p>
      </form>
    </div>
  );
}
