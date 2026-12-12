import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';

@Injectable()
export class ProjectsService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async findAll() {
    const { rows } = await this.pool.query(
      `SELECT
         p.id,
         p.slug,
         p.name,
         p.description,
         p.created_at,
         COUNT(t.id) FILTER (WHERE t.parent_task_id IS NULL AND NOT t.completed)::int AS open_tasks
       FROM projects p
       LEFT JOIN tasks t ON t.project_id = p.id
       GROUP BY p.id
       ORDER BY p.id ASC`,
    );
    return { projects: rows };
  }

  async create(input: { name: string; slug?: string; description?: string | null }) {
    const name = input.name.trim();
    const baseSlug = (input.slug ?? name)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'project';

    try {
      const { rows } = await this.pool.query(
        `INSERT INTO projects (slug, name, description)
         VALUES ($1, $2, $3)
         RETURNING id, slug, name, description, created_at`,
        [baseSlug, name, input.description ?? null],
      );
      return { project: rows[0] };
    } catch (err: unknown) {
      if (typeof err === 'object' && err !== null && 'code' in err && err.code === '23505') {
        throw new ConflictException('Project slug already exists');
      }
      throw err;
    }
  }
}
