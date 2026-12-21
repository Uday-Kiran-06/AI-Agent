'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Settings } from 'lucide-react';
import { useEffect, useState } from 'react';
import { AppShell, type CartSummary } from '@/components/AppShell';
import { apiFetch, getStoredToken, setStoredToken } from '@/lib/api';

export default function ProfilePage() {
  const qc = useQueryClient();
  const [token, setToken] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [address, setAddress] = useState('');
  const [diet, setDiet] = useState('veg');
  const [allergens, setAllergens] = useState('');
  const [budget, setBudget] = useState(500);
  const [saved, setSaved] = useState(false);

  useEffect(() => setToken(getStoredToken()), []);

  const { data: meData } = useQuery({
    queryKey: ['me', token],
    queryFn: () =>
      apiFetch<{
        user: {
          name: string;
          email: string;
          city: string;
          address: string;
          diet: string;
          allergens: string[];
          defaultBudgetPaise: number;
        };
      }>('/api/auth/me'),
    enabled: Boolean(token),
  });

  const { data: cartData } = useQuery({
    queryKey: ['cart', token],
    queryFn: () => apiFetch<CartSummary>('/api/cart'),
    enabled: Boolean(token),
  });

  useEffect(() => {
    if (meData?.user) {
      setCity(meData.user.city);
      setAddress(meData.user.address);
      setDiet(meData.user.diet);
      setAllergens(meData.user.allergens.join(', '));
      setBudget(Math.round(meData.user.defaultBudgetPaise / 100));
    }
  }, [meData]);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/auth/profile', {
      method: 'PUT',
      body: JSON.stringify({
        city,
        address,
        diet,
        allergens: allergens.split(',').map((s) => s.trim()).filter(Boolean),
        defaultBudgetInr: Number(budget),
      }),
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 3000);
    await qc.invalidateQueries({ queryKey: ['me'] });
  };

  return (
    <AppShell user={meData?.user ?? null} cart={cartData ?? null}>
      <div className="p-4 border-b border-[var(--border)] bg-[var(--surface)]">
        <h1 className="text-lg font-bold flex items-center gap-2">
          <Settings className="w-5 h-5 text-[var(--brand)]" /> Profile & Safety Guardrails
        </h1>
      </div>

      <div className="flex-1 overflow-y-auto p-4 max-w-lg">
        <form onSubmit={saveProfile} className="space-y-3 p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
          <label className="block text-xs font-semibold">
            City
            <select
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="mt-1 w-full px-3 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm"
            >
              {['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-semibold">
            Delivery Address
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="mt-1 w-full px-3 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm"
            />
          </label>
          <label className="block text-xs font-semibold">
            Diet
            <select
              value={diet}
              onChange={(e) => setDiet(e.target.value)}
              className="mt-1 w-full px-3 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm"
            >
              <option value="veg">Vegetarian</option>
              <option value="jain">Jain</option>
              <option value="eggetarian">Eggetarian</option>
              <option value="nonveg">Non-Veg</option>
            </select>
          </label>
          <label className="block text-xs font-semibold">
            Allergens (comma-separated)
            <input
              value={allergens}
              onChange={(e) => setAllergens(e.target.value)}
              className="mt-1 w-full px-3 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm"
            />
          </label>
          <label className="block text-xs font-semibold">
            Default Budget (₹)
            <input
              type="number"
              value={budget}
              onChange={(e) => setBudget(Number(e.target.value))}
              className="mt-1 w-full px-3 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm"
            />
          </label>

          <div className="flex items-center gap-3 pt-2">
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-[var(--brand)] text-white text-sm font-semibold cursor-pointer"
            >
              Save Changes
            </button>
            <button
              type="button"
              onClick={() => {
                setStoredToken('');
                window.location.href = '/login';
              }}
              className="px-4 py-2 rounded-xl border border-[var(--border)] text-sm cursor-pointer"
            >
              Sign Out
            </button>
            {saved && <span className="text-xs text-emerald-500 font-semibold">Saved!</span>}
          </div>
        </form>
      </div>
    </AppShell>
  );
}
