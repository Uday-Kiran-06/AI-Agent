'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  ChevronDown,
  Clock,
  CloudSun,
  MapPin,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  ShieldAlert,
  Sparkles,
  Truck,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { AppShell, type CartSummary } from '@/components/AppShell';
import { apiFetch, getStoredToken, setStoredToken } from '@/lib/api';
import { getDishPhoto, getRestaurantPhoto } from '@/lib/foodImages';

interface ToolTrace {
  tool: string;
  label: string;
  args: Record<string, unknown>;
  result: unknown;
  durationMs: number;
  success: boolean;
  blockedByGuardrail?: string;
}

interface ChatMsg {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  traces?: ToolTrace[];
}

interface UserMe {
  id: string;
  name: string;
  email: string;
  city: string;
  address: string;
  diet: string;
  allergens: string[];
  defaultBudgetPaise: number;
}

interface RecommendationsData {
  period: string;
  weather: { available: boolean; condition?: string; tempC?: number };
  cravingTip?: string;
  suggestedPrompt?: string;
  usualOrder?: { restaurantName: string; dishName: string; priceInr: number } | null;
  preferences?: {
    preferredCuisines?: string[];
    preferredSpice?: string | null;
    learnedPreferences?: Array<{ key: string; value: string; weight: number }>;
  };
}

interface ActiveOrderItem {
  id: string;
  orderNumber: string;
  status: string;
  etaMinutes: number;
  restaurantName: string;
  totalInr: number;
}

const ORDER_STAGES = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;

const SUGGESTED_PROMPTS = [
  'Order something spicy under ₹300 that arrives in 30 minutes',
  'Bhai, 300 ke andar kuch spicy veg order karo',
  'I am hungry, get me something good',
  'Make it two',
  'Where is my order?',
];

function makeMsgId(prefix: string) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function renderFormattedText(text: string) {
  const parts = text.split(/(\*\*.*?\*\*)/g);
  return parts.map((part, idx) =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
      <strong key={idx}>{part.slice(2, -2)}</strong>
    ) : (
      <span key={idx}>{part}</span>
    )
  );
}

export default function GenieWorkspacePage() {
  const qc = useQueryClient();
  const [token, setToken] = useState<string>('');
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Hi! I am **Genie** — your cravings, one conversation. Tell me what you want to eat in English or Hinglish, and I will find safe options, check delivery ETA, and preview your order before placing it.',
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceLang, setVoiceLang] = useState<'en-IN' | 'hi-IN'>('en-IN');
  const [liveToast, setLiveToast] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setToken(getStoredToken());
  }, []);

  const { data: meData, isError: meError } = useQuery({
    queryKey: ['me', token],
    queryFn: () => apiFetch<{ user: UserMe }>('/api/auth/me'),
    enabled: Boolean(token),
    retry: false,
  });

  useEffect(() => {
    if (meError && token) {
      setStoredToken('');
      setToken('');
    }
  }, [meError, token]);

  const { data: cartData } = useQuery({
    queryKey: ['cart', token],
    queryFn: () => apiFetch<CartSummary>('/api/cart'),
    enabled: Boolean(token),
    retry: false,
  });

  const { data: recData } = useQuery({
    queryKey: ['recommendations', token, meData?.user?.city],
    queryFn: () => apiFetch<RecommendationsData>('/api/recommendations'),
    enabled: Boolean(token),
    staleTime: 120_000,
    retry: false,
  });

  const { data: ordersData } = useQuery({
    queryKey: ['orders', token],
    queryFn: () => apiFetch<{ orders: ActiveOrderItem[] }>('/api/orders'),
    enabled: Boolean(token),
    retry: false,
  });

  const activeOrder =
    ordersData?.orders?.find((o) =>
      ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY'].includes(o.status)
    ) ?? null;

  const user = meData?.user ?? null;

  // Live SSE order tracking pushed into chat
  useEffect(() => {
    if (!token) return;
    const es = new EventSource(`/api/orders/stream?token=${encodeURIComponent(token)}`);
    es.addEventListener('order_update', (ev) => {
      const ord = JSON.parse(ev.data) as {
        orderNumber: string;
        restaurantName: string;
        status: string;
        etaMinutes: number;
      };
      const text = `Live Update (Simulated): Order **${ord.orderNumber}** from **${ord.restaurantName}** is now **${ord.status}**${
        ord.etaMinutes > 0 ? ` (ETA ~${ord.etaMinutes} mins)` : ''
      }.`;
      setMessages((prev) => [
        ...prev,
        { id: makeMsgId('sse'), role: 'assistant', content: text },
      ]);
      setLiveToast(`${ord.orderNumber}: ${ord.status}`);
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['recommendations'] });
      setTimeout(() => setLiveToast(null), 5000);
    });
    return () => es.close();
  }, [token]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleDemoLogin = async (email: string) => {
    const res = await apiFetch<{ token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password: 'password123' }),
    });
    setStoredToken(res.token);
    setToken(res.token);
    await qc.invalidateQueries();
  };

  const handleCityChange = async (city: string) => {
    if (!user) return;
    await apiFetch('/api/auth/profile', {
      method: 'PUT',
      body: JSON.stringify({ city }),
    });
    await qc.invalidateQueries({ queryKey: ['me'] });
  };

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    if (!token) {
      setLiveToast('Please sign in or pick a 1-click demo profile first.');
      return;
    }

    setSending(true);
    setInput('');
    const userMsgId = makeMsgId('u');
    const assistantMsgId = makeMsgId('a');

    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: 'user', content: trimmed },
      { id: assistantMsgId, role: 'assistant', content: '', traces: [] },
    ]);

    try {
      const resp = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ message: trimmed, conversationId, stream: true }),
      });

      if (!resp.ok) {
        const errJson = (await resp.json().catch(() => ({}))) as { message?: string; error?: string };
        if (resp.status === 401) {
          setStoredToken('');
          setToken('');
          throw new Error('Session expired. Please sign in or pick a 1-click demo profile.');
        }
        throw new Error(errJson.message || errJson.error || `Server returned ${resp.status}`);
      }

      const contentType = resp.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const payload = await resp.json();
        setConversationId(payload.conversationId);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? { ...m, content: payload.reply as string, traces: payload.toolTraces || [] }
              : m
          )
        );
        await qc.invalidateQueries({ queryKey: ['cart'] });
        await qc.invalidateQueries({ queryKey: ['orders'] });
        await qc.invalidateQueries({ queryKey: ['recommendations'] });
        return;
      }

      const reader = resp.body?.getReader();
      if (!reader) throw new Error('Streaming unavailable');
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split('\n\n');
        buffer = chunks.pop() || '';

        for (const chunk of chunks) {
          const lines = chunk.split('\n');
          const evLine = lines.find((l) => l.startsWith('event: '));
          const dataLine = lines.find((l) => l.startsWith('data: '));
          if (!evLine || !dataLine) continue;
          const ev = evLine.slice(7).trim();
          const payload = JSON.parse(dataLine.slice(6));

          if (ev === 'tool_end') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? { ...m, traces: [...(m.traces || []), payload as ToolTrace] }
                  : m
              )
            );
          } else if (ev === 'token') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? { ...m, content: m.content + (payload.text as string) }
                  : m
              )
            );
          } else if (ev === 'done') {
            setConversationId(payload.conversationId);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, content: payload.reply as string } : m
              )
            );
            await qc.invalidateQueries({ queryKey: ['cart'] });
            await qc.invalidateQueries({ queryKey: ['orders'] });
            await qc.invalidateQueries({ queryKey: ['recommendations'] });
            if (ttsEnabled && 'speechSynthesis' in window) {
              const utt = new SpeechSynthesisUtterance(
                String(payload.reply).replace(/\*\*/g, '')
              );
              utt.lang = voiceLang;
              window.speechSynthesis.speak(utt);
            }
          }
        }
      }
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId
            ? {
                ...m,
                content: `Error: ${err instanceof Error ? err.message : 'Failed to reach Genie.'}`,
              }
            : m
        )
      );
    } finally {
      setSending(false);
    }
  };

  const toggleVoice = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      setLiveToast('Speech recognition is not supported in this browser.');
      return;
    }
    const rec = new SR();
    rec.lang = voiceLang;
    setListening(true);
    rec.onresult = (e) => {
      const transcript = e.results[0][0].transcript;
      setInput(transcript);
    };
    rec.onerror = () => setLiveToast('Microphone permission denied or unavailable.');
    rec.onend = () => setListening(false);
    rec.start();
  };

  const handleCheckout = async () => {
    try {
      const prev = await apiFetch<{
        confirmation_id: string;
        total_inr: number;
        requires_high_value_confirmation: boolean;
      }>('/api/orders/preview', { method: 'POST', body: '{}' });

      let highValConfirmed = false;
      if (prev.requires_high_value_confirmation) {
        if (!window.confirm(`Order total is ₹${prev.total_inr} (above ₹2,000). Confirm order?`)) {
          return;
        }
        highValConfirmed = true;
      }
      const order = await apiFetch<{ order_number: string; restaurant_name: string; total_inr: number }>(
        '/api/orders',
        {
          method: 'POST',
          body: JSON.stringify({
            confirmation_id: prev.confirmation_id,
            high_value_confirmed: highValConfirmed,
          }),
        }
      );
      setMessages((prevMsgs) => [
        ...prevMsgs,
        {
          id: makeMsgId('ord'),
          role: 'assistant',
          content: `Simulated order **${order.order_number}** placed at **${order.restaurant_name}** for **₹${order.total_inr}**!`,
        },
      ]);
      await qc.invalidateQueries({ queryKey: ['cart'] });
    } catch (err) {
      setLiveToast(err instanceof Error ? err.message : 'Checkout failed');
    }
  };

  return (
    <AppShell
      user={user}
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
      onCheckout={handleCheckout}
      onNewChat={() => {
        setConversationId(undefined);
        setMessages([
          {
            id: 'welcome_new',
            role: 'assistant',
            content: 'Started a fresh conversation. What are you craving?',
          },
        ]);
      }}
    >
      {/* Top Location & Safety Bar */}
      <div className="px-4 py-2.5 bg-[var(--surface)] border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm">
          <MapPin className="w-4 h-4 text-[var(--brand)]" />
          <select
            value={user?.city ?? 'Bengaluru'}
            onChange={(e) => handleCityChange(e.target.value)}
            disabled={!user}
            className="bg-transparent font-semibold focus:outline-none cursor-pointer"
          >
            {['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'].map((c) => (
              <option key={c} value={c} className="bg-[var(--surface)]">
                {c}
              </option>
            ))}
          </select>
          {user && (
            <div className="flex items-center gap-1.5 ml-2">
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                {user.diet.toUpperCase()}
              </span>
              {user.allergens.map((a) => (
                <span
                  key={a}
                  className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-500/15 text-red-600 dark:text-red-400"
                >
                  No {a}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <select
            value={voiceLang}
            onChange={(e) => setVoiceLang(e.target.value as 'en-IN' | 'hi-IN')}
            className="text-xs px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]"
          >
            <option value="en-IN">EN-IN</option>
            <option value="hi-IN">HI-IN</option>
          </select>
          <button
            onClick={() => setTtsEnabled((v) => !v)}
            className="p-1.5 rounded-lg border border-[var(--border)] hover:bg-[var(--surface-muted)] cursor-pointer"
            title="Toggle voice replies"
          >
            {ttsEnabled ? <Volume2 className="w-4 h-4 text-[var(--brand)]" /> : <VolumeX className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Live Toast */}
      {liveToast && (
        <div className="mx-4 mt-3 px-3 py-2 rounded-xl bg-[var(--brand)]/10 border border-[var(--brand)]/30 text-xs font-medium flex justify-between items-center">
          <span>{liveToast}</span>
          <button onClick={() => setLiveToast(null)} className="underline ml-2">
            Dismiss
          </button>
        </div>
      )}

      {/* Feature 1 & 5: Live Weather + Time-of-Day + Order My Usual + Taste Memory Bar */}
      {token && recData && (
        <div className="mx-4 mt-3 px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text)]">
            <CloudSun className="w-3.5 h-3.5 text-[var(--brand)] shrink-0" />
            {recData.weather.available
              ? `${recData.weather.tempC}°C ${recData.weather.condition}`
              : recData.period.toUpperCase()}
          </span>
          {recData.cravingTip && (
            <span className="text-[var(--text-muted)] hidden sm:inline">• {recData.cravingTip}</span>
          )}
          {recData.suggestedPrompt && (
            <button
              onClick={() => sendMessage(recData.suggestedPrompt!)}
              disabled={sending}
              className="px-2.5 py-0.5 rounded-full bg-[var(--brand)]/10 text-[var(--brand)] font-semibold hover:bg-[var(--brand)]/20 cursor-pointer"
            >
              Try: {recData.suggestedPrompt}
            </button>
          )}
          {recData.usualOrder && (
            <button
              onClick={() =>
                sendMessage(
                  `Order my usual: ${recData.usualOrder!.dishName} from ${recData.usualOrder!.restaurantName}`
                )
              }
              disabled={sending}
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-semibold hover:bg-emerald-500/20 cursor-pointer"
              title={`Reorder ${recData.usualOrder.dishName} (₹${recData.usualOrder.priceInr})`}
            >
              <RotateCcw className="w-3 h-3" />
              Usual: {recData.usualOrder.dishName}
            </button>
          )}
          {recData.preferences?.learnedPreferences
            ?.filter((p) => p.key === 'cuisine')
            .slice(0, 2)
            .map((p) => (
              <span
                key={`${p.key}_${p.value}`}
                className="px-2 py-0.5 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] text-[11px] text-[var(--text-muted)]"
              >
                Loves {p.value}
              </span>
            ))}
        </div>
      )}

      {/* Feature 4: In-Chat Live Order Tracker Banner */}
      {token && activeOrder && (
        <div className="mx-4 mt-2.5 p-3 rounded-xl bg-[var(--surface)] border border-[var(--brand)]/30 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-2">
            <div className="flex items-center gap-2 font-semibold">
              <Truck className="w-4 h-4 text-[var(--brand)] shrink-0" />
              <span>
                {activeOrder.orderNumber} • {activeOrder.restaurantName}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-[var(--brand)]/10 text-[var(--brand)] font-bold">
                {activeOrder.status.replace(/_/g, ' ')}
              </span>
            </div>
            <div className="flex items-center gap-3 text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                {activeOrder.etaMinutes > 0 ? `~${activeOrder.etaMinutes}m` : 'Arriving'}
              </span>
              <Link href="/orders" className="text-[var(--brand)] font-semibold hover:underline">
                Details →
              </Link>
            </div>
          </div>
          <div className="grid grid-cols-5 gap-1">
            {ORDER_STAGES.map((stage, i) => {
              const currentIdx = ORDER_STAGES.indexOf(
                activeOrder.status as (typeof ORDER_STAGES)[number]
              );
              const done = i <= currentIdx;
              return (
                <div key={stage} className="flex flex-col gap-1">
                  <div
                    className={`h-1.5 rounded-full transition-colors ${
                      done ? 'bg-[var(--brand)]' : 'bg-[var(--surface-muted)]'
                    }`}
                  />
                  <span className="text-[9px] text-[var(--text-muted)] truncate">
                    {stage.replace(/_/g, ' ')}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Unauthenticated Hero / 1-Click Demo Banner */}
      {!token && (
        <div className="m-4 p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-bold text-base flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[var(--brand)]" />
                Your cravings. One conversation.
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Pick a 1-click demo profile or <Link href="/login" className="text-[var(--brand)] underline">sign in</Link> to start ordering over MCP.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => handleDemoLogin('aarav@twiggy.in')}
                className="px-3 py-1.5 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-xs font-semibold hover:border-[var(--brand)] cursor-pointer"
              >
                Aarav (Veg • No Peanuts • BLR)
              </button>
              <button
                onClick={() => handleDemoLogin('diya@twiggy.in')}
                className="px-3 py-1.5 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-xs font-semibold hover:border-[var(--brand)] cursor-pointer"
              >
                Diya (Jain • Mumbai)
              </button>
              <button
                onClick={() => handleDemoLogin('kabir@twiggy.in')}
                className="px-3 py-1.5 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-xs font-semibold hover:border-[var(--brand)] cursor-pointer"
              >
                Kabir (Non-Veg • HYD)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Chat Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.map((m) => (
          <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
            {m.traces && m.traces.length > 0 && (
              <div className="mb-1.5 space-y-1 max-w-[85%]">
                {m.traces.map((t, idx) => (
                  <details
                    key={`${m.id}_t_${idx}`}
                    className={`rounded-xl px-3 py-1.5 text-xs border ${
                      t.blockedByGuardrail
                        ? 'bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-400'
                        : 'bg-[var(--surface)] border-[var(--border)] text-[var(--text-muted)]'
                    }`}
                  >
                    <summary className="cursor-pointer flex items-center gap-1.5 font-medium list-none">
                      {t.blockedByGuardrail ? (
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                      ) : t.success ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      ) : (
                        <Wrench className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>
                        {t.label} ({t.tool}) • {t.durationMs}ms
                        {t.blockedByGuardrail ? ` • Blocked: ${t.blockedByGuardrail}` : ''}
                      </span>
                      <ChevronDown className="w-3 h-3 ml-auto" />
                    </summary>
                    <pre className="mt-2 p-2 rounded-lg bg-[var(--surface-muted)] text-[11px] overflow-x-auto max-h-48">
                      {JSON.stringify({ args: t.args, result: t.result }, null, 2)}
                    </pre>
                  </details>
                ))}
              </div>
            )}

            <div
              className={`max-w-[82%] px-4 py-2.5 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap ${
                m.role === 'user'
                  ? 'bg-[var(--brand)] text-white rounded-br-sm'
                  : 'bg-[var(--surface)] border border-[var(--border)] rounded-bl-sm'
              }`}
            >
              {m.content ? renderFormattedText(m.content) : sending ? 'Thinking...' : ''}
            </div>

            {m.role === 'assistant' && m.traces && m.traces.length > 0 && (() => {
              const searchTrace = [...m.traces]
                .reverse()
                .find((t) => t.tool === 'search_restaurants' && t.success);
              const restaurants = (searchTrace?.result as {
                restaurants?: Array<{
                  id: string;
                  name: string;
                  cuisine: string;
                  rating: number;
                  deliveryEtaMin: number | null;
                  matchingDishes: Array<{ id: string; name: string; priceInr: number }>;
                }>;
              })?.restaurants;

              const previewTrace = [...m.traces]
                .reverse()
                .find((t) => t.tool === 'preview_order' && t.success);
              const preview = previewTrace?.result as
                | {
                    restaurant?: { id: string | null; name: string | null };
                    items?: Array<{ dishId: string; dishName: string; priceInr: number; quantity: number }>;
                    total_inr?: number;
                    eta_minutes?: number;
                  }
                | undefined;

              const prefTrace = [...m.traces]
                .reverse()
                .find((t) => t.tool === 'get_user_preferences' && t.success);
              const learnedDish = (
                prefTrace?.result as {
                  learnedPreferences?: Array<{ key: string; value: string }>;
                }
              )?.learnedPreferences?.find((p) => p.key === 'dish')?.value;

              return (
                <>
                  {restaurants && restaurants.length > 0 && (
                    <div className="mt-2 flex gap-2.5 overflow-x-auto max-w-[90%] pb-1">
                      {restaurants.slice(0, 3).map((r) => (
                        <div
                          key={r.id}
                          className="w-56 shrink-0 rounded-2xl bg-[var(--surface)] border border-[var(--border)] overflow-hidden"
                        >
                          <Link href={`/restaurants/${r.id}`} className="block h-24 overflow-hidden">
                            <img
                              src={getRestaurantPhoto(r.cuisine, r.id)}
                              alt={r.name}
                              className="w-full h-full object-cover"
                            />
                          </Link>
                          <div className="p-2.5 space-y-1.5">
                            <Link href={`/restaurants/${r.id}`} className="font-bold text-xs block truncate hover:text-[var(--brand)]">
                              {r.name}
                            </Link>
                            <div className="text-[11px] text-[var(--text-muted)]">
                              {r.cuisine} • ⭐ {r.rating} {r.deliveryEtaMin ? `• ${r.deliveryEtaMin}m` : ''}
                            </div>
                            {r.matchingDishes[0] && (
                              <div className="flex items-center gap-2 pt-1 border-t border-[var(--border)]">
                                <img
                                  src={getDishPhoto(r.matchingDishes[0].name, r.cuisine)}
                                  alt={r.matchingDishes[0].name}
                                  className="w-8 h-8 rounded-md object-cover shrink-0"
                                />
                                <div className="min-w-0 flex-1 text-[11px] truncate">
                                  {r.matchingDishes[0].name} • <strong>₹{r.matchingDishes[0].priceInr}</strong>
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {preview?.items && preview.items.length > 0 && (
                    <div className="mt-2 max-w-[85%] rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-3 space-y-2">
                      <div className="text-xs font-bold flex justify-between">
                        <span>Order Preview • {preview.restaurant?.name}</span>
                        <span className="text-[var(--brand)]">Total ₹{preview.total_inr}</span>
                      </div>
                      {preview.items.map((it) => (
                        <div key={it.dishId} className="flex items-center gap-2.5 text-xs">
                          <img
                            src={getDishPhoto(it.dishName)}
                            alt={it.dishName}
                            className="w-10 h-10 rounded-lg object-cover shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="font-medium truncate">{it.dishName}</div>
                            <div className="text-[var(--text-muted)]">
                              Qty {it.quantity} • ₹{it.priceInr}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {!restaurants && !preview && learnedDish && (
                    <div className="mt-2 flex items-center gap-3 max-w-[82%] p-2.5 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
                      <img
                        src={getDishPhoto(learnedDish)}
                        alt={learnedDish}
                        className="w-12 h-12 rounded-xl object-cover shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold truncate">{learnedDish}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">Your past favourite</div>
                      </div>
                      <button
                        onClick={() => void sendMessage(`Order ${learnedDish}`)}
                        className="px-2.5 py-1.5 rounded-xl bg-[var(--brand)] text-white text-xs font-semibold shrink-0 cursor-pointer"
                      >
                        Order Usual
                      </button>
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      {/* Suggested Prompts */}
      <div className="px-4 py-2 flex gap-2 overflow-x-auto border-t border-[var(--border)] bg-[var(--surface)]/50">
        {SUGGESTED_PROMPTS.map((p) => (
          <button
            key={p}
            onClick={() => sendMessage(p)}
            className="shrink-0 text-xs px-3 py-1.5 rounded-full bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--brand)] transition cursor-pointer"
          >
            {p}
          </button>
        ))}
      </div>

      {/* Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(input);
        }}
        className="p-3 bg-[var(--surface)] border-t border-[var(--border)] flex items-center gap-2"
      >
        <button
          type="button"
          onClick={toggleVoice}
          className={`p-2.5 rounded-xl border transition cursor-pointer ${
            listening
              ? 'border-red-500 bg-red-500/10 text-red-500'
              : 'border-[var(--border)] hover:bg-[var(--surface-muted)]'
          }`}
          title="Voice input"
        >
          {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask Genie: 'Order spicy veg under ₹300' or 'Haan kar do'..."
          className="flex-1 px-3.5 py-2.5 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm focus:outline-none focus:border-[var(--brand)]"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="px-4 py-2.5 rounded-xl bg-[var(--brand)] hover:bg-[var(--brand-hover)] disabled:opacity-50 text-white text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <Send className="w-4 h-4" />
          <span className="hidden sm:inline">Send</span>
        </button>
      </form>
    </AppShell>
  );
}
