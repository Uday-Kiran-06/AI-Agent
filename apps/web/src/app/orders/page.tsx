'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Package } from 'lucide-react';
import { useEffect, useState } from 'react';
import { AppShell, type CartSummary } from '@/components/AppShell';
import { apiFetch, getStoredToken } from '@/lib/api';

interface OrderItem {
  id: string;
  order_number: string;
  restaurant_name: string;
  status: string;
  total_inr: number;
  eta_minutes: number;
  cancellable: boolean;
  is_simulated: boolean;
  items: Array<{ dish_name: string; quantity: number; price_inr: number }>;
  status_history: Array<{ status: string; timestamp: string }>;
}

export default function OrdersPage() {
  const qc = useQueryClient();
  const [token, setToken] = useState('');

  useEffect(() => {
    setToken(getStoredToken());
  }, []);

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

  const { data: ordersData } = useQuery({
    queryKey: ['orders', token],
    queryFn: () => apiFetch<{ orders: OrderItem[] }>('/api/orders'),
    enabled: Boolean(token),
    refetchInterval: 4000,
  });

  return (
    <AppShell user={meData?.user ?? null} cart={cartData ?? null}>
      <div className="p-4 border-b border-[var(--border)] bg-[var(--surface)]">
        <h1 className="text-lg font-bold flex items-center gap-2">
          <Package className="w-5 h-5 text-[var(--brand)]" />
          My Orders & Live Tracking (Simulated)
        </h1>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {ordersData?.orders.map((o) => (
          <div key={o.id} className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-2.5">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-bold text-sm">{o.restaurant_name}</div>
                <div className="text-xs text-[var(--text-muted)]">
                  {o.order_number} • ₹{o.total_inr} {o.eta_minutes > 0 ? `• ETA ~${o.eta_minutes}m` : ''}
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-[var(--brand)]/15 text-[var(--brand)]">
                {o.status}
              </span>
            </div>

            <div className="text-xs text-[var(--text-muted)]">
              {o.items.map((i) => `${i.quantity}× ${i.dish_name}`).join(', ')}
            </div>

            <div className="flex flex-wrap gap-1.5 pt-1">
              {o.status_history.map((ev, idx) => (
                <span key={idx} className="text-[10px] px-2 py-0.5 rounded bg-[var(--surface-muted)] border border-[var(--border)]">
                  {ev.status}
                </span>
              ))}
            </div>

            {o.cancellable && (
              <button
                onClick={async () => {
                  await apiFetch(`/api/orders/${o.id}/cancel`, { method: 'POST', body: '{}' });
                  await qc.invalidateQueries({ queryKey: ['orders'] });
                }}
                className="text-xs text-red-500 font-semibold hover:underline cursor-pointer"
              >
                Cancel Order
              </button>
            )}
          </div>
        ))}
      </div>
    </AppShell>
  );
}
