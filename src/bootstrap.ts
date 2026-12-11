import { ClassSerializerInterceptor, ValidationPipe, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory, Reflector } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import compression from 'compression';
import { rateLimit } from 'express-rate-limit';
import { JwtService } from '@nestjs/jwt';
import { userBudgetKey } from '@/common/rate-limit/user-rate-limit.util';
import helmet from 'helmet';
import { AppModule } from '@/app.module';
import { Configuration } from '@/config/configuration';
import { HttpExceptionFilter } from '@/common/filters/http-exception.filter';
import { LoggingInterceptor } from '@/common/interceptors/logging.interceptor';
import { TransformResponseInterceptor } from '@/common/interceptors/transform-response.interceptor';

/**
 * Builds and configures the Nest application without binding a port, so it
 * can be reused both by main.ts (app.listen for local/VM dev) and the
 * Vercel serverless handler (api/index.js, which never calls listen).
 */
export async function createApp(): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const configService = app.get(ConfigService<Configuration, true>);
  const { env, apiPrefix, corsOrigins, trustProxy, sensitiveRateLimit } = configService.get('app', {
    infer: true,
  });

  // Must be set before rate limiting, or every request on a proxy shares one client address.
  if (trustProxy) {
    app.set('trust proxy', 1);
  }

  // CORS must run before the rate limiters: a 429 sent before CORS has no Access-Control-Allow-Origin
  // header, so the browser reports a misleading CORS error instead of "too many requests".
  app.enableCors({ origin: corsOrigins, credentials: true });

  app.use(helmet());
  app.use(compression());

  // Signed-in callers on the catalog, vendor and admin routes get a per-user budget (D5) instead
  // of the shared per-IP budget. The token must verify first; anything else stays on the IP budget.
  const jwt = app.get(JwtService, { strict: false });
  const verify = (token: string): { sub?: string } | null => {
    try {
      return jwt.verify<{ sub?: string }>(token);
    } catch {
      return null;
    }
  };
  const userKey = (req: { path: string; headers: { authorization?: string } }) =>
    userBudgetKey(req.path, req.headers.authorization, apiPrefix, verify);

  app.use(
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 300,
      standardHeaders: true,
      legacyHeaders: false,
      // Card status events all come from the card system's single server address, and each
      // is signed and checked, so they are not limited here.
      skip: (req) => req.path.includes('/integrations/card-events') || userKey(req) !== null,
    }),
  );
  app.use(
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 3000,
      standardHeaders: true,
      legacyHeaders: false,
      keyGenerator: (req) => userKey(req) ?? '',
      skip: (req) => userKey(req) === null,
      message: { success: false, message: 'Too many requests. Please wait a few minutes.' },
    }),
  );

  // Tighter per-IP limits on routes that check credentials or send codes.
  const sensitiveRoutes = [
    'auth/login',
    'auth/register',
    'auth/verify-email',
    'auth/forgot-password',
    'auth/reset-password',
    'otp',
    'card-activation',
    'students/me/card',
    // Public, and each accepted application sends an OTP email to the address it names.
    'vendors/apply',
    // Public, and each accepted application sends an OTP email to the address it names.
    'partners/apply',
    // Lets a partner check whether a card number exists, so it is rate-limited like the other card lookups.
    'partner/cards/lookup',
    // Public lookup keyed by order number plus a contact detail: rate-limited against guessing.
    'orders/track',
    // Public contact form: rate-limited against spam.
    'contact',
  ].map((route) => `/${apiPrefix}/v1/${route}`);
  app.use(
    sensitiveRoutes,
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: sensitiveRateLimit,
      standardHeaders: true,
      legacyHeaders: false,
      message: { success: false, message: 'Too many attempts. Please wait before trying again.' },
    }),
  );

  app.setGlobalPrefix(apiPrefix);
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalInterceptors(
    new LoggingInterceptor(),
    new TransformResponseInterceptor(app.get(Reflector)),
    new ClassSerializerInterceptor(app.get(Reflector)),
  );

  // The full API map is for developers; production does not publish it.
  if (env !== 'production') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Student Smart Card PAK API')
      .setDescription('API documentation for the Student Smart Card PAK platform')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    const swaggerDocument = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, swaggerDocument);
  }

  return app;
}
