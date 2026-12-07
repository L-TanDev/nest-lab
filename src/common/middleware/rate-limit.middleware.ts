import {
  HttpException,
  HttpStatus,
  Injectable,
  NestMiddleware,
} from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

interface RateEntry {
  count: number;
  resetAt: number;
}

@Injectable()
export class RateLimitMiddleware implements NestMiddleware {
  private readonly windowMs = 60_000;
  private readonly maxRequests = 60;
  private readonly store = new Map<string, RateEntry>();

  use(req: Request, res: Response, next: NextFunction) {
    if (req.path === '/health' || req.path.startsWith('/docs')) {
      return next();
    }

    const now = Date.now();
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const current = this.store.get(key);

    if (!current || now > current.resetAt) {
      this.store.set(key, { count: 1, resetAt: now + this.windowMs });
      res.setHeader('X-RateLimit-Limit', String(this.maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(this.maxRequests - 1));
      return next();
    }

    if (current.count >= this.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          message: 'Too many requests',
          retryAfterSec,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    current.count += 1;
    res.setHeader('X-RateLimit-Limit', String(this.maxRequests));
    res.setHeader(
      'X-RateLimit-Remaining',
      String(Math.max(0, this.maxRequests - current.count)),
    );
    return next();
  }
}
