'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import {
  Compass,
  CreditCard,
  Heart,
  LogIn,
  MessageSquarePlus,
  Moon,
  Package,
  Plug,
  Settings,
  ShoppingBag,
  Sparkles,
  Sun,
  User,
  Users,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { apiFetch } from '@/lib/api';
import { getDishPhoto } from '@/lib/foodImages';

export interface CartSummary {
  restaurantName: string | null;
  items: Array<{
    dishId: string;
    dishName: string;
    quantity: number;
    priceInr: number;
    diet: string;
    isJain: boolean;
    addedBy?: string | null;
  }>;
  subtotalInr: number;
  deliveryFeeInr: number;
  taxInr: number;
  totalInr: number;
  etaMinutes: number;
  exceedsUserBudget: boolean;
  exceedsHighValueThreshold: boolean;
  userBudgetInr: number;
}

export function AppShell({
  user,
  cart,
  onUpdateQty,
  onClearCart,
  onCheckout,
  onNewChat,
  children,
}: {
  user: { name: string; city: string; diet: string; allergens: string[] } | null;
  cart: CartSummary | null;
  onUpdateQty?: (dishId: string, qty: number) => void;
  onClearCart?: () => void;
  onCheckout?: () => void;
  onNewChat?: () => void;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const qc = useQueryClient();
  const [dark, setDark] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'UPI' | 'Card' | 'COD'>('UPI');

  const handlePayNow = async () => {
    if (paying) return;
    setPayError(null);
    setPaying(true);
    try {
      if (onCheckout) {
        await onCheckout();
        return;
      }
      const prev = await apiFetch<{
        confirmation_id: string;
        total_inr: number;
        requires_high_value_confirmation: boolean;
      }>('/api/orders/preview', { method: 'POST', body: '{}' });

      let highValConfirmed = false;
      if (prev.requires_high_value_confirmation) {
        if (!window.confirm(`Order total is ₹${prev.total_inr} (above ₹2,000). Confirm payment?`)) {
          return;
        }
        highValConfirmed = true;
      }

      await apiFetch('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          confirmation_id: prev.confirmation_id,
          high_value_confirmed: highValConfirmed,
        }),
      });
      await qc.invalidateQueries({ queryKey: ['cart'] });
      await qc.invalidateQueries({ queryKey: ['orders'] });
      setMobileCartOpen(false);
      router.push('/orders');
    } catch (err) {
      setPayError(err instanceof Error ? err.message : 'Payment failed');
    } finally {
      setPaying(false);
    }
  };

  const toggleTheme = () => {
    setDark((d) => {
      const next = !d;
      document.documentElement.classList.toggle('dark', next);
      return next;
    });
  };

  const navItems = [
    { href: '/', label: 'Genie AI', icon: Sparkles },
    { href: '/discover', label: 'Discover', icon: Compass },
    { href: '/orders', label: 'My Orders', icon: Package },
    { href: '/favorites', label: 'Favorites', icon: Heart },
    { href: '/mcp-setup', label: 'MCP Connect', icon: Plug },
    { href: '/profile', label: 'Settings', icon: Settings },
  ];

  const totalQty = cart?.items.reduce((s, i) => s + i.quantity, 0) ?? 0;

  const CartBody = (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
        <div className="flex items-center gap-2 font-semibold">
          <ShoppingBag className="w-4 h-4 text-[var(--brand)]" />
          <span>Live Cart ({totalQty})</span>
        </div>
        {cart && cart.items.length > 0 && onClearCart && (
          <button
            onClick={onClearCart}
            className="text-xs text-[var(--text-muted)] hover:text-red-500 cursor-pointer"
          >
            Clear
          </button>
        )}
      </div>

      {!cart || cart.items.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center p-6 text-sm text-[var(--text-muted)]">
          <ShoppingBag className="w-8 h-8 mb-2 opacity-40" />
          <p>Your cart is empty.</p>
          <p className="text-xs mt-1">Ask Genie or browse restaurants to add dishes.</p>
        </div>
      ) : (
        <>
          <div className="py-2 text-xs text-[var(--text-muted)] border-b border-[var(--border)]">
            From <strong className="text-[var(--text)]">{cart.restaurantName}</strong> • ETA ~
            {cart.etaMinutes} mins
          </div>

          <div className="flex-1 overflow-y-auto py-3 space-y-2.5">
            {cart.items.map((item) => (
              <div
                key={item.dishId}
                className="p-2.5 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <img
                    src={getDishPhoto(item.dishName)}
                    alt={item.dishName}
                    className="w-9 h-9 rounded-lg object-cover shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{item.dishName}</div>
                    <div className="text-xs text-[var(--text-muted)] flex items-center gap-1.5">
                      <span>₹{item.priceInr}</span>
                      <span className="uppercase text-[10px] px-1.5 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)]">
                        {item.isJain ? 'JAIN' : item.diet}
                      </span>
                      {item.addedBy && <span>• by {item.addedBy}</span>}
                    </div>
                  </div>
                </div>
                {onUpdateQty && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => onUpdateQty(item.dishId, item.quantity - 1)}
                      className="w-6 h-6 rounded-md bg-[var(--surface)] border border-[var(--border)] text-xs font-bold cursor-pointer"
                    >
                      -
                    </button>
                    <span className="text-xs font-semibold w-4 text-center">{item.quantity}</span>
                    <button
                      onClick={() => onUpdateQty(item.dishId, item.quantity + 1)}
                      className="w-6 h-6 rounded-md bg-[var(--surface)] border border-[var(--border)] text-xs font-bold cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="pt-3 border-t border-[var(--border)] space-y-1.5 text-xs">
            <div className="flex justify-between text-[var(--text-muted)]">
              <span>Subtotal</span>
              <span>₹{cart.subtotalInr}</span>
            </div>
            <div className="flex justify-between text-[var(--text-muted)]">
              <span>Delivery Fee</span>
              <span>{cart.deliveryFeeInr === 0 ? 'FREE' : `₹${cart.deliveryFeeInr}`}</span>
            </div>
            <div className="flex justify-between text-[var(--text-muted)]">
              <span>Taxes (5% GST)</span>
              <span>₹{cart.taxInr}</span>
            </div>
            <div className="flex justify-between text-sm font-bold pt-1.5 border-t border-[var(--border)]">
              <span>Total Payable</span>
              <span>₹{cart.totalInr}</span>
            </div>

            {cart.exceedsUserBudget && (
              <div className="p-2 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 text-[11px]">
                Exceeds profile budget (₹{cart.userBudgetInr}).
              </div>
            )}
            {cart.exceedsHighValueThreshold && (
              <div className="p-2 rounded-lg bg-red-500/10 text-red-600 dark:text-red-400 text-[11px]">
                Above ₹2,000 — requires explicit high-value confirmation.
              </div>
            )}

            <div className="pt-1">
              <div className="flex gap-1 mb-2">
                {(['UPI', 'Card', 'COD'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPaymentMethod(m)}
                    className={`flex-1 py-1 rounded-lg text-[11px] font-medium border cursor-pointer transition ${
                      paymentMethod === m
                        ? 'border-[var(--brand)] bg-[var(--brand)]/10 text-[var(--brand)]'
                        : 'border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)]'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              {payError && (
                <div className="mb-1.5 text-[11px] text-red-500 font-medium">{payError}</div>
              )}
              <button
                onClick={handlePayNow}
                disabled={paying}
                className="w-full py-2.5 rounded-xl bg-[var(--brand)] hover:bg-[var(--brand-hover)] disabled:opacity-50 text-white font-semibold text-sm transition cursor-pointer flex items-center justify-center gap-1.5"
              >
                <CreditCard className="w-4 h-4" />
                {paying
                  ? 'Processing Payment...'
                  : `Pay Now (${paymentMethod}) • ₹${cart.totalInr}`}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );

  return (
    <div className="h-screen flex flex-col lg:grid lg:grid-cols-[250px_1fr_320px] overflow-hidden">
      {/* Left Sidebar */}
      <aside className="hidden lg:flex flex-col bg-[var(--surface)] border-r border-[var(--border)] p-4">
        <div className="flex items-center justify-between mb-4">
          <Link href="/" className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-[var(--brand)] text-white flex items-center justify-center font-bold">
              T
            </span>
            <div>
              <div className="font-bold text-base leading-tight">Twiggy</div>
              <div className="text-[11px] text-[var(--text-muted)]">Genie AI</div>
            </div>
          </Link>
          <button
            onClick={toggleTheme}
            className="p-1.5 rounded-lg border border-[var(--border)] hover:bg-[var(--surface-muted)] cursor-pointer"
            title="Toggle theme"
          >
            {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        {onNewChat && (
          <button
            onClick={onNewChat}
            className="mb-3 flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-[var(--brand)] hover:bg-[var(--brand-hover)] text-white text-sm font-medium transition cursor-pointer"
          >
            <MessageSquarePlus className="w-4 h-4" />
            New Conversation
          </button>
        )}

        <nav className="flex-1 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition ${
                  active
                    ? 'bg-[var(--brand)]/10 text-[var(--brand)]'
                    : 'text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]'
                }`}
              >
                <Icon className="w-4 h-4" />
                {item.label}
              </Link>
            );
          })}
          <Link
            href="/group/new"
            className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
          >
            <Users className="w-4 h-4" />
            Group Order
          </Link>
        </nav>

        <div className="pt-3 border-t border-[var(--border)]">
          {user ? (
            <Link
              href="/profile"
              className="flex items-center gap-2.5 p-2 rounded-xl hover:bg-[var(--surface-muted)]"
            >
              <div className="w-8 h-8 rounded-full bg-[var(--brand)]/15 text-[var(--brand)] flex items-center justify-center">
                <User className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold truncate">{user.name}</div>
                <div className="text-[11px] text-[var(--text-muted)] truncate">
                  {user.city} • {user.diet.toUpperCase()}
                </div>
              </div>
            </Link>
          ) : (
            <Link
              href="/login"
              className="flex items-center justify-center gap-2 py-2 rounded-xl border border-[var(--border)] text-sm font-medium hover:bg-[var(--surface-muted)]"
            >
              <LogIn className="w-4 h-4" />
              Sign In
            </Link>
          )}
        </div>
      </aside>

      {/* Mobile Top Bar */}
      <header className="lg:hidden flex items-center justify-between px-4 py-3 bg-[var(--surface)] border-b border-[var(--border)]">
        <Link href="/" className="font-bold text-base flex items-center gap-2">
          <span className="w-7 h-7 rounded-lg bg-[var(--brand)] text-white flex items-center justify-center text-sm">
            T
          </span>
          Twiggy Genie
        </Link>
        <div className="flex items-center gap-2">
          <Link href="/discover" className="p-2 rounded-lg border border-[var(--border)]">
            <Compass className="w-4 h-4" />
          </Link>
          <Link href="/orders" className="p-2 rounded-lg border border-[var(--border)]">
            <Package className="w-4 h-4" />
          </Link>
          <button
            onClick={() => setMobileCartOpen(true)}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--brand)] text-white text-xs font-semibold"
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            {totalQty}
          </button>
        </div>
      </header>

      {/* Center Workspace */}
      <main className="flex-1 min-h-0 flex flex-col overflow-hidden">{children}</main>

      {/* Desktop Right Cart Sidebar */}
      <aside className="hidden lg:flex flex-col bg-[var(--surface)] border-l border-[var(--border)] p-4 overflow-hidden">
        {CartBody}
      </aside>

      {/* Mobile Cart Bottom Sheet */}
      {mobileCartOpen && (
        <div className="lg:hidden fixed inset-0 z-50 bg-black/50 flex items-end">
          <div className="w-full max-h-[80vh] bg-[var(--surface)] rounded-t-2xl p-4 flex flex-col">
            <div className="flex justify-end mb-2">
              <button onClick={() => setMobileCartOpen(false)} className="p-1">
                <X className="w-5 h-5" />
              </button>
            </div>
            {CartBody}
          </div>
        </div>
      )}
    </div>
  );
}
