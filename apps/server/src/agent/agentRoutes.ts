import type { Express } from 'express';
import { getPrisma } from '@twiggy/database';
import { extractBearerToken, requireAuth } from '../auth/authMiddleware.js';
import { runGenieConversationTurn } from './genieAgent.js';

export function mountAgentRoutes(app: Express, getMcpUrl: (req: import('express').Request) => string) {
  app.post('/api/chat', requireAuth, async (req, res) => {
    const message = String(req.body?.message || '').trim();
    const conversationId = req.body?.conversationId ? String(req.body.conversationId) : undefined;
    if (!message) {
      res.status(400).json({ error: 'EMPTY_MESSAGE', message: 'message is required.' });
      return;
    }

    const token = extractBearerToken(req)!;
    const mcpUrl = getMcpUrl(req);
    const wantsStream =
      req.body?.stream === true || req.headers.accept?.includes('text/event-stream');

    if (!wantsStream) {
      const result = await runGenieConversationTurn({
        user: req.user!,
        bearerToken: token,
        mcpUrl,
        conversationId,
        message,
      });
      res.json(result);
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const result = await runGenieConversationTurn({
        user: req.user!,
        bearerToken: token,
        mcpUrl,
        conversationId,
        message,
        onEvent: sendEvent,
      });

      const chunks = result.reply.split(/(\s+)/);
      for (let i = 0; i < chunks.length; i += 4) {
        sendEvent('token', { text: chunks.slice(i, i + 4).join('') });
      }
      sendEvent('done', result);
      res.end();
    } catch (err) {
      sendEvent('error', { message: err instanceof Error ? err.message : String(err) });
      res.end();
    }
  });

  app.get('/api/conversations', requireAuth, async (req, res) => {
    const prisma = await getPrisma();
    const list = await prisma.conversation.findMany({
      where: { userId: req.user!.id },
      orderBy: { updatedAt: 'desc' },
      take: 25,
    });
    res.json({ conversations: list });
  });

  app.get('/api/conversations/:id', requireAuth, async (req, res) => {
    const prisma = await getPrisma();
    const conv = await prisma.conversation.findFirst({
      where: { id: String(req.params.id), userId: req.user!.id },
      include: {
        messages: {
          orderBy: { createdAt: 'asc' },
          include: { toolExecutions: true },
        },
      },
    });
    if (!conv) {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }
    res.json({ conversation: conv });
  });
}
