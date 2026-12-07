import { Controller, Get, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Public } from './common/decorators/public.decorator.js';
import { ApiKeyGuard } from './common/guards/api-key.guard.js';
import { validateEnv } from './config/env.validation.js';
import { DatabaseModule } from './database/database.module.js';
import { LogsModule } from './logs/logs.module.js';
import { TasksModule } from './tasks/tasks.module.js';

@Controller()
class RootController {
  @Get()
  @Public()
  root() {
    return {
      status: 'ok',
      service: 'nest-lab',
      endpoints: ['/tasks'],
    };
  }
}

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
    }),
    DatabaseModule,
    LogsModule,
    TasksModule,
  ],
  controllers: [RootController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ApiKeyGuard,
    },
  ],
})
export class AppModule {}
