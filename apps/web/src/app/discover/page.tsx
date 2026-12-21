'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, Heart, Search, Star } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AppShell, type CartSummary } from '@/components/AppShell';
import { apiFetch, getStoredToken } from '@/lib/api';
import { getDishPhoto, getRestaurantPhoto } from '@/lib/foodImages';

interface RestaurantCard {
  id: string;
  name: string;
  city: string;
  area: string;
  cuisine: string;
  rating: number;
  deliveryEtaMin: number | null;
  matchingDishes: Array<{ id: string; name: string; priceInr: number; spiceLevel: string }>;
}

export default function DiscoverPage() {
  const qc = useQueryClient();
  const [token, setToken] = useState('');
  const [query, setQuery] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [maxEta, setMaxEta] = useState('');
  const [favIds, setFavIds] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    setToken(getStoredToken());
  }, []);

  const { data: favData } = useQuery({
    queryKey: ['favorites', token],
    queryFn: () => apiFetch<{ favorites: Array<{ id: string }> }>('/api/favorites'),
    enabled: Boolean(token),
  });

  useEffect(() => {
    if (favData?.favorites) {
      setFavIds(new Set(favData.favorites.map((f) => f.id)));
    }
  }, [favData]);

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

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['restaurants', token, query, maxPrice, maxEta],
    queryFn: () => {
      const params = new URLSearchParams({ limit: '20' });
      if (query) params.set('query', query);
      if (maxPrice) params.set('max_price', maxPrice);
      if (maxEta) params.set('max_eta', maxEta);
      return apiFetch<{ restaurants: RestaurantCard[] }>(`/api/restaurants?${params.toString()}`);
    },
    enabled: Boolean(token),
  });

  const addDish = async (dishId: string, dishName: string) => {
    try {
      await apiFetch('/api/cart/items', {
        method: 'POST',
        body: JSON.stringify({ dish_id: dishId, quantity: 1, replace_cart: true }),
      });
      await qc.invalidateQueries({ queryKey: ['cart'] });
      setToast(`Added ${dishName} to cart!`);
      setTimeout(() => setToast(null), 2500);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Could not add item');
      setTimeout(() => setToast(null), 3500);
    }
  };

  return (
    <AppShell
      user={meData?.user ?? null}
      cart={cartData ?? null}
      onUpdateQty={async (dishId, qty) => {
        await apiFetch(`/api/cart/items/${dishId}`, {
          method: 'PATCH',
          body: JSON.stringify({ quantity: qty }),
        });
        await qc.invalidateQueries({ queryKey: ['cart'] });
      }}
      onClearCart={async () => {
        await apiFetch('/api/cart', { method: 'DELETE' });
        await qc.invalidateQueries({ queryKey: ['cart'] });
      }}
    >
      <div className="p-4 border-b border-[var(--border)] bg-[var(--surface)] space-y-3">
        <h1 className="text-lg font-bold">Discover Safe Restaurants</h1>
        <div className="flex flex-wrap gap-2">
          <div className="flex-1 min-w-[200px] relative">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-[var(--text-muted)]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search restaurant, cuisine, or area..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm"
            />
          </div>
          <input
            type="number"
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value)}
            placeholder="Max ₹"
            className="w-24 px-3 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm"
          />
          <input
            type="number"
            value={maxEta}
            onChange={(e) => setMaxEta(e.target.value)}
            placeholder="Max mins"
            className="w-28 px-3 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm"
          />
          <button
            onClick={() => void refetch()}
            className="px-4 py-2 rounded-xl bg-[var(--brand)] text-white text-sm font-semibold cursor-pointer"
          >
            Filter
          </button>
        </div>
      </div>

      {toast && (
        <div className="mx-4 mt-3 px-3 py-2 rounded-xl bg-[var(--brand)]/10 border border-[var(--brand)]/30 text-xs font-medium">
          {toast}
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-4 grid sm:grid-cols-2 auto-rows-max gap-4 content-start">
        {!token ? (
          <div className="col-span-full text-sm text-[var(--text-muted)]">
            Please <Link href="/login" className="text-[var(--brand)] underline">sign in</Link> to browse restaurants.
          </div>
        ) : isLoading ? (
          Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-56 rounded-2xl bg-[var(--surface-muted)] animate-pulse" />
          ))
        ) : (
          data?.restaurants.map((r) => {
            const isFav = favIds.has(r.id);
            return (
              <div
                key={r.id}
                className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] overflow-hidden flex flex-col"
              >
                <div className="h-36 w-full shrink-0 bg-[var(--surface-muted)] overflow-hidden relative">
                  <Link href={`/restaurants/${r.id}`} className="block w-full h-full">
                    <img
                      src={getRestaurantPhoto(r.cuisine, r.id)}
                      alt={r.name}
                      className="w-full h-full object-cover hover:scale-105 transition duration-300"
                      loading="lazy"
                    />
                  </Link>
                  <button
                    onClick={async (e) => {
                      e.stopPropagation();
                      const res = await apiFetch<{ favorited: boolean }>(`/api/favorites/${r.id}`, {
                        method: 'POST',
                      });
                      setFavIds((prev) => {
                        const next = new Set(prev);
                        if (res.favorited) next.add(r.id);
                        else next.delete(r.id);
                        return next;
                      });
                    }}
                    className="absolute top-2.5 right-2.5 p-1.5 rounded-full bg-white/90 dark:bg-black/70 text-[var(--text)] hover:text-red-500 cursor-pointer shadow-sm"
                    title="Favorite"
                  >
                    <Heart className={`w-4 h-4 ${isFav ? 'text-red-500 fill-red-500' : ''}`} />
                  </button>
                </div>

                <Link href={`/restaurants/${r.id}`} className="p-3.5 pb-2 block hover:bg-[var(--surface-muted)]/40">
                  <div className="font-bold text-base hover:text-[var(--brand)]">{r.name}</div>
                  <div className="text-xs text-[var(--text-muted)] flex items-center gap-3 mt-1">
                    <span>{r.cuisine}</span>
                    <span className="flex items-center gap-1">
                      <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                      {r.rating}
                    </span>
                    {r.deliveryEtaMin && (
                      <span className="flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        {r.deliveryEtaMin}m
                      </span>
                    )}
                  </div>
                </Link>

                <div className="p-3.5 pt-1 space-y-1.5">
                  {r.matchingDishes.slice(0, 2).map((d) => (
                    <div
                      key={d.id}
                      className="flex items-center justify-between gap-2 text-xs p-2 rounded-xl bg-[var(--surface-muted)]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <img
                          src={getDishPhoto(d.name, r.cuisine)}
                          alt={d.name}
                          className="w-9 h-9 rounded-lg object-cover shrink-0"
                          loading="lazy"
                        />
                        <span className="truncate font-medium">
                          {d.name} • ₹{d.priceInr}
                        </span>
                      </div>
                      <button
                        onClick={() => void addDish(d.id, d.name)}
                        className="px-2.5 py-1 rounded-lg bg-[var(--brand)] hover:bg-[var(--brand-hover)] text-white font-semibold shrink-0 cursor-pointer"
                      >
                        + Add
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            );
          })
        )}
      </div>
    </AppShell>
  );
}
