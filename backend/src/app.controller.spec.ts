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

  describe('health', () => {
    it('should return ok', () => {
      expect(appController).toBeDefined();
      expect(appController.health()).toEqual({ ok: true });
    });
  });
});
