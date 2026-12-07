import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';
import type { CreateTaskDto } from './dto/create-task.dto.js';
import type { ListTasksQueryDto } from './dto/list-tasks-query.dto.js';
import { LogsService } from '../logs/logs.service.js';

@Injectable()
export class TasksService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly logsService: LogsService,
  ) { }

  async findAll(query: ListTasksQueryDto) {
    const { page, limit, completed } = query;
    const offset = (page - 1) * limit;

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (completed === 'true' || completed === 'false') {
      params.push(completed === 'true');
      conditions.push(`completed = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countRes = await this.pool.query(
      `SELECT COUNT(*)::int AS total FROM tasks ${whereClause}`,
      params,
    );
    const total: number = countRes.rows[0].total;

    params.push(limit, offset);
    const { rows } = await this.pool.query(
      `SELECT id, title, completed, created_at
       FROM tasks
       ${whereClause}
       ORDER BY id ASC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return {
      tasks: rows,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async exists(id: number): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      'SELECT 1 FROM tasks WHERE id = $1',
      [id],
    );
    return (rowCount ?? 0) > 0;
  }

  async create(dto: CreateTaskDto) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        'INSERT INTO tasks (title) VALUES ($1) RETURNING id, title, completed, created_at',
        [dto.title],
      );
      const task = rows[0];

      await this.logsService.record(task.id, 'CREATED', client);
      await client.query('COMMIT');
      return { task };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async toggle(id: number) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        'UPDATE tasks SET completed = NOT completed WHERE id = $1 RETURNING id, title, completed, created_at',
        [id],
      );

      if (rows.length === 0) {
        await client.query('ROLLBACK');
        throw new NotFoundException('Task not found');
      }

      const task = rows[0];
      await this.logsService.record(
        task.id,
        task.completed ? 'COMPLETED' : 'REOPENED',
        client,
      );
      await client.query('COMMIT');
      return { task };
    } catch (err) {
      if (!(err instanceof NotFoundException)) {
        await client.query('ROLLBACK');
      }
      throw err;
    } finally {
      client.release();
    }
  }

  async remove(id: number) {
    const { rowCount } = await this.pool.query('DELETE FROM tasks WHERE id = $1', [id]);
    if (!rowCount) {
      throw new NotFoundException('Task not found');
    }
    return { deleted: true, id };
  }
}
