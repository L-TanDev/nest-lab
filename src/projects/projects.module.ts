import { Module } from '@nestjs/common';
import { ProjectsServiceController } from './projects.controller.js';
import { ProjectsService } from './projects.service.js';

@Module({
  controllers: [ProjectsServiceController],
  providers: [ProjectsService],
})
export class ProjectsModule {}
