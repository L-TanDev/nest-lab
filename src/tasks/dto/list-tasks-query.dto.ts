import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { TASK_PRIORITIES, TASK_STATUSES, type TaskPriority, type TaskStatus } from './create-task.dto.js';

export class ListTasksQueryDto {
  @ApiPropertyOptional({ description: 'Số trang (bắt đầu từ 1)', default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @ApiPropertyOptional({ description: 'Số lượng item mỗi trang', default: 10, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 10;

  @ApiPropertyOptional({ description: 'Lọc theo trạng thái hoàn thành', enum: ['true', 'false'] })
  @IsOptional()
  @IsIn(['true', 'false'])
  completed?: 'true' | 'false';

  @ApiPropertyOptional({ description: 'Lọc theo trạng thái board', enum: TASK_STATUSES })
  @IsOptional()
  @IsIn(TASK_STATUSES)
  status?: TaskStatus;

  @ApiPropertyOptional({ description: 'Lọc theo độ ưu tiên', enum: TASK_PRIORITIES })
  @IsOptional()
  @IsIn(TASK_PRIORITIES)
  priority?: TaskPriority;

  @ApiPropertyOptional({ description: 'Lọc theo projectId' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  projectId?: number;

  @ApiPropertyOptional({ description: 'Lọc theo nhãn' })
  @IsOptional()
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  label?: string;

  @ApiPropertyOptional({ description: 'Tìm kiếm theo từ khóa trong title/description' })
  @IsOptional()
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  q?: string;

  @ApiPropertyOptional({ description: 'Lọc theo parentTaskId hoặc "root" để chỉ lấy task gốc' })
  @IsOptional()
  @IsString()
  parentTaskId?: string;
}
