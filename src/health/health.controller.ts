import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { Pool } from 'pg';
import { Public } from '../common/decorators/public.decorator.js';
import { PG_POOL } from '../database/database.module.js';

@Controller('health')
@Public()
export class HealthController {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  @Get()
  async check() {
    const start = performance.now();
    try {
      await this.pool.query('SELECT 1');
      const dbLatencyMs = Number((performance.now() - start).toFixed(1));

      return {
        status: 'ok',
        service: 'nest-lab',
        database: 'up',
        dbLatencyMs,
        uptimeSec: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
      };
    } catch {
      throw new ServiceUnavailableException({
        status: 'error',
        service: 'nest-lab',
        database: 'down',
        timestamp: new Date().toISOString(),
      });
    }
  }
}
