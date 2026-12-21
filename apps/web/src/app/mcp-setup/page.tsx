'use client';

import { useQuery } from '@tanstack/react-query';
import { Plug } from 'lucide-react';
import { useEffect, useState } from 'react';
import { AppShell, type CartSummary } from '@/components/AppShell';
import { apiFetch, getStoredToken } from '@/lib/api';

export default function McpSetupPage() {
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

  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        'twiggy-genie': {
          url: 'http://localhost:4000/mcp',
          headers: {
            Authorization: `Bearer ${token || '<YOUR_BEARER_TOKEN>'}`,
          },
        },
      },
    },
    null,
    2
  );

  return (
    <AppShell user={meData?.user ?? null} cart={cartData ?? null}>
      <div className="p-4 border-b border-[var(--border)] bg-[var(--surface)]">
        <h1 className="text-lg font-bold flex items-center gap-2">
          <Plug className="w-5 h-5 text-[var(--brand)]" /> Connect External AI Assistants via MCP
        </h1>
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-4 max-w-2xl text-sm">
        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-2">
          <h2 className="font-bold">Remote Streamable HTTP Endpoint</h2>
          <code className="block p-2.5 rounded-xl bg-[var(--surface-muted)] text-xs">
            POST http://localhost:4000/mcp (Authorization: Bearer &lt;token&gt;)
          </code>
          <p className="text-xs text-[var(--text-muted)]">
            Or generate a fresh isolated evaluation token anytime via{' '}
            <code>POST /api/eval/token</code>.
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-2">
          <h2 className="font-bold">Claude Desktop / Cursor / MCP Inspector Config</h2>
          <pre className="p-3 rounded-xl bg-[var(--surface-muted)] text-xs overflow-x-auto">
            {mcpSnippet}
          </pre>
        </div>
      </div>
    </AppShell>
  );
}
