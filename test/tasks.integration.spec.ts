import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter.js';
import { PG_POOL } from '../src/database/database.module.js';

const PREFIX = '[integration-test]';

describe('Tasks API (PostgreSQL integration)', () => {
  let app: INestApplication;
  let pool: Pool;
  const createdIds: number[] = [];

  const headers: Record<string, string> = {};
  if (process.env.API_KEY) {
    headers['x-api-key'] = process.env.API_KEY;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();

    pool = moduleRef.get<Pool>(PG_POOL);
  });

  afterAll(async () => {
    if (createdIds.length > 0) {
      await pool.query('DELETE FROM task_logs WHERE task_id = ANY($1::int[])', [
        createdIds,
      ]);
      await pool.query('DELETE FROM tasks WHERE id = ANY($1::int[])', [
        createdIds,
      ]);
    }
    await app.close();
  });

  it('tạo task -> toggle trạng thái -> đọc logs -> xóa task trên PostgreSQL thật', async () => {
    const createRes = await request(app.getHttpServer())
      .post('/tasks')
      .set(headers)
      .send({ title: `  ${PREFIX} Kiểm thử DB thật  ` })
      .expect(201);

    const taskId: number = createRes.body.task.id;
    createdIds.push(taskId);

    expect(createRes.body.task.title).toBe(`${PREFIX} Kiểm thử DB thật`);
    expect(createRes.body.task.completed).toBe(false);

    const toggleRes = await request(app.getHttpServer())
      .patch(`/tasks/${taskId}`)
      .set(headers)
      .expect(200);

    expect(toggleRes.body.task.completed).toBe(true);

    const logsRes = await request(app.getHttpServer())
      .get(`/tasks/${taskId}/logs`)
      .set(headers)
      .expect(200);

    const actions = logsRes.body.logs.map((item: { action: string }) => item.action);
    expect(actions).toEqual(['CREATED', 'COMPLETED']);

    await request(app.getHttpServer())
      .delete(`/tasks/${taskId}`)
      .set(headers)
      .expect(200);

    const idx = createdIds.indexOf(taskId);
    if (idx !== -1) createdIds.splice(idx, 1);

    await request(app.getHttpServer())
      .get(`/tasks/${taskId}/logs`)
      .set(headers)
      .expect(404);
  });

  it('xử lý an toàn khi nhận 2 request PATCH /tasks/:id đồng thời trên DB thật', async () => {
    const createRes = await request(app.getHttpServer())
      .post('/tasks')
      .set(headers)
      .send({ title: `${PREFIX} Concurrency toggle` })
      .expect(201);

    const taskId: number = createRes.body.task.id;
    createdIds.push(taskId);

    const [resA, resB] = await Promise.all([
      request(app.getHttpServer()).patch(`/tasks/${taskId}`).set(headers).expect(200),
      request(app.getHttpServer()).patch(`/tasks/${taskId}`).set(headers).expect(200),
    ]);

    const states = [resA.body.task.completed, resB.body.task.completed].sort();
    expect(states).toEqual([false, true]);

    const logsRes = await request(app.getHttpServer())
      .get(`/tasks/${taskId}/logs`)
      .set(headers)
      .expect(200);

    const actions = logsRes.body.logs.map((item: { action: string }) => item.action);
    expect(actions).toHaveLength(3);
    expect(actions[0]).toBe('CREATED');
    expect(actions.slice(1).sort()).toEqual(['COMPLETED', 'REOPENED']);
  });
});
