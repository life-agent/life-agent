/**
 * HTTP Server - Fastify + SSE
 */

import Fastify from 'fastify';
import cors from '@fastify/cors';
import type { FastifyInstance } from 'fastify';
import type { Agent } from './agent.js';
import type { Logger, SSEEvent } from './types.js';
import { existsSync, readFileSync, statSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { serializeError } from './utils/logger.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface ServerOptions {
  agent: Agent;
  port: number;
  host: string;
  enableWebUI: boolean;
  basePath?: string;
  logger?: Logger;
}

export interface AgentServer {
  stop(): void;
}

export interface RegisterAgentOptions {
  agent: Agent;
  basePath?: string;
  enableWebUI?: boolean;
  logger?: Logger;
}

/**
 * Register an agent's routes to an existing Fastify instance
 * This allows multiple agents to be mounted on the same server with different base paths
 */
export function registerAgentRoutes(
  app: FastifyInstance,
  options: RegisterAgentOptions
): void {
  const { agent, basePath, enableWebUI = true, logger } = options;

  // Normalize basePath: remove leading/trailing slashes
  const normalizedBasePath = basePath?.replace(/^\/+|\/+$/g, '') || '';
  const apiPrefix = normalizedBasePath ? `/${normalizedBasePath}/api` : '/api';
  const staticPrefix = normalizedBasePath ? `/${normalizedBasePath}` : '/';

  // API Routes with basePath prefix

  // List sessions
  app.get(`${apiPrefix}/sessions`, async () => {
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
  app.post(`${apiPrefix}/sessions/:sessionId/messages`, async (request) => {
    const { sessionId } = request.params as { sessionId: string };
    const body = request.body as { content?: string };
    const content = body.content || '';

    logger?.info(`Message received: session=${sessionId}, content=${content.slice(0, 50)}...`);

    // Get or create session
    agent.getSession(sessionId);

    return { message_id: `msg_${sessionId}_${Date.now()}` };
  });

  // SSE Stream endpoint
  app.get(`${apiPrefix}/sessions/:sessionId/stream`, async (request, reply) => {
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
      const serializedError = serializeError(error);
      logger?.error('Stream error:', serializedError);
      const errorEvent: SSEEvent = {
        type: 'error',
        error: error instanceof Error ? error.message : String(error),
      };
      reply.raw.write(`data: ${JSON.stringify(errorEvent)}\n\n`);
    }

    reply.raw.end();
  });

  // Get session messages
  app.get(`${apiPrefix}/sessions/:sessionId/messages`, async (request) => {
    const { sessionId } = request.params as { sessionId: string };
    const session = agent.getSession(sessionId);

    return {
      session_id: sessionId,
      messages: session.messages,
      metadata: session.metadata,
    };
  });

  // Get file
  app.get(`${apiPrefix}/files/:fileId`, async (request, reply) => {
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

    const fileContent = readFileSync(filePath);
    return reply.type('application/octet-stream').send(fileContent);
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
      logger?.info(`Serving static files from: ${staticDir} at prefix: ${staticPrefix}`);

      // Serve index.html for base path (without trailing slash)
      app.get(staticPrefix, async (_request, reply) => {
        const indexPath = join(staticDir!, 'index.html');
        if (existsSync(indexPath)) {
          let content = readFileSync(indexPath, 'utf-8');
          // Inject base path into HTML for frontend to use
          content = content.replace(
            '<head>',
            `<head><script>window.__BASE_PATH__ = '${normalizedBasePath ? '/' + normalizedBasePath : ''}';</script>`
          );
          // Rewrite asset paths to include basePath
          if (normalizedBasePath) {
            content = content.replace(/(src|href)="\//g, `$1="/${normalizedBasePath}/`);
          }
          reply.type('text/html').send(content);
        } else {
          reply.code(404).send({ error: 'index.html not found' });
        }
      });

      // Serve index.html for base path (with trailing slash)
      app.get(`${staticPrefix}/`, async (_request, reply) => {
        const indexPath = join(staticDir!, 'index.html');
        if (existsSync(indexPath)) {
          let content = readFileSync(indexPath, 'utf-8');
          // Inject base path into HTML for frontend to use
          content = content.replace(
            '<head>',
            `<head><script>window.__BASE_PATH__ = '${normalizedBasePath ? '/' + normalizedBasePath : ''}';</script>`
          );
          // Rewrite asset paths to include basePath
          if (normalizedBasePath) {
            content = content.replace(/(src|href)="\//g, `$1="/${normalizedBasePath}/`);
          }
          reply.type('text/html').send(content);
        } else {
          reply.code(404).send({ error: 'index.html not found' });
        }
      });

      // Serve static assets
      app.get(`${staticPrefix}/*`, async (request, reply) => {
        const params = request.params as { '*': string };
        const filePath = params['*'];
        const fullPath = join(staticDir!, filePath);

        // Security check: ensure file is within static directory
        if (!fullPath.startsWith(staticDir!)) {
          reply.code(403).send({ error: 'Forbidden' });
          return;
        }

        if (existsSync(fullPath) && statSync(fullPath).isFile()) {
          const fileContent = readFileSync(fullPath);
          // Determine content type based on extension
          const ext = fullPath.split('.').pop()?.toLowerCase();
          let contentType = 'application/octet-stream';
          if (ext === 'js') contentType = 'application/javascript';
          else if (ext === 'css') contentType = 'text/css';
          else if (ext === 'html') contentType = 'text/html';
          else if (ext === 'json') contentType = 'application/json';
          else if (ext === 'png') contentType = 'image/png';
          else if (ext === 'jpg' || ext === 'jpeg') contentType = 'image/jpeg';
          else if (ext === 'svg') contentType = 'image/svg+xml';
          return reply.type(contentType).send(fileContent);
        } else {
          // For SPA routes, return index.html
          const indexPath = join(staticDir!, 'index.html');
          if (existsSync(indexPath)) {
            let content = readFileSync(indexPath, 'utf-8');
            // Inject base path into HTML for frontend to use
            content = content.replace(
              '<head>',
              `<head><script>window.__BASE_PATH__ = '${normalizedBasePath ? '/' + normalizedBasePath : ''}';</script>`
            );
            // Rewrite asset paths to include basePath
            if (normalizedBasePath) {
              content = content.replace(/(src|href)="\//g, `$1="/${normalizedBasePath}/`);
            }
            reply.type('text/html').send(content);
          } else {
            reply.code(404).send({ error: 'Not found' });
          }
        }
      });
    } else {
      logger?.warn('Static directory not found, WebUI will not be available');

      if (!normalizedBasePath) {
        app.get('/', async () => {
          return { message: 'Agent API is running. WebUI not available.' };
        });
      }
    }
  }
}

export function createServer(options: ServerOptions): AgentServer {
  const { agent, port, host, enableWebUI, basePath, logger } = options;

  const app = Fastify({
    logger: false,
  });

  // Setup CORS
  app.register(cors, {
    origin: true,
    credentials: true,
  });

  // Register agent routes
  registerAgentRoutes(app, {
    agent,
    basePath,
    enableWebUI,
    logger,
  });

  // Redirect root to basePath if basePath is set (single-agent mode)
  const normalizedBasePath = basePath?.replace(/^\/+|\/+$/g, '') || '';
  if (normalizedBasePath) {
    app.get('/', async (_request, reply) => {
      reply.redirect(`/${normalizedBasePath}`);
    });
  }

  // Start server
  app.listen({ port, host }, (err) => {
    if (err) {
      const serializedError = serializeError(err);
      logger?.error('Server error:', serializedError);
      return;
    }
    logger?.info(`Server listening on http://${host}:${port}`);
    if (normalizedBasePath) {
      logger?.info(`  - WebUI: http://${host}:${port}/${normalizedBasePath}/`);
      logger?.info(`  - API: http://${host}:${port}/${normalizedBasePath}/api`);
    } else {
      logger?.info(`  - WebUI: http://${host}:${port}/`);
      logger?.info(`  - API: http://${host}:${port}/api`);
    }
  });

  return {
    stop() {
      app.close();
    },
  };
}
