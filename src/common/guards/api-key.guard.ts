import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    private readonly configService: ConfigService,
    private readonly reflector: Reflector,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const expectedKey = this.configService.get<string>('API_KEY');
    if (!expectedKey) {
      return true;
    }

    const req = context.switchToHttp().getRequest<Request>();
    const providedKey = req.header('x-api-key');

    if (!providedKey || providedKey !== expectedKey) {
      throw new UnauthorizedException('Invalid or missing x-api-key');
    }

    return true;
  }
}
