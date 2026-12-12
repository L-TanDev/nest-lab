import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';
import type { CreateTaskDto, TaskStatus } from './dto/create-task.dto.js';
import type { UpdateTaskDto } from './dto/update-task.dto.js';
import type { ListTasksQueryDto } from './dto/list-tasks-query.dto.js';
import { LogsService } from '../logs/logs.service.js';

const TASK_SELECT_COLUMNS = `
  t.id,
  t.title,
  t.description,
  t.project_id,
  t.parent_task_id,
  t.status,
  t.priority,
  t.labels,
  t.due_date,
  t.position,
  t.completed,
  t.created_at,
  t.updated_at,
  COALESCE(sub.total_subtasks, 0)::int AS total_subtasks,
  COALESCE(sub.done_subtasks, 0)::int AS done_subtasks
`;

const TASK_FROM_CLAUSE = `
  FROM tasks t
  LEFT JOIN (
    SELECT
      parent_task_id,
      COUNT(*)::int AS total_subtasks,
      COUNT(*) FILTER (WHERE status = 'done' OR completed = true)::int AS done_subtasks
    FROM tasks
    WHERE parent_task_id IS NOT NULL
    GROUP BY parent_task_id
  ) sub ON sub.parent_task_id = t.id
`;

@Injectable()
export class TasksService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly logsService: LogsService,
  ) {}

  async findAll(query: ListTasksQueryDto) {
    const { page, limit, completed, status, priority, projectId, label, q, parentTaskId } = query;
    const offset = (page - 1) * limit;

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (completed === 'true' || completed === 'false') {
      params.push(completed === 'true');
      conditions.push(`t.completed = $${params.length}`);
    }

    if (status) {
      params.push(status);
      conditions.push(`t.status = $${params.length}`);
    }

    if (priority) {
      params.push(priority);
      conditions.push(`t.priority = $${params.length}`);
    }

    if (projectId !== undefined) {
      params.push(projectId);
      conditions.push(`t.project_id = $${params.length}`);
    }

    if (label) {
      params.push(label);
      conditions.push(`$${params.length} = ANY(t.labels)`);
    }

    if (q) {
      params.push(`%${q}%`);
      conditions.push(`(t.title ILIKE $${params.length} OR COALESCE(t.description, '') ILIKE $${params.length})`);
    }

    if (parentTaskId === 'root') {
      conditions.push('t.parent_task_id IS NULL');
    } else if (parentTaskId !== undefined && parentTaskId !== '') {
      const parsedParentId = Number(parentTaskId);
      if (!Number.isInteger(parsedParentId) || parsedParentId < 1) {
        throw new BadRequestException('parentTaskId phải là số nguyên dương hoặc "root"');
      }
      params.push(parsedParentId);
      conditions.push(`t.parent_task_id = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countRes = await this.pool.query(
      `SELECT COUNT(*)::int AS total FROM tasks t ${whereClause}`,
      params,
    );
    const total: number = countRes.rows[0].total;

    params.push(limit, offset);
    const { rows } = await this.pool.query(
      `SELECT ${TASK_SELECT_COLUMNS}
       ${TASK_FROM_CLAUSE}
       ${whereClause}
       ORDER BY t.position ASC, t.id ASC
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

  async findById(id: number) {
    const { rows } = await this.pool.query(
      `SELECT ${TASK_SELECT_COLUMNS}
       ${TASK_FROM_CLAUSE}
       WHERE t.id = $1`,
      [id],
    );

    if (rows.length === 0) {
      throw new NotFoundException('Task not found');
    }

    const subtasksRes = await this.pool.query(
      `SELECT ${TASK_SELECT_COLUMNS}
       ${TASK_FROM_CLAUSE}
       WHERE t.parent_task_id = $1
       ORDER BY t.position ASC, t.id ASC`,
      [id],
    );

    return {
      task: rows[0],
      subtasks: subtasksRes.rows,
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

      if (dto.parentTaskId !== undefined && dto.parentTaskId !== null) {
        const parentRes = await client.query(
          'SELECT id, parent_task_id, project_id FROM tasks WHERE id = $1',
          [dto.parentTaskId],
        );
        if (parentRes.rowCount === 0) {
          throw new NotFoundException('Parent task not found');
        }
        if (parentRes.rows[0].parent_task_id !== null) {
          throw new BadRequestException('Chỉ hỗ trợ tối đa 1 cấp sub-task');
        }
      }

      if (dto.projectId !== undefined && dto.projectId !== null) {
        const projectRes = await client.query(
          'SELECT id FROM projects WHERE id = $1',
          [dto.projectId],
        );
        if (projectRes.rowCount === 0) {
          throw new NotFoundException('Project not found');
        }
      }

      const status: TaskStatus = dto.status ?? 'todo';
      const completed = status === 'done';

      const { rows } = await client.query(
        `INSERT INTO tasks (
           title, description, project_id, parent_task_id,
           status, priority, labels, due_date, position, completed
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING id, title, description, project_id, parent_task_id, status, priority, labels, due_date, position, completed, created_at, updated_at`,
        [
          dto.title,
          dto.description ?? null,
          dto.projectId ?? null,
          dto.parentTaskId ?? null,
          status,
          dto.priority ?? 'medium',
          dto.labels ?? [],
          dto.dueDate ?? null,
          dto.position ?? 0,
          completed,
        ],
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

  async update(id: number, dto: UpdateTaskDto = {}) {
    const definedKeys = Object.entries(dto)
      .filter(([, v]) => v !== undefined)
      .map(([k]) => k);

    if (definedKeys.length === 0) {
      return this.toggle(id);
    }

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const currentRes = await client.query(
        'SELECT * FROM tasks WHERE id = $1 FOR UPDATE',
        [id],
      );
      if (currentRes.rows.length === 0) {
        throw new NotFoundException('Task not found');
      }
      const current = currentRes.rows[0];

      if (dto.projectId !== undefined && dto.projectId !== null) {
        const projectRes = await client.query(
          'SELECT id FROM projects WHERE id = $1',
          [dto.projectId],
        );
        if (projectRes.rowCount === 0) {
          throw new NotFoundException('Project not found');
        }
      }

      let nextStatus: TaskStatus = current.status;
      let nextCompleted: boolean = current.completed;

      if (dto.status !== undefined) {
        nextStatus = dto.status;
        nextCompleted = dto.completed !== undefined ? dto.completed : dto.status === 'done';
      } else if (dto.completed !== undefined) {
        nextCompleted = dto.completed;
        nextStatus = dto.completed ? 'done' : current.status === 'done' ? 'todo' : current.status;
      }

      const nextTitle = dto.title !== undefined ? dto.title : current.title;
      const nextDescription = dto.description !== undefined ? dto.description : current.description;
      const nextProjectId = dto.projectId !== undefined ? dto.projectId : current.project_id;
      const nextPriority = dto.priority !== undefined ? dto.priority : current.priority;
      const nextLabels = dto.labels !== undefined ? dto.labels : current.labels;
      const nextDueDate = dto.dueDate !== undefined ? dto.dueDate : current.due_date;
      const nextPosition = dto.position !== undefined ? dto.position : current.position;

      const { rows } = await client.query(
        `UPDATE tasks
         SET title = $1,
             description = $2,
             project_id = $3,
             status = $4,
             priority = $5,
             labels = $6,
             due_date = $7,
             position = $8,
             completed = $9,
             updated_at = NOW()
         WHERE id = $10
         RETURNING id, title, description, project_id, parent_task_id, status, priority, labels, due_date, position, completed, created_at, updated_at`,
        [
          nextTitle,
          nextDescription,
          nextProjectId,
          nextStatus,
          nextPriority,
          nextLabels,
          nextDueDate,
          nextPosition,
          nextCompleted,
          id,
        ],
      );
      const updatedTask = rows[0];

      let action: 'COMPLETED' | 'REOPENED' | 'UPDATED' = 'UPDATED';
      if (!current.completed && updatedTask.completed) {
        action = 'COMPLETED';
      } else if (current.completed && !updatedTask.completed) {
        action = 'REOPENED';
      }

      await this.logsService.record(updatedTask.id, action, client);
      await client.query('COMMIT');
      return { task: updatedTask };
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
      const currentRes = await client.query(
        'SELECT completed, status FROM tasks WHERE id = $1 FOR UPDATE',
        [id],
      );

      if (currentRes.rows.length === 0) {
        throw new NotFoundException('Task not found');
      }

      const nextCompleted = !currentRes.rows[0].completed;
      const nextStatus: TaskStatus = nextCompleted ? 'done' : 'todo';

      const { rows } = await client.query(
        `UPDATE tasks
         SET completed = $1,
             status = $2,
             updated_at = NOW()
         WHERE id = $3
         RETURNING id, title, description, project_id, parent_task_id, status, priority, labels, due_date, position, completed, created_at, updated_at`,
        [nextCompleted, nextStatus, id],
      );

      const task = rows[0];
      await this.logsService.record(
        task.id,
        task.completed ? 'COMPLETED' : 'REOPENED',
        client,
      );
      await client.query('COMMIT');
      return { task };
    } catch (err) {
      await client.query('ROLLBACK');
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
