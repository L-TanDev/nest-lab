import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request, { type Test as SupertestRequest } from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter.js';
import { PG_POOL } from '../src/database/database.module.js';

function withAuth(req: SupertestRequest): SupertestRequest {
  const apiKey = process.env.API_KEY;
  return apiKey ? req.set('x-api-key', apiKey) : req;
}

describe('Tasks API (e2e)', () => {
  let app: INestApplication;

  const mockClient = {
    query: vi.fn(),
    release: vi.fn(),
  };

  const mockPool = {
    query: vi.fn(),
    connect: vi.fn().mockResolvedValue(mockClient),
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
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /tasks trả về 200 và cấu trúc phân trang', async () => {
    mockPool.query
      .mockResolvedValueOnce({ rows: [{ total: 1 }] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 1,
            title: 'Task mẫu',
            completed: false,
            created_at: '2026-12-07T01:12:39.381Z',
          },
        ],
      });

    const res = await withAuth(request(app.getHttpServer()).get('/tasks')).expect(200);

    expect(res.body.tasks).toHaveLength(1);
    expect(res.body.pagination).toEqual({
      page: 1,
      limit: 10,
      total: 1,
      totalPages: 1,
    });
  });

  it('POST /tasks với title rỗng trả về 400 qua ValidationPipe & AllExceptionsFilter', async () => {
    const res = await withAuth(request(app.getHttpServer()).post('/tasks'))
      .send({ title: '   ' })
      .expect(400);

    expect(res.body.success).toBe(false);
    expect(res.body.statusCode).toBe(400);
    expect(res.body.message).toContain('title should not be empty');
  });

  it('PATCH /tasks/:id với id không phải số trả về 400', async () => {
    const res = await withAuth(
      request(app.getHttpServer()).patch('/tasks/abc'),
    ).expect(400);

    expect(res.body.success).toBe(false);
    expect(res.body.statusCode).toBe(400);
  });
});
