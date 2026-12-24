import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { RabbitMqService } from './rabbitmq.service.js';

@Module({
  controllers: [AppController],
  providers: [RabbitMqService],
})
export class AppModule {}
