import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RabbitMqService } from './rabbitmq.service.js';

describe('RabbitMqService metadata', () => {
  let dir: string;
  let previousDataDir: string | undefined;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'rabbitmq-management-simple-'));
    previousDataDir = process.env.RMQ_DATA_DIR;
    process.env.RMQ_DATA_DIR = dir;
  });

  afterEach(async () => {
    if (previousDataDir === undefined) delete process.env.RMQ_DATA_DIR;
    else process.env.RMQ_DATA_DIR = previousDataDir;
    await rm(dir, { recursive: true, force: true });
  });

  it('saves favorites and preferences without requiring profile fields', async () => {
    const service = new RabbitMqService();

    await service.saveConfig({
      config: {
        favorites: ['/%2F/orders', 'payments/tasks'],
        preferences: { refreshIntervalSeconds: 30 },
        excludePasswordFromExport: false,
      },
    });

    const stored = JSON.parse(await readFile(join(dir, 'rabbitmq-management-simple.json'), 'utf8'));
    expect(stored.favorites).toEqual(['/%2F/orders', 'payments/tasks']);
    expect(stored.preferences).toEqual({ refreshIntervalSeconds: 30 });
    expect(stored.excludePasswordFromExport).toBe(false);
  });

  it('normalizes categories and removes keys repeated across groups', async () => {
    const service = new RabbitMqService();

    await service.saveConfig({
      config: {
        categories: {
          '  Crítico  ': ['profile-a|/orders', ' profile-a|/shared ', ''],
          '': ['ignored'],
          'Outro': ['profile-a|/shared', 'profile-a|/tasks'],
        },
      },
    });

    const stored = JSON.parse(await readFile(join(dir, 'rabbitmq-management-simple.json'), 'utf8'));
    expect(stored.categories).toEqual({
      Crítico: ['profile-a|/orders', 'profile-a|/shared'],
      Outro: ['profile-a|/tasks'],
    });
  });

  it('accepts arbitrary HTTP(S) bases and normalizes an existing /api suffix', () => {
    const service = new RabbitMqService();
    expect((service as any).managementApiUrl('https://rabbit.example:15671/api/', '/whoami'))
      .toBe('https://rabbit.example:15671/api/whoami');
  });
});
