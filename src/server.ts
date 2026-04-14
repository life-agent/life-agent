/**
 * HTTP Server - Fastify + SSE
 * Reference: shenbi-agent-sdk server.py
 */

import Fastify from 'fastify';
import cors from '@fastify/cors';
import type { Agent } from './agent.js';
import type { Logger, SSEEvent } from './types.js';
import { existsSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface ServerOptions {
  agent: Agent;
  port: number;
  host: string;
  enableWebUI: boolean;
  logger?: Logger;
}

export interface AgentServer {
  stop(): void;
}

export function createServer(options: ServerOptions): AgentServer {
  const { agent, port, host, enableWebUI, logger } = options;

  const app = Fastify({
    logger: false,
  });

  // Setup CORS
  app.register(cors, {
    origin: true,
    credentials: true,
  });

  // API Routes

  // List sessions
  app.get('/api/sessions', async () => {
    const sessions = agent.listSessions();
    return {
      sessions: sessions.map((s) => ({
        session_id: s.id,
        message_count: s.messageCount,
        updated_at: s.updatedAt,
      })),
    };
  });

  // Send message (non-streaming)
  app.post('/api/sessions/:sessionId/messages', async (request) => {
    const { sessionId } = request.params as { sessionId: string };
    const body = request.body as { content?: string };
    const content = body.content || '';

    logger?.info(`Message received: session=${sessionId}, content=${content.slice(0, 50)}...`);

    // Get or create session
    agent.getSession(sessionId);

    return { message_id: `msg_${sessionId}_${Date.now()}` };
  });

  // SSE Stream endpoint
  app.get('/api/sessions/:sessionId/stream', async (request, reply) => {
    const { sessionId } = request.params as { sessionId: string };
    const query = request.query as { content?: string };
    const content = query.content || '';

    logger?.info(`Stream requested: session=${sessionId}`);

    // Get or create session
    const session = agent.getSession(sessionId);

    // Setup SSE headers
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });

    // Stream events
    try {
      for await (const event of session.stream(content, agent.dataDir)) {
        const data = JSON.stringify(event);
        reply.raw.write(`data: ${data}\n\n`);
      }
    } catch (error) {
      logger?.error('Stream error:', error);
      const errorEvent: SSEEvent = {
        type: 'error',
        error: error instanceof Error ? error.message : String(error),
      };
      reply.raw.write(`data: ${JSON.stringify(errorEvent)}\n\n`);
    }

    reply.raw.end();
  });

  // Get session messages
  app.get('/api/sessions/:sessionId/messages', async (request) => {
    const { sessionId } = request.params as { sessionId: string };
    const session = agent.getSession(sessionId);

    return {
      session_id: sessionId,
      messages: session.messages,
      metadata: session.metadata,
    };
  });

  // Get file
  app.get('/api/files/:fileId', async (request, reply) => {
    const { fileId } = request.params as { fileId: string };
    const sessionId = (request.query as { session?: string }).session;

    if (!sessionId) {
      reply.code(400);
      return { error: 'Session ID required' };
    }

    const session = agent.getSession(sessionId);
    const filePath = session.getFilePath(fileId);

    if (!filePath || !existsSync(filePath)) {
      reply.code(404);
      return { error: 'File not found' };
    }

    return reply.sendFile(filePath);
  });

  // Static files (WebUI)
  if (enableWebUI) {
    // Try to find static directory
    const staticDirs = [
      join(__dirname, 'static'),
      join(process.cwd(), 'webui', 'dist'),
      join(__dirname, '..', 'webui', 'dist'),
    ];

    let staticDir: string | null = null;
    for (const dir of staticDirs) {
      if (existsSync(dir)) {
        staticDir = dir;
        break;
      }
    }

    if (staticDir) {
      logger?.info(`Serving static files from: ${staticDir}`);

      // Serve index.html for root path
      app.get('/', async (_request, reply) => {
        const indexPath = join(staticDir!, 'index.html');
        if (existsSync(indexPath)) {
          const content = readFileSync(indexPath, 'utf-8');
          reply.type('text/html').send(content);
        } else {
          reply.code(404).send('Not found');
        }
      });

      // Static files
      app.register(import('@fastify/static'), {
        root: staticDir,
        prefix: '/',
      });
    } else {
      logger?.warn('No static directory found, WebUI disabled');

      // Fallback route
      app.get('/', async () => {
        return {
          name: agent.name,
          agent_id: agent.agentId,
          message: 'WebUI not built. Please run `cd webui && pnpm build`',
        };
      });
    }
  }

  // Start server
  app.listen({ port, host }, (err) => {
    if (err) {
      logger?.error('Server error:', err);
      throw err;
    }
    logger?.info(`Server listening on http://${host}:${port}`);
  });

  return {
    stop() {
      app.close();
    },
  };
}
