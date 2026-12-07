import { Module } from '@nestjs/common';
import { LogsModule } from '../logs/logs.module.js';
import { TasksController } from './tasks.controller.js';
import { TasksService } from './tasks.service.js';

@Module({
  imports: [LogsModule],
  controllers: [TasksController],
  providers: [TasksService],
})
export class TasksModule {}
