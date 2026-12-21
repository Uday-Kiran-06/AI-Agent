'use client';

import { useQuery } from '@tanstack/react-query';
import { Heart, Star } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AppShell, type CartSummary } from '@/components/AppShell';
import { apiFetch, getStoredToken } from '@/lib/api';
import { getRestaurantPhoto } from '@/lib/foodImages';

export default function FavoritesPage() {
  const [token, setToken] = useState('');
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
  const { data } = useQuery({
    queryKey: ['favorites', token],
    queryFn: () =>
      apiFetch<{
        favorites: Array<{ id: string; name: string; cuisine: string; area: string; rating: number }>;
      }>('/api/favorites'),
    enabled: Boolean(token),
  });

  return (
    <AppShell user={meData?.user ?? null} cart={cartData ?? null}>
      <div className="p-4 border-b border-[var(--border)] bg-[var(--surface)]">
        <h1 className="text-lg font-bold flex items-center gap-2">
          <Heart className="w-5 h-5 text-[var(--brand)]" /> Favorite Restaurants
        </h1>
      </div>
      <div className="flex-1 overflow-y-auto p-4 grid sm:grid-cols-2 gap-3 content-start">
        {data?.favorites.length ? (
          data.favorites.map((f) => (
            <Link
              key={f.id}
              href={`/restaurants/${f.id}`}
              className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--brand)] overflow-hidden"
            >
              <img
                src={getRestaurantPhoto(f.cuisine, f.id)}
                alt={f.name}
                className="w-full h-28 object-cover"
                loading="lazy"
              />
              <div className="p-3.5">
                <div className="font-bold">{f.name}</div>
                <div className="text-xs text-[var(--text-muted)] flex items-center gap-2 mt-1">
                  <span>{f.cuisine} • {f.area}</span>
                  <span className="flex items-center gap-1">
                    <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                    {f.rating}
                  </span>
                </div>
              </div>
            </Link>
          ))
        ) : (
          <p className="text-sm text-[var(--text-muted)]">No favorites saved yet.</p>
        )}
      </div>
    </AppShell>
  );
}
