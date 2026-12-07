import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PG_POOL } from '../database/database.module.js';
import { TasksService } from './tasks.service.js';

describe('TasksService', () => {
  let service: TasksService;
  let mockClient: {
    query: ReturnType<typeof vi.fn>;
    release: ReturnType<typeof vi.fn>;
  };
  let mockPool: {
    query: ReturnType<typeof vi.fn>;
    connect: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    mockClient = {
      query: vi.fn(),
      release: vi.fn(),
    };

    mockPool = {
      query: vi.fn(),
      connect: vi.fn().mockResolvedValue(mockClient),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        TasksService,
        { provide: PG_POOL, useValue: mockPool },
      ],
    }).compile();

    service = moduleRef.get(TasksService);
  });

  it('tạo task thành công trong transaction và ghi log CREATED', async () => {
    const fakeTask = {
      id: 1,
      title: 'Viết unit test với Vitest',
      completed: false,
      created_at: '2026-12-07T01:50:00.000Z',
    };

    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [fakeTask] }) // INSERT INTO tasks
      .mockResolvedValueOnce({}) // INSERT INTO task_logs
      .mockResolvedValueOnce({}); // COMMIT

    const result = await service.create({ title: 'Viết unit test với Vitest' });

    expect(result).toEqual({ task: fakeTask });
    expect(mockClient.query).toHaveBeenNthCalledWith(1, 'BEGIN');
    expect(mockClient.query).toHaveBeenNthCalledWith(
      3,
      'INSERT INTO task_logs (task_id, action) VALUES ($1, $2)',
      [1, 'CREATED'],
    );
    expect(mockClient.query).toHaveBeenNthCalledWith(4, 'COMMIT');
    expect(mockClient.release).toHaveBeenCalledOnce();
  });

  it('rollback và release client khi ghi task_logs thất bại', async () => {
    const fakeTask = {
      id: 2,
      title: 'Task lỗi log',
      completed: false,
      created_at: '2026-12-07T01:50:00.000Z',
    };

    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [fakeTask] }) // INSERT INTO tasks
      .mockRejectedValueOnce(new Error('DB log error')); // INSERT INTO task_logs lỗi

    await expect(service.create({ title: 'Task lỗi log' })).rejects.toThrow('DB log error');

    expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
    expect(mockClient.release).toHaveBeenCalledOnce();
  });

  it('ném NotFoundException khi toggle id không tồn tại', async () => {
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [] }); // UPDATE không khớp dòng nào

    await expect(service.toggle(999)).rejects.toBeInstanceOf(NotFoundException);

    expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
    expect(mockClient.release).toHaveBeenCalledOnce();
  });

  it('trả về danh sách tasks kèm phân trang', async () => {
    const fakeRows = [
      { id: 1, title: 'Task 1', completed: false, created_at: '2026-12-07T01:12:39.381Z' },
    ];

    mockPool.query
      .mockResolvedValueOnce({ rows: [{ total: 1 }] })
      .mockResolvedValueOnce({ rows: fakeRows });

    const result = await service.findAll({ page: 1, limit: 10 });

    expect(result.tasks).toEqual(fakeRows);
    expect(result.pagination).toEqual({
      page: 1,
      limit: 10,
      total: 1,
      totalPages: 1,
    });
  });
});
