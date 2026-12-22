'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ShieldAlert, Star } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AppShell, type CartSummary } from '@/components/AppShell';
import { apiFetch, getStoredToken } from '@/lib/api';
import { getDishPhoto, getRestaurantPhoto, getUniqueMenuDishPhotos } from '@/lib/foodImages';

interface MenuResponse {
  restaurant: {
    id: string;
    name: string;
    city: string;
    area: string;
    cuisine: string;
    rating: number;
    isOpen: boolean;
    openHours: string;
    description: string;
  };
  dishes: Array<{
    id: string;
    name: string;
    description: string;
    diet: string;
    isJain: boolean;
    spiceLevel: string;
    allergens: string[];
    priceInr: number;
    deliveryEtaMin: number | null;
    safeForUser: boolean;
    dietCompatible: boolean;
    allergenConflicts: string[];
  }>;
}

export default function RestaurantMenuPage() {
  const params = useParams<{ id: string }>();
  const qc = useQueryClient();
  const [token, setToken] = useState('');
  const [showUnsafe, setShowUnsafe] = useState(false);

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

  const { data } = useQuery({
    queryKey: ['menu', params.id, showUnsafe, token],
    queryFn: () =>
      apiFetch<MenuResponse>(
        `/api/restaurants/${params.id}/menu?include_unsafe=${showUnsafe}`
      ),
    enabled: Boolean(token && params.id),
  });

  return (
    <AppShell user={meData?.user ?? null} cart={cartData ?? null}>
      <div className="p-4 border-b border-[var(--border)] bg-[var(--surface)]">
        <Link href="/discover" className="text-xs text-[var(--text-muted)] flex items-center gap-1 mb-2">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Discover
        </Link>
        {data && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <img
                src={getRestaurantPhoto(data.restaurant.cuisine, data.restaurant.id)}
                alt={data.restaurant.name}
                className="w-16 h-16 rounded-xl object-cover shrink-0 border border-[var(--border)]"
              />
              <div>
                <h1 className="text-lg font-bold">{data.restaurant.name}</h1>
                <div className="text-xs text-[var(--text-muted)] flex items-center gap-2">
                  <span>{data.restaurant.cuisine} • {data.restaurant.area}</span>
                  <span className="flex items-center gap-1">
                    <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                    {data.restaurant.rating}
                  </span>
                  {!data.restaurant.isOpen && (
                    <span className="text-red-500 font-semibold">CLOSED</span>
                  )}
                </div>
              </div>
            </div>
            <label className="text-xs flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showUnsafe}
                onChange={(e) => setShowUnsafe(e.target.checked)}
              />
              Show restricted dishes
            </label>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
        {(() => {
          const dishPhotos = data
            ? getUniqueMenuDishPhotos(data.dishes, data.restaurant.cuisine)
            : {};
          return data?.dishes.map((d) => (
          <div
            key={d.id}
            className="p-3.5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3 min-w-0">
              <img
                src={dishPhotos[d.id] || getDishPhoto(d.name, data.restaurant.cuisine, d.id)}
                alt={d.name}
                className="w-16 h-16 rounded-xl object-cover shrink-0 border border-[var(--border)]"
                loading="lazy"
              />
              <div className="min-w-0">
                <div className="font-semibold text-sm">{d.name}</div>
              <div className="text-xs text-[var(--text-muted)]">{d.description}</div>
              <div className="text-xs mt-1 flex flex-wrap gap-1.5">
                <span className="font-bold">₹{d.priceInr}</span>
                <span>• {d.spiceLevel}</span>
                <span>• {d.isJain ? 'Jain' : d.diet}</span>
                {!d.safeForUser && (
                  <span className="text-red-500 flex items-center gap-1 font-semibold">
                    <ShieldAlert className="w-3.5 h-3.5" />
                    Blocked ({!d.dietCompatible ? 'Diet' : `Allergen: ${d.allergenConflicts.join(', ')}`})
                  </span>
                )}
              </div>
              </div>
            </div>
            <button
              disabled={!d.safeForUser || !data.restaurant.isOpen}
              onClick={async () => {
                await apiFetch('/api/cart/items', {
                  method: 'POST',
                  body: JSON.stringify({ dish_id: d.id, quantity: 1, replace_cart: true }),
                });
                await qc.invalidateQueries({ queryKey: ['cart'] });
              }}
              className="px-3 py-1.5 rounded-xl bg-[var(--brand)] disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
            >
              + Add
            </button>
          </div>
        ));
        })()}
      </div>
    </AppShell>
  );
}
