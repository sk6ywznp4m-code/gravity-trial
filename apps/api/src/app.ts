import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import jwt from "@fastify/jwt";
import rateLimit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import fastifyStatic from "@fastify/static";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import type { Redis } from "ioredis";
import type { AppConfig } from "./config.js";
import type { Db } from "./db.js";
import { Prisma } from "./db.js";
import { createAiService, type AiService } from "./lib/ai/index.js";
import { AppError } from "./lib/errors.js";
import { registerRoutes } from "./routes/index.js";

declare module "fastify" {
  interface FastifyInstance {
    db: Db;
    config: AppConfig;
    /** Поставщик ИИ; null — ИИ не подключён (в production без ключа). */
    ai: AiService | null;
    authenticate: (req: FastifyRequest) => Promise<void>;
  }
  interface FastifyRequest {
    userId: string;
  }
}

declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: { sub: string; v: 1 };
    user: { sub: string; v: 1 };
  }
}

export interface BuildAppOptions {
  config: AppConfig;
  db: Db;
  redis?: Redis | null;
  logger?: boolean;
  /** Подмена поставщика ИИ (тесты). По умолчанию — по конфигурации. */
  ai?: AiService | null;
}

/** Поля, которые никогда не попадают в логи. */
const REDACT = [
  "req.headers.authorization",
  "req.headers.cookie",
  "req.headers[\"x-internal-token\"]",
  "body.initData",
];

export async function buildApp(opts: BuildAppOptions): Promise<FastifyInstance> {
  const { config, db } = opts;
  const app = Fastify({
    logger: opts.logger === false ? false : { level: config.LOG_LEVEL, redact: REDACT },
    trustProxy: true, // Railway / обратный прокси
    bodyLimit: 1_048_576,
    genReqId: () => crypto.randomUUID(),
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorate("db", db);
  app.decorate("config", config);
  app.decorate("ai", opts.ai === undefined ? createAiService(config) : opts.ai);
  app.decorateRequest("userId", "");

  // Mini App открывается во фрейме Telegram Web, поэтому X-Frame-Options отключён,
  // а разрешённые родители заданы через CSP frame-ancestors.
  await app.register(helmet, { frameguard: false, contentSecurityPolicy: false });
  app.addHook("onSend", async (_req, reply) => {
    reply.header("content-security-policy", "frame-ancestors 'self' https://web.telegram.org https://*.telegram.org");
  });
  const origins = config.CORS_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean);
  await app.register(cors, {
    origin: origins.length ? origins : config.NODE_ENV !== "production",
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    allowedHeaders: ["Authorization", "Content-Type", "Idempotency-Key", "X-Client"],
  });
  await app.register(rateLimit, {
    max: config.RATE_LIMIT_PER_MINUTE,
    timeWindow: "1 minute",
    ...(opts.redis ? { redis: opts.redis, nameSpace: "form:rl:" } : {}),
    keyGenerator: (req) => {
      // Лимит по пользователю, если есть токен, иначе по IP.
      const auth = req.headers.authorization;
      if (auth?.startsWith("Bearer ")) {
        try {
          const decoded = app.jwt.decode<{ sub?: string }>(auth.slice(7));
          if (decoded?.sub) return `u:${decoded.sub}`;
        } catch {
          /* fallthrough */
        }
      }
      return `ip:${req.ip}`;
    },
    errorResponseBuilder: (_req, ctx) => ({
      statusCode: 429,
      error: { code: "rate_limited", message: `Too many requests, retry in ${Math.ceil(ctx.ttl / 1000)}s` },
    }),
  });
  await app.register(jwt, {
    secret: config.JWT_SECRET,
    sign: { expiresIn: `${config.JWT_TTL_HOURS}h`, algorithm: "HS256" },
    verify: { algorithms: ["HS256"] },
  });

  await app.register(swagger, {
    openapi: {
      info: {
        title: "Fit AI API",
        version: "1.0.0",
        description:
          "REST API Fit AI. Один backend для Telegram Mini App, Telegram-бота и будущих iOS/Android-приложений. " +
          "Авторизация: Bearer JWT, полученный через /v1/auth/*.",
      },
      components: { securitySchemes: { bearer: { type: "http", scheme: "bearer", bearerFormat: "JWT" } } },
      security: [{ bearer: [] }],
    },
    transform: jsonSchemaTransform,
  });
  if (config.NODE_ENV !== "production") {
    await app.register(swaggerUi, { routePrefix: "/docs" });
  }

  app.decorate("authenticate", async (req) => {
    try {
      const payload = await req.jwtVerify<{ sub: string; v: 1 }>();
      req.userId = payload.sub;
    } catch {
      throw new AppError(401, "unauthorized", "Invalid or expired token");
    }
    const exists = await db.user.findUnique({ where: { id: req.userId }, select: { id: true, blockedAt: true } });
    if (!exists) throw new AppError(401, "unauthorized", "Account not found");
    if (exists.blockedAt) throw new AppError(403, "account_blocked", "Аккаунт заблокирован администратором");
  });

  app.setErrorHandler((err: FastifyError | AppError | Error, req, reply) => {
    if (err instanceof AppError) {
      if (err.internalDetail) req.log.warn({ code: err.code, detail: err.internalDetail }, "upstream service error");
      return reply.code(err.statusCode).send({ error: { code: err.code, message: err.message, details: err.details } });
    }
    if (hasZodFastifySchemaValidationErrors(err)) {
      return reply.code(400).send({
        error: {
          code: "validation_error",
          message: "Request validation failed",
          details: err.validation.map((v) => ({ path: v.instancePath, message: v.message })),
        },
      });
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (err.code === "P2025") return reply.code(404).send({ error: { code: "not_found", message: "Not found" } });
      if (err.code === "P2002") return reply.code(409).send({ error: { code: "conflict", message: "Already exists" } });
    }
    const status = (err as FastifyError).statusCode ?? 500;
    if (status >= 500) req.log.error({ err }, "unhandled error");
    return reply.code(status).send({
      error: {
        code: status === 429 ? "rate_limited" : status >= 500 ? "internal_error" : "bad_request",
        // Детали внутренних ошибок не отдаются клиенту.
        message: status >= 500 ? "Internal server error" : err.message,
      },
    });
  });

  // Раздача собранного Mini App с того же домена (одна HTTPS-ссылка для BotFather, без CORS).
  const webDir = config.WEB_DIST_DIR ? resolve(config.WEB_DIST_DIR) : "";
  const serveWeb = Boolean(webDir) && existsSync(resolve(webDir, "index.html"));
  if (serveWeb) {
    await app.register(fastifyStatic, {
      root: webDir,
      wildcard: false,
      maxAge: "1h",
      setHeaders: (reply, path) => {
        // index.html не кэшируем, чтобы обновления приложения доходили сразу.
        if (path.endsWith("index.html")) reply.header("cache-control", "no-cache");
        else if (path.includes("/assets/")) reply.header("cache-control", "public, max-age=31536000, immutable");
      },
    });
  }

  app.setNotFoundHandler((req, reply) => {
    if (serveWeb && req.method === "GET" && !req.url.startsWith("/v1/") && req.headers.accept?.includes("text/html")) {
      return reply.type("text/html").header("cache-control", "no-cache").sendFile("index.html");
    }
    return reply.code(404).send({ error: { code: "not_found", message: "Route not found" } });
  });

  await app.register(registerRoutes, { prefix: "/v1" });
  app.get("/health", { schema: { hide: true } }, async () => ({ ok: true }));

  return app;
}
