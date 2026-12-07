import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PG_POOL } from '../database/database.module.js';
import { LogsService } from '../logs/logs.service.js';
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
  let mockLogsService: {
    record: ReturnType<typeof vi.fn>;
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

    mockLogsService = {
      record: vi.fn().mockResolvedValue(undefined),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        TasksService,
        { provide: PG_POOL, useValue: mockPool },
        { provide: LogsService, useValue: mockLogsService },
      ],
    }).compile();

    service = moduleRef.get(TasksService);
  });

  it('tạo task thành công trong transaction và gọi LogsService.record với CREATED', async () => {
    const fakeTask = {
      id: 1,
      title: 'Tách LogsService trong NestJS',
      completed: false,
      created_at: '2026-12-07T01:50:00.000Z',
    };

    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [fakeTask] }) // INSERT INTO tasks
      .mockResolvedValueOnce({}); // COMMIT

    const result = await service.create({ title: 'Tách LogsService trong NestJS' });

    expect(result).toEqual({ task: fakeTask });
    expect(mockClient.query).toHaveBeenNthCalledWith(1, 'BEGIN');
    expect(mockLogsService.record).toHaveBeenCalledWith(1, 'CREATED', mockClient);
    expect(mockClient.query).toHaveBeenCalledWith('COMMIT');
    expect(mockClient.release).toHaveBeenCalledOnce();
  });

  it('rollback và release client khi ghi log thất bại', async () => {
    const fakeTask = {
      id: 2,
      title: 'Task lỗi log',
      completed: false,
      created_at: '2026-12-07T01:50:00.000Z',
    };

    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [fakeTask] }); // INSERT INTO tasks
    mockLogsService.record.mockRejectedValueOnce(new Error('DB log error'));

    await expect(service.create({ title: 'Task lỗi log' })).rejects.toThrow('DB log error');

    expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
    expect(mockClient.release).toHaveBeenCalledOnce();
  });

  it('ném NotFoundException khi toggle id không tồn tại', async () => {
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [] });

    await expect(service.toggle(999)).rejects.toBeInstanceOf(NotFoundException);

    expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
    expect(mockLogsService.record).not.toHaveBeenCalled();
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
