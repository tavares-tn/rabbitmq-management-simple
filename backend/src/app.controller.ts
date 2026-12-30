import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import { RabbitMqService } from './rabbitmq.service.js';

@Controller()
export class AppController {
  constructor(private readonly rabbit: RabbitMqService) {}

  @Get('health')
  health() { return { ok: true }; }

  @Get('config') getConfig() { return this.rabbit.getConfig(); }

  @Put('config')
  saveConfig(@Body() body: any) { return this.rabbit.saveConfig(body); }

  @Delete('config')
  clearConnection(@Query('id') id?: string) { return this.rabbit.clearConnection(id); }

  @Post('profiles')
  saveProfile(@Body() body: any) { return this.rabbit.saveProfile(body); }

  @Post('profiles/:id/connect')
  connectProfile(@Param('id') id: string, @Body() body: any) {
    return this.rabbit.connectProfile(id, body?.password);
  }

  @Post('config/test')
  testConfig(@Body() body: any) { return this.rabbit.testConfig(body); }

  @Post('config/import')
  importConfig(@Body() body: any) { return this.rabbit.importConfig(body); }

  @Get('config/export') exportConfig(@Query('includePassword') includePassword?: string) {
    return this.rabbit.exportConfig(includePassword === 'true');
  }

  @Get('queues') queues() { return this.rabbit.listQueues(); }

  @Post('queues/refresh') refresh() { return this.rabbit.listQueues(); }

  @Post('queues/messages')
  messages(@Body() body: { vhost: string; name: string; limit?: number }) {
    return this.rabbit.messages(body?.vhost, body?.name, body?.limit ?? 50);
  }

  @Post('messages/move')
  move(@Body() body: any) { return this.rabbit.moveMessage(body); }

  @Delete('messages')
  remove(@Body() body: any) { return this.rabbit.removeMessage(body); }
}
