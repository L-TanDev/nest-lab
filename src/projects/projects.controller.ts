import { BadRequestException, Body, Controller, Get, Post } from '@nestjs/common';
import { ProjectsService } from './projects.service.js';

@Controller('projects')
export class ProjectsServiceController {
  constructor(private readonly projectsService: ProjectsService) {}

  @Get()
  list() {
    return this.projectsService.findAll();
  }

  @Post()
  create(@Body() body: { name?: string; slug?: string; description?: string | null }) {
    if (!body?.name || typeof body.name !== 'string' || !body.name.trim()) {
      throw new BadRequestException('name is required');
    }
    return this.projectsService.create({
      name: body.name,
      slug: body.slug,
      description: body.description ?? null,
    });
  }
}
