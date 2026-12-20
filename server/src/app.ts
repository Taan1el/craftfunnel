import express, { Express, NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import type { Logger } from 'pino';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createDatabase } from './db/database.js';
import { initializeSchema } from './db/schema.js';
import { seedDatabase } from './db/seed.js';
import { findPackageDir } from './lib/repoPaths.js';

import { ExperimentRepository } from './repositories/experiment.repository.js';
import { FunnelRepository } from './repositories/funnel.repository.js';
import { CustomerRepository } from './repositories/customer.repository.js';
import { PaymentRepository } from './repositories/payment.repository.js';

import { ExperimentService } from './services/experiment.service.js';
import { FunnelService } from './services/funnel.service.js';
import { CustomerService } from './services/customer.service.js';
import { PaymentService } from './services/payment.service.js';

import { ExperimentController } from './controllers/experiment.controller.js';
import { FunnelController } from './controllers/funnel.controller.js';
import { CustomerController } from './controllers/customer.controller.js';
import { PaymentController } from './controllers/payment.controller.js';

import { createHealthRoutes } from './routes/health.routes.js';
import { createExperimentRoutes } from './routes/experiment.routes.js';
import { createFunnelRoutes } from './routes/funnel.routes.js';
import { createPaymentRoutes } from './routes/payment.routes.js';
import { createCustomerRoutes } from './routes/customer.routes.js';
import { createErrorHandler } from './middleware/error.middleware.js';
import { createProbeRoutes, Lifecycle } from './routes/health.routes.js';
import { loadConfig, ServerConfig } from './lib/config.js';
import { createLogger, requestIdFrom, serializeRequest } from './lib/logger.js';
import { createLimiter } from './lib/rateLimit.js';
import { sendProblem } from './lib/problem.js';
import { rejectQuery } from './lib/validate.js';

export interface AppContext {
  app: Express;
  db: DatabaseSync;
  config: ServerConfig;
  logger: Logger;
  lifecycle: Lifecycle;
  expService: ExperimentService;
  funnelService: FunnelService;
  customerService: CustomerService;
  paymentService: PaymentService;
}

export interface AppOptions {
  config?: ServerConfig;
  logger?: Logger;
  /** Folder holding the built client. Defaults to client/dist next to the server package. */
  clientDist?: string;
}

// The largest legitimate JSON request is a funnel event with metadata, well under this.
export const JSON_BODY_LIMIT = '16kb';
// Stripe events carry whole objects, so the webhook route gets its own, larger limit.
export const WEBHOOK_BODY_LIMIT = '256kb';

// Same policy the static Pages build ships in its meta tag, plus the directives only a header can carry.
const CONTENT_SECURITY_POLICY = {
  useDefaults: false,
  directives: {
    defaultSrc: ["'self'"],
    connectSrc: ["'self'"],
    imgSrc: ["'self'", 'data:', 'blob:'],
    styleSrc: ["'self'", "'unsafe-inline'"],
    fontSrc: ["'self'"],
    scriptSrc: ["'self'"],
    baseUri: ["'self'"],
    formAction: ["'none'"],
    objectSrc: ["'none'"],
    frameAncestors: ["'none'"],
  },
};

function requireJsonBody(req: Request, res: Response, next: NextFunction) {
  // req.is returns null when there is no body, so only a body of another type is refused.
  if (req.is('application/json') === false) {
    sendProblem(req, res, 415, 'Content-Type must be application/json.');
    return;
  }
  next();
}

function noQuery(req: Request, _res: Response, next: NextFunction) {
  try {
    rejectQuery(req);
    next();
  } catch (error) {
    next(error);
  }
}

export function createApp(dbPath?: string, shouldSeed = true, options: AppOptions = {}): AppContext {
  const config = options.config ?? loadConfig();
  const logger = options.logger ?? createLogger(config.logLevel);
  const app = express();

  app.disable('x-powered-by');
  // A hop count, never "true": trusting every X-Forwarded-For entry lets a client pick its own address.
  app.set('trust proxy', config.trustProxyHops > 0 ? config.trustProxyHops : false);

  let shuttingDown = false;
  const lifecycle: Lifecycle = {
    isShuttingDown: () => shuttingDown,
    beginShutdown: () => { shuttingDown = true; },
  };

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const id = requestIdFrom(req.headers['x-request-id']);
        res.setHeader('X-Request-Id', id);
        return id;
      },
      serializers: {
        req: serializeRequest,
        res: (res) => ({ statusCode: res.statusCode }),
      },
      customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
      autoLogging: { ignore: (req) => req.url === '/livez' || req.url === '/readyz' },
    })
  );
  app.use((_req, res, next) => {
    // Once shutdown starts, tell keep-alive clients to open a fresh connection elsewhere.
    if (shuttingDown) res.setHeader('Connection', 'close');
    next();
  });
  app.use(
    helmet({
      contentSecurityPolicy: CONTENT_SECURITY_POLICY,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      strictTransportSecurity: { maxAge: 31536000, includeSubDomains: true },
      crossOriginOpenerPolicy: { policy: 'same-origin' },
      frameguard: { action: 'deny' },
    })
  );
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  const db = createDatabase(dbPath);
  initializeSchema(db);
  if (shouldSeed) {
    seedDatabase(db);
  }

  app.use(createProbeRoutes(db, lifecycle));

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Browsers on other origins are refused unless CORS_ORIGINS names them. The list is matched exactly.
  if (config.corsOrigins.length > 0) {
    app.use('/api', cors({ origin: config.corsOrigins, methods: ['GET', 'POST'], maxAge: 600 }));
  }

  // Repositories
  const expRepo = new ExperimentRepository(db);
  const funnelRepo = new FunnelRepository(db);
  const customerRepo = new CustomerRepository(db);
  const paymentRepo = new PaymentRepository(db);

  // Services
  const expService = new ExperimentService(expRepo);
  const funnelService = new FunnelService(funnelRepo);
  const customerService = new CustomerService(customerRepo);
  const paymentService = new PaymentService(paymentRepo, customerRepo, funnelRepo);

  // Controllers
  const expController = new ExperimentController(expService);
  const funnelController = new FunnelController(funnelService);
  const customerController = new CustomerController(customerService);
  const paymentController = new PaymentController(paymentService, {
    secret: config.webhookSecret,
    toleranceSeconds: config.webhookToleranceSeconds,
  });
  if (!config.webhookSecret) {
    logger.warn('STRIPE_WEBHOOK_SECRET is not set, so POST /api/payments/webhook refuses every request');
  }

  // The webhook needs the exact bytes Stripe signed, so this one route reads a raw body, with its own size
  // limit, before the JSON parser below is installed. No other route sees a raw body.
  app.post(
    '/api/payments/webhook',
    createLimiter({ limit: config.rateLimits.webhookPerMinute }),
    express.raw({ type: 'application/json', limit: WEBHOOK_BODY_LIMIT }),
    paymentController.handleWebhook
  );

  // Routes that write events or run reconciliation cost the most, so they get a per-client limit.
  app.post(
    ['/api/funnel/track', '/api/experiments/evaluate', '/api/experiments/convert', '/api/payments/simulate'],
    createLimiter({ limit: config.rateLimits.ingestPerMinute })
  );

  app.use('/api', noQuery, requireJsonBody, express.json({ limit: JSON_BODY_LIMIT }));

  // Mount routes
  app.use('/api', createHealthRoutes());
  app.use('/api', createExperimentRoutes(expController));
  app.use('/api', createFunnelRoutes(funnelController));
  app.use('/api', createPaymentRoutes(paymentController));
  app.use('/api', createCustomerRoutes(customerController));

  // No route above matched: reply with a plain 404 instead of falling
  // through to the SPA fallback below and returning index.html for a bad
  // API path.
  app.use('/api', (req, res) => {
    sendProblem(req, res, 404, 'Not found');
  });

  // Serve the built client (client/dist) if present, so the same container
  // that runs the API also serves the dashboard. Resolved by package
  // identity rather than a fixed relative depth, since this file's own
  // directory depth differs between `tsx` (dev, server/src/) and the
  // compiled build (server/dist/server/src/, see server/tsconfig.json).
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const clientDistPath = options.clientDist ?? path.resolve(findPackageDir(__dirname, 'craftfunnel'), 'client', 'dist');
  if (fs.existsSync(clientDistPath)) {
    app.use(express.static(clientDistPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(clientDistPath, 'index.html'));
    });
  }

  app.use((req, res) => {
    sendProblem(req, res, 404, 'Not found');
  });

  app.use(createErrorHandler(logger));

  return {
    app,
    db,
    config,
    logger,
    lifecycle,
    expService,
    funnelService,
    customerService,
    paymentService,
  };
}
