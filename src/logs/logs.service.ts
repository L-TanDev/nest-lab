import { Inject, Injectable } from '@nestjs/common';
import { Pool, type PoolClient } from 'pg';
import { PG_POOL } from '../database/database.module.js';

export type TaskLogAction = 'CREATED' | 'COMPLETED' | 'REOPENED' | 'UPDATED';

type Queryable = Pick<Pool, 'query'> | Pick<PoolClient, 'query'>;

@Injectable()
export class LogsService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async record(taskId: number, action: TaskLogAction, db: Queryable = this.pool) {
    await db.query(
      'INSERT INTO task_logs (task_id, action) VALUES ($1, $2)',
      [taskId, action],
    );
  }

  async findByTaskId(taskId: number) {
    const { rows } = await this.pool.query(
      `SELECT id, task_id, action, created_at
       FROM task_logs
       WHERE task_id = $1
       ORDER BY id ASC`,
      [taskId],
    );
    return rows;
  }
}
