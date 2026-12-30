import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException, InternalServerErrorException } from '@nestjs/common';
import { RabbitMqService } from './rabbitmq.service.js';

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('RabbitMqService metadata', () => {
  let dir: string;
  let previousDataDir: string | undefined;
  let previousAllowedUrls: string | undefined;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'rabbitmq-management-simple-'));
    previousDataDir = process.env.RMQ_DATA_DIR;
    previousAllowedUrls = process.env.RMQ_ALLOWED_MANAGEMENT_URLS;
    process.env.RMQ_DATA_DIR = dir;
    delete process.env.RMQ_ALLOWED_MANAGEMENT_URLS;
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    if (previousDataDir === undefined) delete process.env.RMQ_DATA_DIR;
    else process.env.RMQ_DATA_DIR = previousDataDir;
    if (previousAllowedUrls === undefined) delete process.env.RMQ_ALLOWED_MANAGEMENT_URLS;
    else process.env.RMQ_ALLOWED_MANAGEMENT_URLS = previousAllowedUrls;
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
    expect(stored.preferences).toEqual({ refreshIntervalSeconds: 30, queueListWidth: 320 });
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

  it('clamps refreshIntervalSeconds and queueListWidth preferences', async () => {
    const service = new RabbitMqService();
    await service.saveConfig({ config: { preferences: { refreshIntervalSeconds: 1, queueListWidth: 100 } } });
    let stored = JSON.parse(await readFile(join(dir, 'rabbitmq-management-simple.json'), 'utf8'));
    expect(stored.preferences).toEqual({ refreshIntervalSeconds: 5, queueListWidth: 220 });

    await service.saveConfig({ config: { preferences: { refreshIntervalSeconds: 9999, queueListWidth: 9999 } } });
    stored = JSON.parse(await readFile(join(dir, 'rabbitmq-management-simple.json'), 'utf8'));
    expect(stored.preferences).toEqual({ refreshIntervalSeconds: 300, queueListWidth: 640 });
  });

  it('accepts arbitrary HTTP(S) bases and normalizes an existing /api suffix', () => {
    const service = new RabbitMqService();
    expect((service as any).managementApiUrl('https://rabbit.example:15671/api/', '/whoami'))
      .toBe('https://rabbit.example:15671/api/whoami');
  });

  it('rejects management URLs with embedded credentials, query string or fragment', () => {
    const service = new RabbitMqService();
    expect(() => (service as any).validateManagementUrl('http://user:pass@rabbit:15672')).toThrow(BadRequestException);
    expect(() => (service as any).validateManagementUrl('http://rabbit:15672?x=1')).toThrow(BadRequestException);
    expect(() => (service as any).validateManagementUrl('http://rabbit:15672#hash')).toThrow(BadRequestException);
  });

  it('enforces RMQ_ALLOWED_MANAGEMENT_URLS when configured', () => {
    process.env.RMQ_ALLOWED_MANAGEMENT_URLS = 'http://localhost:15672,https://rabbit.example:15671';
    const service = new RabbitMqService();
    expect(() => (service as any).validateManagementUrl('http://localhost:15672')).not.toThrow();
    expect(() => (service as any).validateManagementUrl('https://rabbit.example:15671/api')).not.toThrow();
    expect(() => (service as any).validateManagementUrl('http://localhost:15673')).toThrow(BadRequestException);
  });

  it('exports passwords only when explicitly requested', async () => {
    const service = new RabbitMqService();
    const cfg = await service.saveProfile({
      name: 'Local',
      connection: { managementUrl: 'http://rabbit:15672', username: 'guest', vhost: '/' },
      password: 'secret',
    });
    const id = cfg.activeProfileId!;

    const sanitized = await service.exportConfig(false) as any;
    expect(sanitized.profiles[0].password).toBeUndefined();

    const exported = await service.exportConfig(true) as any;
    expect(exported.profiles[0].id).toBe(id);
    expect(exported.profiles[0].password).toBe('secret');
  });

  it('does not overwrite a corrupted configuration file', async () => {
    const service = new RabbitMqService();
    const path = join(dir, 'rabbitmq-management-simple.json');
    await writeFile(path, '{ not valid json', 'utf8');
    await expect(service.getConfig()).rejects.toBeInstanceOf(InternalServerErrorException);
    expect(await readFile(path, 'utf8')).toBe('{ not valid json');
  });

  it('creates the default configuration when the file does not exist', async () => {
    const service = new RabbitMqService();
    const cfg = await service.getConfig();
    expect(cfg.profiles).toEqual([]);
    expect(cfg.activeProfileId).toBeNull();
  });

  it('keeps metadata and unique ids when importing profiles', async () => {
    const service = new RabbitMqService();
    const imported = await service.importConfig({
      profiles: [
        { name: 'A', connection: { managementUrl: 'http://a:15672', username: 'u', vhost: '/' }, password: 'pa' },
        { name: 'B', connection: { managementUrl: 'http://b:15672', username: 'u', vhost: '/' } },
      ],
      favorites: ['p|x'],
      preferences: { refreshIntervalSeconds: 20 },
    });
    expect(imported.profiles).toHaveLength(2);
    expect(imported.profiles[0].id).not.toBe(imported.profiles[1].id);
    expect(imported.favorites).toEqual(['p|x']);
    expect(imported.preferences.refreshIntervalSeconds).toBe(20);
    const exported = await service.exportConfig(true) as any;
    expect(exported.profiles[0].password).toBe('pa');
  });

  describe('message actions', () => {
    async function setup() {
      const service = new RabbitMqService();
      const cfg = await service.saveProfile({
        name: 'Local',
        connection: { managementUrl: 'http://rabbit:15672', username: 'guest', vhost: '/' },
        password: 'secret',
      });
      return { service, profileId: cfg.activeProfileId! };
    }

    function stubFetch(options: {
      messages: Array<{ payload: string }>;
      targetExists?: boolean;
      targetRouted?: boolean;
      sourceRouteFailsAt?: number;
    }) {
      let sourcePublishes = 0;
      const calls: Array<{ url: string; method: string; routingKey?: string }> = [];
      const fetchMock = vi.fn(async (input: any, init: any = {}) => {
        const url = String(input);
        const method = String(init.method ?? 'GET').toUpperCase();
        const body = init.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ url, method, routingKey: body?.routing_key });
        if (url.endsWith('/whoami')) return jsonResponse({ name: 'guest' });
        if (method === 'GET' && url.includes('/queues/') && !url.endsWith('/get')) {
          return options.targetExists === false ? jsonResponse({ error: 'not_found' }, 404) : jsonResponse({ name: 'dst' });
        }
        if (method === 'POST' && url.endsWith('/get')) {
          return jsonResponse(options.messages.map(payload => ({ payload: payload.payload, properties: {} })));
        }
        if (method === 'POST' && url.endsWith('/publish')) {
          const routingKey = body?.routing_key;
          if (routingKey === 'dst') {
            if (options.targetRouted === false) return jsonResponse({ routed: false });
            return jsonResponse({ routed: true });
          }
          sourcePublishes += 1;
          if (options.sourceRouteFailsAt !== undefined && sourcePublishes === options.sourceRouteFailsAt) {
            return jsonResponse({ error: 'boom' }, 500);
          }
          return jsonResponse({ routed: true });
        }
        throw new Error(`Unexpected request: ${method} ${url}`);
      });
      vi.stubGlobal('fetch', fetchMock);
      return { calls, fetchMock };
    }

    it('moves the selected message and republishes the rest to the source queue', async () => {
      const { service } = await setup();
      const { calls } = stubFetch({ messages: [{ payload: 'c2VsZWN0ZWQ=' }, { payload: 'b3RoZXI=' }] });

      const result = await service.moveMessage({
        vhost: '/',
        name: 'src',
        payload: 'base64:c2VsZWN0ZWQ=',
        targetQueue: 'dst',
      });

      expect(result).toEqual({ moved: true, removed: false });
      const publishes = calls.filter(call => call.routingKey);
      expect(publishes.map(call => call.routingKey)).toEqual(['dst', 'src']);
      expect(calls.some(call => call.method === 'GET' && call.url.includes('/queues/%2F/dst'))).toBe(true);
    });

    it('removes the selected message without republishing it', async () => {
      const { service } = await setup();
      const { calls } = stubFetch({ messages: [{ payload: 'c2VsZWN0ZWQ=' }, { payload: 'b3RoZXI=' }] });

      const result = await service.removeMessage({ vhost: '/', name: 'src', payload: 'base64:c2VsZWN0ZWQ=' });

      expect(result).toEqual({ moved: false, removed: true });
      const published = calls.filter(call => call.routingKey).map(call => call.routingKey);
      expect(published).toEqual(['src']);
    });

    it('restores every consumed message when the selected payload is not in the sample', async () => {
      const { service } = await setup();
      const { calls } = stubFetch({ messages: [{ payload: 'YQ==' }, { payload: 'Yg==' }] });

      await expect(service.removeMessage({ vhost: '/', name: 'src', payload: 'base64:bm90LWZvdW5k' }))
        .rejects.toBeInstanceOf(BadRequestException);

      const published = calls.filter(call => call.routingKey);
      expect(published).toHaveLength(2);
      expect(published.every(call => call.routingKey === 'src')).toBe(true);
    });

    it('restores every consumed message when publishing to the target fails', async () => {
      const { service } = await setup();
      const { calls } = stubFetch({
        messages: [{ payload: 'c2VsZWN0ZWQ=' }, { payload: 'b3RoZXI=' }],
        targetRouted: false,
      });

      await expect(service.moveMessage({
        vhost: '/',
        name: 'src',
        payload: 'base64:c2VsZWN0ZWQ=',
        targetQueue: 'dst',
      })).rejects.toBeInstanceOf(BadRequestException);

      const sourcePublishes = calls.filter(call => call.routingKey === 'src');
      expect(sourcePublishes).toHaveLength(2);
    });

    it('rejects moving a message to the same queue before consuming messages', async () => {
      const { service } = await setup();
      const { fetchMock } = stubFetch({ messages: [] });

      await expect(service.moveMessage({
        vhost: '/',
        name: 'src',
        payload: 'base64:c2VsZWN0ZWQ=',
        targetQueue: 'src',
      })).rejects.toBeInstanceOf(BadRequestException);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('rejects when the target queue does not exist without consuming messages', async () => {
      const { service } = await setup();
      const { calls } = stubFetch({ messages: [{ payload: 'YQ==' }], targetExists: false });

      await expect(service.moveMessage({
        vhost: '/',
        name: 'src',
        payload: 'base64:YQ==',
        targetQueue: 'missing',
      })).rejects.toBeInstanceOf(BadRequestException);
      expect(calls.some(call => call.url.includes('/get'))).toBe(false);
    });

    it('maps network failures to a bad request error', async () => {
      const { service } = await setup();
      vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));

      await expect(service.listQueues()).rejects.toBeInstanceOf(BadRequestException);
    });

    it('blocks redirects in management API calls', async () => {
      const { service } = await setup();
      const fetchMock = vi.fn(async () => new Response('', { status: 302, headers: { location: 'http://evil' } }));
      vi.stubGlobal('fetch', fetchMock);

      await expect(service.listQueues()).rejects.toThrow('Redirecionamentos não são permitidos.');
      const init = (fetchMock.mock.calls[0] as any[])[1];
      expect(init.redirect).toBe('manual');
    });
  });
});
