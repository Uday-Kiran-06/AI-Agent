'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import './globals.css';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <title>Twiggy Genie — Your cravings. One conversation.</title>
        <meta
          name="description"
          content="AI-native food delivery over MCP. Discover restaurants, enforce dietary & allergen guardrails, and order safely."
        />
      </head>
      <body className="antialiased min-h-screen">
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      </body>
    </html>
  );
}
