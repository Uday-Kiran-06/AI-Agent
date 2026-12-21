'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Users } from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AppShell, type CartSummary } from '@/components/AppShell';
import { apiFetch, getStoredToken } from '@/lib/api';

export default function GroupOrderPage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const [token, setToken] = useState('');
  const [guestName, setGuestName] = useState('');
  const [dishId, setDishId] = useState('dish_0001');
  const [diet, setDiet] = useState('veg');
  const [allergens, setAllergens] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => setToken(getStoredToken()), []);

  const { data: meData } = useQuery({
    queryKey: ['me', token],
    queryFn: () => apiFetch<{ user: { name: string; city: string; diet: string; allergens: string[] } }>('/api/auth/me'),
    enabled: Boolean(token),
  });
  const { data: cartData } = useQuery({
    queryKey: ['cart', token],
    queryFn: () => apiFetch<CartSummary>('/api/cart'),
    enabled: Boolean(token),
  });

  const isNew = params.code === 'new';

  const { data: groupData, refetch } = useQuery({
    queryKey: ['group', params.code],
    queryFn: () =>
      apiFetch<{
        code: string;
        city: string;
        members: Array<{ id: string; guestName: string; diet: string; items: Array<{ dishName: string; quantity: number; pricePaise: number }> }>;
      }>(`/api/group-orders/${params.code}`),
    enabled: !isNew,
  });

  return (
    <AppShell user={meData?.user ?? null} cart={cartData ?? null}>
      <div className="p-4 border-b border-[var(--border)] bg-[var(--surface)]">
        <h1 className="text-lg font-bold flex items-center gap-2">
          <Users className="w-5 h-5 text-[var(--brand)]" />
          {isNew ? 'Create Group Order' : `Group Order #${params.code}`}
        </h1>
      </div>
      <div className="flex-1 overflow-y-auto p-4 max-w-xl space-y-4">
        {isNew ? (
          <button
            onClick={async () => {
              const res = await apiFetch<{ code: string }>('/api/group-orders', { method: 'POST', body: '{}' });
              router.push(`/group/${res.code}`);
            }}
            className="px-4 py-2.5 rounded-xl bg-[var(--brand)] text-white text-sm font-semibold cursor-pointer"
          >
            Generate Shareable Group Link
          </button>
        ) : (
          <>
            <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-2">
              <div className="text-xs font-semibold">Shareable URL</div>
              <code className="block p-2 rounded-lg bg-[var(--surface-muted)] text-xs">
                {typeof window !== 'undefined' ? window.location.href : `/group/${params.code}`}
              </code>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setMsg('');
                try {
                  await apiFetch(`/api/group-orders/${params.code}/items`, {
                    method: 'POST',
                    body: JSON.stringify({
                      guest_name: guestName,
                      dish_id: dishId,
                      diet,
                      allergens: allergens.split(',').map((s) => s.trim()).filter(Boolean),
                    }),
                  });
                  setMsg('Added item with participant guardrail validation!');
                  await refetch();
                } catch (err) {
                  setMsg(err instanceof Error ? err.message : 'Blocked by guardrail');
                }
              }}
              className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-2.5"
            >
              <div className="font-semibold text-sm">Add Friend Item</div>
              {msg && <div className="text-xs text-[var(--brand)]">{msg}</div>}
              <input
                required
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="Friend name"
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  value={dishId}
                  onChange={(e) => setDishId(e.target.value)}
                  placeholder="Dish ID (e.g. dish_0001)"
                  className="px-3 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm"
                />
                <select
                  value={diet}
                  onChange={(e) => setDiet(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm"
                >
                  <option value="veg">Veg</option>
                  <option value="jain">Jain</option>
                  <option value="eggetarian">Eggetarian</option>
                  <option value="nonveg">Non-Veg</option>
                </select>
              </div>
              <input
                value={allergens}
                onChange={(e) => setAllergens(e.target.value)}
                placeholder="Friend allergens (e.g. peanuts)"
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm"
              />
              <button className="px-4 py-2 rounded-xl bg-[var(--brand)] text-white text-xs font-semibold cursor-pointer">
                Add to Group Cart
              </button>
            </form>

            {groupData && (
              <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-2">
                <div className="font-semibold text-sm">Participants ({groupData.members.length})</div>
                {groupData.members.map((m) => (
                  <div key={m.id} className="text-xs p-2 rounded-lg bg-[var(--surface-muted)]">
                    <strong>{m.guestName}</strong> ({m.diet}):{' '}
                    {m.items.map((i) => `${i.quantity}× ${i.dishName}`).join(', ')}
                  </div>
                ))}
                {token && (
                  <button
                    onClick={async () => {
                      await apiFetch(`/api/group-orders/${params.code}/import`, { method: 'POST' });
                      await qc.invalidateQueries({ queryKey: ['cart'] });
                    }}
                    className="mt-2 px-4 py-2 rounded-xl bg-[var(--brand)] text-white text-xs font-semibold cursor-pointer"
                  >
                    Host: Import to My Cart
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
