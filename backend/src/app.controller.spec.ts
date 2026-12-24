import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller.js';
import { RabbitMqService } from './rabbitmq.service.js';

describe('AppController', () => {
  let appController: AppController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [RabbitMqService],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('config', () => {
    it('should be defined', () => {
      expect(appController).toBeDefined();
    });
  });
});
