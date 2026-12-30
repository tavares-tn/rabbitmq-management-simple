import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;
  let dir: string;
  let previousDataDir: string | undefined;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'rabbitmq-management-simple-e2e-'));
    previousDataDir = process.env.RMQ_DATA_DIR;
    process.env.RMQ_DATA_DIR = dir;
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    if (previousDataDir === undefined) delete process.env.RMQ_DATA_DIR;
    else process.env.RMQ_DATA_DIR = previousDataDir;
    await rm(dir, { recursive: true, force: true });
  });

  it('GET /api/health', () => {
    return request(app.getHttpServer())
      .get('/api/health')
      .expect(200)
      .expect({ ok: true });
  });

  it('GET /api/config returns the default configuration', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/config')
      .expect(200);
    expect(response.body.profiles).toEqual([]);
    expect(response.body.activeProfileId).toBeNull();
  });

  it('POST /api/profiles validates required fields', () => {
    return request(app.getHttpServer())
      .post('/api/profiles')
      .send({ name: '', connection: { managementUrl: 'http://localhost:15672', username: 'guest' } })
      .expect(400);
  });
});
