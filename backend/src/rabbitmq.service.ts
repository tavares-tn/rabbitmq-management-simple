import { BadRequestException, Injectable, InternalServerErrorException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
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

const ENVIRONMENTS: Environment[] = ['production', 'homologation', 'development'];
const PROFILE_ID_PATTERN = /^[A-Za-z0-9._:-]{1,100}$/;
const DEFAULT_PREFERENCES: Record<string, unknown> = { refreshIntervalSeconds: 10, queueListWidth: 320 };

@Injectable()
export class RabbitMqService {
  private readonly dataDir = process.env.RMQ_DATA_DIR ?? join(process.cwd(), 'data');
  private readonly configPath = join(this.dataDir, 'rabbitmq-management-simple.json');
  private readonly passwords = new Map<string, string>();
  private mutationQueue: Promise<unknown> = Promise.resolve();
  private writeQueue: Promise<unknown> = Promise.resolve();

  async getConfig() {
    return this.sanitizeConfig(await this.loadConfig());
  }

  saveProfile(body: any) {
    return this.runExclusive(() => this.saveProfileUnlocked(body));
  }

  private async saveProfileUnlocked(body: any) {
    const cfg = await this.loadConfig();
    const name = this.requireString(body?.name, 'O nome ou alias é obrigatório', 120);
    const connection = body?.connection ?? {};
    const managementUrl = this.requireString(connection.managementUrl, 'URL é obrigatória', 2048);
    const username = this.requireString(connection.username, 'Usuário é obrigatório', 120);
    this.validateManagementUrl(managementUrl);
    const vhost = String(connection.vhost ?? 'All').trim().slice(0, 255) || 'All';
    const rawId = body?.id === undefined || body?.id === null ? '' : String(body.id).trim();
    if (rawId && !PROFILE_ID_PATTERN.test(rawId)) throw new BadRequestException('Identificador de perfil inválido.');
    const id = rawId || `rabbit-${randomUUID()}`;
    if (typeof body?.password !== 'string' || body.password.length === 0) {
      if (!this.passwords.has(id)) throw new BadRequestException('Senha é obrigatória');
    }
    const environment = ENVIRONMENTS.includes(body?.environment) ? body.environment as Environment : 'development';
    cfg.excludePasswordFromExport = body?.excludePasswordFromExport !== false;
    const profile: Profile = {
      id,
      name,
      environment,
      connection: { managementUrl, username, vhost },
    };
    if (typeof body?.password === 'string' && body.password.length > 0) {
      this.passwords.set(id, body.password);
    }
    cfg.profiles = [...cfg.profiles.filter(p => p.id !== id), profile];
    cfg.activeProfileId = id;
    await this.atomicWrite(cfg);
    return this.sanitizeConfig(cfg);
  }

  connectProfile(id: string, password?: string) {
    return this.runExclusive(() => this.connectProfileUnlocked(id, password));
  }

  private async connectProfileUnlocked(id: string, password?: string) {
    const cfg = await this.loadConfig();
    const profile = cfg.profiles.find(p => p.id === id);
    if (!profile) throw new BadRequestException('Perfil não encontrado');
    this.validateManagementUrl(profile.connection.managementUrl);
    if (typeof password === 'string' && password.length > 0) this.passwords.set(id, password);
    const credential = this.passwords.get(id) ?? '';
    if (!credential) throw new BadRequestException('Senha não configurada');
    const response = await this.fetchManagement(profile.connection.managementUrl, '/whoami', {
      headers: { Authorization: this.authHeader(profile.connection.username, credential) },
    });
    this.assertNotRedirect(response);
    if (!response.ok) throw new BadRequestException(`Falha ao conectar: Management API retornou ${response.status}`);
    cfg.activeProfileId = id;
    await this.atomicWrite(cfg);
    return this.sanitizeConfig(cfg);
  }

  clearConnection(id?: string) {
    return this.runExclusive(() => this.clearConnectionUnlocked(id));
  }

  private async clearConnectionUnlocked(id?: string) {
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
    const connection = profile?.connection ?? profile;
    const managementUrl = String(connection?.managementUrl ?? '').trim();
    const username = String(connection?.username ?? '').trim();
    if (!managementUrl || !username) throw new BadRequestException('Management URL e usuário são obrigatórios');
    this.validateManagementUrl(managementUrl);
    const id = String(profile?.id ?? '');
    const password = typeof body?.password === 'string' && body.password.length > 0
      ? body.password
      : (id ? this.passwords.get(id) ?? '' : '');
    const response = await this.fetchManagement(managementUrl, '/whoami', {
      headers: { Authorization: this.authHeader(username, password) },
    });
    this.assertNotRedirect(response);
    if (!response.ok) throw new BadRequestException(`Management API retornou ${response.status}`);
    if (id && typeof body?.password === 'string' && body.password.length > 0) this.passwords.set(id, body.password);
    return { ok: true, identity: await response.json() };
  }

  saveConfig(body: any) {
    return this.runExclusive(() => this.saveConfigUnlocked(body));
  }

  private async saveConfigUnlocked(body: any) {
    if (body?.config) {
      const cfg = await this.loadConfig();
      const metadata = body.config;
      if (Array.isArray(metadata.favorites)) cfg.favorites = metadata.favorites.map(String);
      if (metadata.categories && typeof metadata.categories === 'object') cfg.categories = this.normalizeCategories(metadata.categories);
      if (metadata.preferences && typeof metadata.preferences === 'object') cfg.preferences = this.normalizePreferences(metadata.preferences);
      if (typeof metadata.excludePasswordFromExport === 'boolean') cfg.excludePasswordFromExport = metadata.excludePasswordFromExport;
      if (typeof metadata.activeProfileId === 'string' && cfg.profiles.some(p => p.id === metadata.activeProfileId)) {
        cfg.activeProfileId = metadata.activeProfileId;
      }
      await this.atomicWrite(cfg);
      return this.sanitizeConfig(cfg);
    }
    if (body?.profile) return this.saveProfileUnlocked(body.profile);
    return this.saveProfileUnlocked(body);
  }

  importConfig(body: any) {
    return this.runExclusive(() => this.importConfigUnlocked(body));
  }

  private async importConfigUnlocked(body: any) {
    const cfg = await this.loadConfig();
    const source = Array.isArray(body) ? { profiles: body } : body;
    const profilesInput = source?.profiles;
    if (Array.isArray(profilesInput)) {
      for (const p of profilesInput) {
        if (!p || typeof p !== 'object') throw new BadRequestException('Perfil inválido');
        if (!String(p.name ?? '').trim() || !String(p.connection?.managementUrl ?? '').trim() || !String(p.connection?.username ?? '').trim()) {
          throw new BadRequestException('Perfil inválido: nome, URL e usuário são obrigatórios');
        }
        this.validateManagementUrl(String(p.connection.managementUrl));
      }
      const usedIds = new Set<string>();
      const profiles: Profile[] = profilesInput.map((p: any) => {
        let id = typeof p.id === 'string' && PROFILE_ID_PATTERN.test(p.id.trim()) ? p.id.trim() : '';
        if (!id || usedIds.has(id)) id = `rabbit-${randomUUID()}`;
        usedIds.add(id);
        return {
          id,
          name: String(p.name).trim().slice(0, 120),
          environment: ENVIRONMENTS.includes(p.environment) ? p.environment : 'development',
          connection: {
            managementUrl: String(p.connection.managementUrl).trim(),
            username: String(p.connection.username).trim().slice(0, 120),
            vhost: String(p.connection.vhost ?? 'All').trim().slice(0, 255) || 'All',
          },
        };
      });
      for (const id of this.passwords.keys()) {
        if (!usedIds.has(id)) this.passwords.delete(id);
      }
      profilesInput.forEach((input: any, index: number) => {
        if (typeof input.password === 'string' && input.password.length > 0) {
          this.passwords.set(profiles[index].id, input.password);
        }
      });
      cfg.profiles = profiles;
      const requestedActive = typeof source.activeProfileId === 'string' ? source.activeProfileId : null;
      cfg.activeProfileId = requestedActive && usedIds.has(requestedActive) ? requestedActive : (profiles[0]?.id ?? null);
      cfg.excludePasswordFromExport = source.excludePasswordFromExport !== false;
      if (Array.isArray(source.favorites)) cfg.favorites = source.favorites.map(String);
      if (source.categories && typeof source.categories === 'object') cfg.categories = this.normalizeCategories(source.categories);
      if (source.preferences && typeof source.preferences === 'object') cfg.preferences = this.normalizePreferences(source.preferences);
      await this.atomicWrite(cfg);
      return this.sanitizeConfig(cfg);
    }
    const normalized = this.normalizeLegacy(body, cfg);
    await this.atomicWrite(normalized);
    return this.sanitizeConfig(normalized);
  }

  async exportConfig(includePassword = false) {
    const cfg = await this.loadConfig();
    const sanitized = this.sanitizeConfig(cfg);
    if (!includePassword) return sanitized;
    return {
      ...sanitized,
      profiles: sanitized.profiles.map(profile => {
        const password = this.passwords.get(profile.id);
        return password ? { ...profile, password } : profile;
      }),
    };
  }

  async listQueues() {
    const profile = await this.activeProfile();
    const path = profile.connection.vhost === 'All'
      ? '/queues'
      : `/queues/${encodeURIComponent(profile.connection.vhost)}`;
    const response = await this.fetchManagement(profile.connection.managementUrl, path, {
      headers: { Authorization: this.authHeader(profile.connection.username, this.profilePassword(profile)) },
    });
    this.assertNotRedirect(response);
    if (!response.ok) throw new BadRequestException(`Não foi possível consultar filas (${response.status})`);
    return response.json();
  }

  async messages(vhost: string, name: string, limit = 50) {
    const vhostValue = String(vhost ?? '').trim();
    const nameValue = String(name ?? '').trim();
    if (!vhostValue || !nameValue) throw new BadRequestException('Vhost e nome da fila são obrigatórios.');
    const profile = await this.activeProfile();
    const count = Math.min(Math.max(Number(limit) || 50, 1), 50);
    const managementVhost = profile.connection.vhost === 'All' ? vhostValue : profile.connection.vhost;
    const response = await this.fetchManagement(
      profile.connection.managementUrl,
      `/queues/${encodeURIComponent(managementVhost)}/${encodeURIComponent(nameValue)}/get`,
      {
        method: 'POST',
        headers: {
          Authorization: this.authHeader(profile.connection.username, this.profilePassword(profile)),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ count, ackmode: 'ack_requeue_true', encoding: 'auto', truncate: 50000 }),
      },
    );
    this.assertNotRedirect(response);
    if (!response.ok) throw new BadRequestException(`Não foi possível consultar mensagens (${response.status})`);
    return response.json();
  }

  async moveMessage(body: any) {
    const targetQueue = String(body?.targetQueue ?? '').trim();
    if (!targetQueue) throw new BadRequestException('Informe o nome da fila de destino.');
    return this.actOnMessage(body, targetQueue);
  }

  async removeMessage(body: any) {
    return this.actOnMessage(body);
  }

  private async actOnMessage(body: any, targetQueue?: string) {
    const sourceName = String(body?.name ?? '').trim();
    const vhost = String(body?.vhost ?? '').trim();
    if (!sourceName || !vhost || typeof body?.payload !== 'string') {
      throw new BadRequestException('Mensagem ou fila inválida.');
    }
    const payload = body.payload as string;
    if (targetQueue && targetQueue === sourceName) {
      throw new BadRequestException('A fila de destino deve ser diferente da fila de origem.');
    }
    const profile = await this.activeProfile();
    const managementVhost = profile.connection.vhost === 'All' ? vhost : profile.connection.vhost;
    const auth = this.authHeader(profile.connection.username, this.profilePassword(profile));
    const headers = { Authorization: auth, 'Content-Type': 'application/json' };

    if (targetQueue) await this.ensureQueueExists(profile, managementVhost, targetQueue, headers);

    const getResponse = await this.fetchManagement(
      profile.connection.managementUrl,
      `/queues/${encodeURIComponent(managementVhost)}/${encodeURIComponent(sourceName)}/get`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ count: 50, ackmode: 'ack_requeue_false', encoding: 'base64', truncate: 50000 }),
      },
    );
    this.assertNotRedirect(getResponse);
    if (!getResponse.ok) throw new BadRequestException(`Não foi possível consumir mensagens (${getResponse.status})`);
    const rawMessages: unknown = await getResponse.json();
    const messages: any[] = Array.isArray(rawMessages) ? rawMessages : [];
    const normalizedPayload = payload.startsWith('base64:') ? payload.slice(7) : Buffer.from(payload).toString('base64');
    const index = messages.findIndex(message => String(message?.payload ?? '') === normalizedPayload);

    const publish = async (queue: string, message: any) => {
      const publishResponse = await this.fetchManagement(
        profile.connection.managementUrl,
        `/exchanges/${encodeURIComponent(managementVhost)}/amq.default/publish`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            properties: message.properties ?? {},
            routing_key: queue,
            payload: message.payload,
            payload_encoding: 'base64',
          }),
        },
      );
      this.assertNotRedirect(publishResponse);
      if (!publishResponse.ok) throw new BadRequestException(`Não foi possível publicar na fila (${publishResponse.status})`);
      const result: any = await publishResponse.json();
      if (result?.routed === false) throw new BadRequestException(`Fila "${queue}" não encontrada ou indisponível.`);
    };

    const restoreAll = async () => {
      for (const message of messages) {
        try { await publish(sourceName, message); } catch { /* best effort */ }
      }
    };

    if (index < 0) {
      await restoreAll();
      throw new BadRequestException('Mensagem não encontrada na amostra atual.');
    }

    const remaining = messages.map((_, i) => i).filter(i => i !== index);

    if (targetQueue) {
      try {
        await publish(targetQueue, messages[index]);
      } catch (error) {
        await restoreAll();
        throw error;
      }
    }

    let position = 0;
    try {
      for (; position < remaining.length; position += 1) {
        await publish(sourceName, messages[remaining[position]]);
      }
    } catch (error) {
      for (let i = position; i < remaining.length; i += 1) {
        try { await publish(sourceName, messages[remaining[i]]); } catch { /* best effort */ }
      }
      throw error;
    }
    return { moved: Boolean(targetQueue), removed: !targetQueue };
  }

  private async ensureQueueExists(profile: Profile, vhost: string, queue: string, headers: Record<string, string>) {
    const response = await this.fetchManagement(
      profile.connection.managementUrl,
      `/queues/${encodeURIComponent(vhost)}/${encodeURIComponent(queue)}`,
      { headers },
    );
    this.assertNotRedirect(response);
    if (response.status === 404) throw new BadRequestException(`Fila "${queue}" não encontrada ou indisponível.`);
    if (!response.ok) throw new BadRequestException(`Não foi possível verificar a fila de destino (${response.status}).`);
  }

  private async activeProfile(): Promise<Profile> {
    const cfg = await this.loadConfig();
    const profile = cfg.profiles.find(p => p.id === cfg.activeProfileId);
    if (!profile) throw new BadRequestException('Selecione ou configure um RabbitMQ.');
    this.validateManagementUrl(profile.connection.managementUrl);
    return profile;
  }

  private profilePassword(profile: Profile) {
    return this.passwords.get(profile.id) ?? '';
  }

  private authHeader(username: string, password: string) {
    return 'Basic ' + Buffer.from(`${username}:${password}`).toString('base64');
  }

  private async fetchManagement(rawUrl: string, path: string, init: RequestInit = {}) {
    const url = this.managementApiUrl(rawUrl, path);
    try {
      return await fetch(url, { ...init, signal: AbortSignal.timeout(15000), redirect: 'manual' });
    } catch {
      throw new BadRequestException('Não foi possível acessar a Management API. Verifique URL, usuário, senha e conectividade.');
    }
  }

  private assertNotRedirect(response: Response) {
    if (response.status >= 300 && response.status < 400) {
      throw new BadRequestException('Redirecionamentos não são permitidos.');
    }
  }

  private requireString(value: unknown, message: string, maxLength: number) {
    const text = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
    if (!text) throw new BadRequestException(message);
    if (text.length > maxLength) throw new BadRequestException(`Campo excede o tamanho máximo de ${maxLength} caracteres.`);
    return text;
  }

  private validateManagementUrl(rawUrl: string) {
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      throw new BadRequestException('URL da Management API inválida.');
    }
    if (!['http:', 'https:'].includes(url.protocol)) throw new BadRequestException('Protocolo da Management API não permitido.');
    if (url.username || url.password) throw new BadRequestException('A URL da Management API não deve conter credenciais.');
    if (url.search || url.hash) throw new BadRequestException('A URL da Management API não deve conter query string ou fragmento.');
    const allowed = (process.env.RMQ_ALLOWED_MANAGEMENT_URLS ?? '')
      .split(',')
      .map(origin => origin.trim())
      .filter(Boolean);
    if (allowed.length > 0) {
      const origins = new Set<string>();
      for (const candidate of allowed) {
        try { origins.add(new URL(candidate).origin.toLowerCase()); } catch { /* ignore invalid entry */ }
      }
      if (origins.size > 0 && !origins.has(url.origin.toLowerCase())) {
        throw new BadRequestException('URL da Management API não autorizada.');
      }
    }
  }

  private managementApiBase(rawUrl: string) {
    this.validateManagementUrl(rawUrl);
    const url = new URL(rawUrl.trim());
    let pathname = url.pathname.replace(/\/+$/, '');
    if (/\/api$/i.test(pathname)) pathname = pathname.slice(0, -4);
    pathname = pathname.replace(/\/+$/, '');
    return `${url.origin}${pathname}/api`;
  }

  private managementApiUrl(rawUrl: string, path: string) {
    return `${this.managementApiBase(rawUrl)}${path}`;
  }

  private normalizeCategories(input: Record<string, unknown>): Record<string, string[]> {
    const normalized: Record<string, string[]> = {};
    const used = new Set<string>();
    for (const [rawName, rawKeys] of Object.entries(input ?? {})) {
      const name = String(rawName ?? '').trim().slice(0, 80);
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

  private normalizePreferences(input: unknown): Record<string, unknown> {
    const source = (input ?? {}) as any;
    const rawSeconds = Number(source.refreshIntervalSeconds);
    const seconds = Number.isFinite(rawSeconds) ? Math.min(300, Math.max(5, Math.round(rawSeconds))) : 10;
    const rawWidth = Number(source.queueListWidth);
    const queueListWidth = Number.isFinite(rawWidth) ? Math.min(640, Math.max(220, Math.round(rawWidth))) : 320;
    return { ...DEFAULT_PREFERENCES, refreshIntervalSeconds: seconds, queueListWidth };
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

  private defaultConfig(): AppConfig {
    return {
      profiles: [],
      activeProfileId: null,
      excludePasswordFromExport: true,
      categories: {},
      favorites: [],
      preferences: { ...DEFAULT_PREFERENCES },
    };
  }

  private async loadConfig(): Promise<AppConfig> {
    let raw: string;
    try {
      raw = await readFile(this.configPath, 'utf8');
    } catch (error: any) {
      if (error?.code === 'ENOENT') {
        const cfg = this.defaultConfig();
        await this.atomicWrite(cfg);
        return cfg;
      }
      throw new InternalServerErrorException('Não foi possível ler a configuração persistida.');
    }
    let parsed: any;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new InternalServerErrorException('Arquivo de configuração inválido. Corrija ou remova o arquivo para continuar.');
    }
    if (Array.isArray(parsed?.profiles)) {
      const loaded = {
        ...parsed,
        excludePasswordFromExport: parsed.excludePasswordFromExport !== false,
      } as AppConfig;
      loaded.categories = this.normalizeCategories(parsed.categories ?? {});
      loaded.favorites = Array.isArray(parsed.favorites) ? parsed.favorites.map(String) : [];
      loaded.preferences = this.normalizePreferences(parsed.preferences);
      loaded.activeProfileId = loaded.profiles.some(p => p?.id === parsed.activeProfileId)
        ? parsed.activeProfileId
        : (loaded.profiles[0]?.id ?? null);
      let containsPersistedPassword = false;
      for (const profile of loaded.profiles as Profile[]) {
        if (typeof profile?.password === 'string' && profile.password.length > 0) {
          this.passwords.set(profile.id, profile.password);
          containsPersistedPassword = true;
        }
      }
      if (containsPersistedPassword) await this.atomicWrite(loaded);
      return this.sanitizeConfig(loaded);
    }
    const normalized = this.normalizeLegacy(parsed);
    await this.atomicWrite(normalized);
    return this.sanitizeConfig(normalized);
  }

  private normalizeLegacy(input: any, base?: AppConfig): AppConfig {
    const connection = input?.connection ?? {};
    const cfg = base ?? {
      ...this.defaultConfig(),
      excludePasswordFromExport: input?.excludePasswordFromExport !== false,
      categories: this.normalizeCategories(input?.categories ?? {}),
      favorites: Array.isArray(input?.favorites) ? input.favorites.map(String) : [],
      preferences: this.normalizePreferences(input?.preferences),
    };
    cfg.categories = this.normalizeCategories(cfg.categories ?? {});
    if (connection.managementUrl || connection.username) {
      this.validateManagementUrl(String(connection.managementUrl ?? ''));
      cfg.profiles = [{
        id: 'rabbit-legacy',
        name: 'RabbitMQ',
        environment: 'development',
        connection: {
          managementUrl: String(connection.managementUrl ?? ''),
          username: String(connection.username ?? ''),
          vhost: String(connection.vhost ?? 'All'),
        },
      }];
      cfg.activeProfileId = 'rabbit-legacy';
    }
    return cfg;
  }

  private runExclusive<T>(task: () => Promise<T>): Promise<T> {
    const result = this.mutationQueue.then(task, task);
    this.mutationQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  private async atomicWrite(config: AppConfig) {
    const write = this.writeQueue.then(async () => {
      await mkdir(dirname(this.configPath), { recursive: true });
      const tmp = `${this.configPath}.${process.pid}.${randomUUID()}.tmp`;
      await writeFile(tmp, JSON.stringify(this.sanitizeConfig(config), null, 2), 'utf8');
      await rename(tmp, this.configPath);
    });
    this.writeQueue = write.then(() => undefined, () => undefined);
    await write;
  }
}
