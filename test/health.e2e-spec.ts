import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { PG_POOL } from '../src/database/database.module.js';

describe('Health API (e2e)', () => {
  let app: INestApplication;

  const mockPool = {
    query: vi.fn().mockResolvedValue({ rows: [{ '?column?': 1 }] }),
    connect: vi.fn(),
    end: vi.fn(),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PG_POOL)
      .useValue(mockPool)
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /health công khai và trả về trạng thái ok cùng database up', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);

    expect(res.body.status).toBe('ok');
    expect(res.body.database).toBe('up');
    expect(typeof res.body.dbLatencyMs).toBe('number');
  });
});
