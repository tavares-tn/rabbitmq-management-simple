import { BadRequestException, Injectable } from '@nestjs/common';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

type Connection = { managementUrl: string; username: string; vhost: string };
type Environment = 'production' | 'homologation' | 'development';
type Profile = { id: string; name: string; environment: Environment; connection: Connection; password?: string };
type AppConfig = {
  profiles: Profile[];
  activeProfileId: string | null;
  excludePasswordFromExport: boolean;
  categories: Record<string, string[]>;
  favorites: string[];
  preferences: Record<string, unknown>;
};

@Injectable()
export class RabbitMqService {
  private readonly dataDir = process.env.RMQ_DATA_DIR ?? join(process.cwd(), 'data');
  private readonly configPath = join(this.dataDir, 'rabbitmq-management-simple.json');
  private readonly passwords = new Map<string, string>();

  async getConfig() {
    return this.sanitizeConfig(await this.loadConfig());
  }

  async saveProfile(body: any) {
    const cfg = await this.loadConfig();
    const name = String(body?.name ?? '').trim();
    const connection = body?.connection ?? {};
    if (!name) throw new BadRequestException('O nome ou alias é obrigatório');
    if (!String(connection.managementUrl ?? '').trim()) throw new BadRequestException('URL é obrigatória');
    if (!String(connection.username ?? '').trim()) throw new BadRequestException('Usuário é obrigatório');
    this.validateManagementUrl(String(connection.managementUrl));
    const vhost = String(connection.vhost ?? 'All').trim() || 'All';
    const id = String(body?.id ?? '').trim() || `rabbit-${Date.now()}`;
    if (typeof body?.password !== 'string' || body.password.length === 0) {
      if (!this.passwords.has(id)) throw new BadRequestException('Senha é obrigatória');
    }
    const environment = ['production', 'homologation', 'development'].includes(body?.environment)
      ? body.environment as Environment : 'development';
    cfg.excludePasswordFromExport = body.excludePasswordFromExport !== false;
    const profile: Profile = {
      id,
      name,
      environment,
      connection: {
        managementUrl: String(connection.managementUrl),
        username: String(connection.username),
        vhost,
      },
    };
    if (typeof body?.password === 'string' && body.password.length > 0) {
      this.passwords.set(id, body.password);
    }
    cfg.profiles = [...cfg.profiles.filter(p => p.id !== id), profile];
    cfg.activeProfileId = id;
    await this.atomicWrite(cfg);
    return this.sanitizeConfig(cfg);
  }

  async connectProfile(id: string, password?: string) {
    const cfg = await this.loadConfig();
    const profile = cfg.profiles.find(p => p.id === id);
    if (!profile) throw new BadRequestException('Perfil não encontrado');
    this.validateManagementUrl(profile.connection.managementUrl);
    if (typeof password === 'string' && password.length > 0) this.passwords.set(id, password);
    if (!password && profile.password) this.passwords.set(id, profile.password);
    const credential = this.passwords.get(id) ?? profile.password ?? '';
    if (!credential) throw new BadRequestException('Senha não configurada');
    try {
      const       response = await fetch(this.managementApiUrl(profile.connection.managementUrl, '/whoami'), {
        headers: { Authorization: 'Basic ' + Buffer.from(`${profile.connection.username}:${credential}`).toString('base64') },
        signal: AbortSignal.timeout(15000),
        redirect: 'manual',
      });
      if (response.status >= 300 && response.status < 400) throw new BadRequestException('Redirecionamentos não são permitidos.');
      if (!response.ok) throw new BadRequestException(`Falha ao conectar: Management API retornou ${response.status}`);
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException('Não foi possível acessar a Management API. Verifique URL, usuário, senha e conectividade.');
    }
    cfg.activeProfileId = id;
    await this.atomicWrite(cfg);
    return this.sanitizeConfig(cfg);
  }

  async clearConnection(id?: string) {
    const cfg = await this.loadConfig();
    const target = id ?? cfg.activeProfileId;
    if (!target) return this.sanitizeConfig(cfg);
    cfg.profiles = cfg.profiles.filter(p => p.id !== target);
    this.passwords.delete(target);
    cfg.activeProfileId = cfg.profiles[0]?.id ?? null;
    await this.atomicWrite(cfg);
    return this.sanitizeConfig(cfg);
  }

  async testConfig(body: any) {
    const profile = body?.profile ?? body;
    const connection = profile.connection ?? profile;
    if (!connection.managementUrl || !connection.username) throw new BadRequestException('Management URL e usuário são obrigatórios');
    this.validateManagementUrl(String(connection.managementUrl));
    const id = String(profile.id ?? '');
    const password = typeof body?.password === 'string' && body.password.length > 0
      ? body.password
      : (id ? this.passwords.get(id) ?? profile.password ?? '' : '');
    let response: Response;
    try {
      response = await fetch(this.managementApiUrl(String(connection.managementUrl), '/whoami'), {
        headers: { Authorization: 'Basic ' + Buffer.from(`${connection.username}:${password}`).toString('base64') },
        signal: AbortSignal.timeout(15000),
        redirect: 'manual',
      });
    } catch {
      throw new BadRequestException('Não foi possível acessar a Management API. Verifique URL, usuário, senha e conectividade.');
    }
    if (response.status >= 300 && response.status < 400) throw new BadRequestException('Redirecionamentos não são permitidos.');
    if (!response.ok) throw new BadRequestException(`Management API retornou ${response.status}`);
    if (id && typeof body?.password === 'string' && body.password.length > 0) this.passwords.set(id, body.password);
    return { ok: true, identity: await response.json() };
  }

  async saveConfig(body: any) {
    if (body?.config) {
      const cfg = await this.loadConfig();
      const metadata = body.config;
      if (Array.isArray(metadata.favorites)) cfg.favorites = metadata.favorites.map(String);
      if (metadata.categories && typeof metadata.categories === 'object') cfg.categories = this.normalizeCategories(metadata.categories);
      if (metadata.preferences && typeof metadata.preferences === 'object') cfg.preferences = metadata.preferences;
      if (typeof metadata.excludePasswordFromExport === 'boolean') cfg.excludePasswordFromExport = metadata.excludePasswordFromExport;
      await this.atomicWrite(cfg);
      return this.sanitizeConfig(cfg);
    }
    if (body?.profile) return this.saveProfile(body.profile);
    return this.saveProfile(body);
  }

  async importConfig(body: any) {
    const cfg = await this.loadConfig();
    const profilesInput = Array.isArray(body) ? body : body?.profiles;
    if (Array.isArray(profilesInput)) {
      for (const p of profilesInput) {
        if (!p.name || !p.connection?.managementUrl || !p.connection?.username) {
          throw new BadRequestException('Perfil inválido: nome, URL e usuário são obrigatórios');
        }
        this.validateManagementUrl(String(p.connection.managementUrl));
      }
      cfg.profiles = profilesInput.map((p: any) => ({
        id: String(p.id || `rabbit-${Date.now()}-${Math.random()}`),
        name: String(p.name),
        environment: ['production', 'homologation', 'development'].includes(p.environment) ? p.environment : 'development',
        connection: {
          managementUrl: String(p.connection.managementUrl),
          username: String(p.connection.username),
          vhost: String(p.connection.vhost ?? 'All').trim() || 'All',
        },
      }));
      for (let i = 0; i < profilesInput.length; i += 1) {
        if (typeof profilesInput[i].password === 'string') this.passwords.set(cfg.profiles[i].id, profilesInput[i].password);
      }
      cfg.activeProfileId = cfg.profiles[0]?.id ?? null;
      cfg.excludePasswordFromExport = body.excludePasswordFromExport !== false;
      await this.atomicWrite(cfg);
      return this.sanitizeConfig(cfg);
    }
    const normalized = this.normalizeLegacy(body, cfg);
    await this.atomicWrite(normalized);
    return this.sanitizeConfig(normalized);
  }

  async exportConfig(includePassword = false) {
    const cfg = await this.loadConfig();
    return this.sanitizeConfig(cfg);
  }

  async listQueues() {
    const cfg = await this.loadConfig();
    const profile = cfg.profiles.find(p => p.id === cfg.activeProfileId);
    if (!profile) throw new BadRequestException('Selecione ou configure um RabbitMQ.');
    this.validateManagementUrl(profile.connection.managementUrl);
    const password = this.passwords.get(profile.id) ?? profile.password ?? '';
    const url = profile.connection.vhost === 'All'
      ? this.managementApiUrl(profile.connection.managementUrl, '/queues')
      : this.managementApiUrl(profile.connection.managementUrl, `/queues/${encodeURIComponent(profile.connection.vhost)}`);
    const response = await fetch(url, {
      headers: { Authorization: 'Basic ' + Buffer.from(`${profile.connection.username}:${password}`).toString('base64') },
      signal: AbortSignal.timeout(15000),
      redirect: 'manual',
    });
    if (response.status >= 300 && response.status < 400) throw new BadRequestException('Redirecionamentos não são permitidos.');
    if (!response.ok) throw new BadRequestException(`Não foi possível consultar filas (${response.status})`);
    return response.json();
  }

  async messages(vhost: string, name: string, limit = 50) {
    const cfg = await this.loadConfig();
    const profile = cfg.profiles.find(p => p.id === cfg.activeProfileId);
    if (!profile) throw new BadRequestException('Selecione ou configure um RabbitMQ.');
    this.validateManagementUrl(profile.connection.managementUrl);
    const count = Math.min(Math.max(Number(limit) || 50, 1), 50);
    const managementVhost = profile.connection.vhost === 'All' ? vhost : profile.connection.vhost;
    const url = this.managementApiUrl(profile.connection.managementUrl, `/queues/${encodeURIComponent(managementVhost)}/${encodeURIComponent(name)}/get`);
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + Buffer.from(`${profile.connection.username}:${this.passwords.get(profile.id) ?? profile.password ?? ''}`).toString('base64'),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ count, ackmode: 'ack_requeue_true', encoding: 'auto', truncate: 50000 }),
      signal: AbortSignal.timeout(15000),
      redirect: 'manual',
    });
    if (response.status >= 300 && response.status < 400) throw new BadRequestException('Redirecionamentos não são permitidos.');
    if (!response.ok) throw new BadRequestException(`Não foi possível consultar mensagens (${response.status})`);
    return response.json();
  }

  async moveMessage(body: any) {
    if (!body?.targetQueue?.trim()) throw new BadRequestException('Informe o nome da fila de destino.');
    return this.actOnMessage(body, body.targetQueue.trim());
  }

  async removeMessage(body: any) {
    return this.actOnMessage(body);
  }

  private async actOnMessage(body: any, targetQueue?: string) {
    const sourceName = String(body?.name ?? '').trim();
    const vhost = String(body?.vhost ?? '').trim();
    const payload = String(body?.payload ?? '');
    if (!sourceName || !vhost || payload === '') throw new BadRequestException('Mensagem ou fila inválida.');
    const cfg = await this.loadConfig();
    const profile = cfg.profiles.find(p => p.id === cfg.activeProfileId);
    if (!profile) throw new BadRequestException('Selecione ou configure um RabbitMQ.');
    this.validateManagementUrl(profile.connection.managementUrl);
    const managementVhost = profile.connection.vhost === 'All' ? vhost : profile.connection.vhost;
    const baseUrl = this.managementApiBase(profile.connection.managementUrl);
    const auth = 'Basic ' + Buffer.from(`${profile.connection.username}:${this.passwords.get(profile.id) ?? profile.password ?? ''}`).toString('base64');
    const headers = { Authorization: auth, 'Content-Type': 'application/json' };
    const getUrl = `${baseUrl}/queues/${encodeURIComponent(managementVhost)}/${encodeURIComponent(sourceName)}/get`;
    const getResponse = await fetch(getUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({ count: 50, ackmode: 'ack_requeue_false', encoding: 'base64', truncate: 50000 }),
      signal: AbortSignal.timeout(15000),
    });
    if (!getResponse.ok) throw new BadRequestException(`Não foi possível consumir mensagens (${getResponse.status})`);
    const messages: any[] = await getResponse.json();
    const normalizedPayload = payload.startsWith('base64:') ? payload.slice(7) : Buffer.from(payload).toString('base64');
    const index = messages.findIndex(message => String(message.payload ?? '') === normalizedPayload);
    if (index < 0) throw new BadRequestException('Mensagem não encontrada na amostra atual.');

    const publish = async (queue: string, message: any) => {
      const publishResponse = await fetch(`${baseUrl}/exchanges/${encodeURIComponent(managementVhost)}/amq.default/publish`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          properties: message.properties ?? {},
          routing_key: queue,
          payload: message.payload,
          payload_encoding: 'base64',
        }),
        signal: AbortSignal.timeout(15000),
      });
      if (!publishResponse.ok) throw new BadRequestException(`Não foi possível publicar na fila (${publishResponse.status})`);
      const result: any = await publishResponse.json();
      if (result.routed === false) throw new BadRequestException(`Fila "${queue}" não encontrada ou indisponível.`);
    };

    if (targetQueue) await publish(targetQueue, messages[index]);
    for (let i = 0; i < messages.length; i++) {
      if (i !== index) await publish(sourceName, messages[i]);
    }
    await this.messages(vhost, sourceName, 50).catch(() => undefined);
    return { moved: Boolean(targetQueue), removed: !targetQueue };
  }

  private validateManagementUrl(rawUrl: string) {
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      throw new BadRequestException('URL da Management API inválida.');
    }
    if (!['http:', 'https:'].includes(url.protocol)) throw new BadRequestException('Protocolo da Management API não permitido.');
  }

  private managementApiBase(rawUrl: string) {
    this.validateManagementUrl(rawUrl);
    return rawUrl.trim().replace(/\/+$/, '').replace(/\/api$/i, '') + '/api';
  }

  private managementApiUrl(rawUrl: string, path: string) {
    return `${this.managementApiBase(rawUrl)}${path}`;
  }

  private normalizeCategories(input: Record<string, unknown>): Record<string, string[]> {
    const normalized: Record<string, string[]> = {};
    const used = new Set<string>();
    for (const [rawName, rawKeys] of Object.entries(input ?? {})) {
      const name = String(rawName ?? '').trim();
      if (!name || !Array.isArray(rawKeys)) continue;
      normalized[name] = [];
      for (const rawKey of rawKeys) {
        const key = String(rawKey ?? '').trim();
        if (key && !used.has(key)) {
          normalized[name].push(key);
          used.add(key);
        }
      }
    }
    return normalized;
  }

  private sanitizeConfig(config: AppConfig): AppConfig {
    return {
      ...config,
      profiles: config.profiles.map(profile => {
        const { password: _password, ...safeProfile } = profile as Profile;
        return safeProfile;
      }),
    };
  }

  private async loadConfig(): Promise<AppConfig> {
    try {
      const raw = await readFile(this.configPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.profiles)) {
        const loaded = { excludePasswordFromExport: parsed.excludePasswordFromExport !== false, ...parsed } as AppConfig;
        loaded.categories = this.normalizeCategories(parsed.categories ?? {});
        loaded.favorites = Array.isArray(parsed.favorites) ? parsed.favorites.map(String) : [];
        loaded.preferences = parsed.preferences && typeof parsed.preferences === 'object' ? parsed.preferences : {};
        let containsPersistedPassword = false;
        for (const profile of loaded.profiles as Profile[]) {
          if (typeof profile.password === 'string' && profile.password.length > 0) {
            this.passwords.set(profile.id, profile.password);
            containsPersistedPassword = true;
          }
        }
        const sanitized = this.sanitizeConfig(loaded);
        if (containsPersistedPassword) await this.atomicWrite(sanitized);
        return sanitized;
      }
      return this.normalizeLegacy(parsed);
    } catch {
      const cfg: AppConfig = { profiles: [], activeProfileId: null, excludePasswordFromExport: true, categories: {}, favorites: [], preferences: { refreshIntervalSeconds: 10 } };
      await this.atomicWrite(cfg);
      return cfg;
    }
  }

  private normalizeLegacy(input: any, base?: AppConfig): AppConfig {
    const connection = input?.connection ?? {};
    const cfg = base ?? { profiles: [], activeProfileId: null, excludePasswordFromExport: input?.excludePasswordFromExport !== false, categories: this.normalizeCategories(input?.categories ?? {}), favorites: input?.favorites ?? [], preferences: input?.preferences ?? {} };
    cfg.categories = this.normalizeCategories(cfg.categories ?? {});
    if (connection.managementUrl || connection.username) {
      this.validateManagementUrl(String(connection.managementUrl ?? ''));
      cfg.profiles = [{ id: 'rabbit-legacy', name: 'RabbitMQ', environment: 'development', connection: { managementUrl: String(connection.managementUrl ?? ''), username: String(connection.username ?? ''), vhost: String(connection.vhost ?? 'All') } }];
      cfg.activeProfileId = 'rabbit-legacy';
    }
    return cfg;
  }

  private async atomicWrite(config: AppConfig) {
    await mkdir(dirname(this.configPath), { recursive: true });
    const tmp = `${this.configPath}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(this.sanitizeConfig(config), null, 2), 'utf8');
    await rename(tmp, this.configPath);
  }
}
