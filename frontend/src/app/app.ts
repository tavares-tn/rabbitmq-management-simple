import { ChangeDetectorRef, Component, HostListener, OnDestroy, OnInit, signal, WritableSignal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Subject, takeUntil } from 'rxjs';
import { environment } from '../environments/environment';

type Queue = { name: string; vhost: string; messages?: number; messages_ready?: number; messages_unacknowledged?: number; consumers?: number };
type PayloadTokenType = 'key' | 'string' | 'number' | 'boolean' | 'null' | 'punctuation' | 'whitespace' | 'plain';
type PayloadToken = { type: PayloadTokenType; text: string };

function BufferPayload(payload: unknown) {
  const bytes = new TextEncoder().encode(String(payload ?? ''));
  let binary = '';
  bytes.forEach(byte => binary += String.fromCharCode(byte));
  return `base64:${btoa(binary)}`;
}

@Component({
  selector: 'app-root',
  imports: [CommonModule, FormsModule],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App implements OnInit, OnDestroy {
  title = 'rabbitmq-management-simple';
  api = environment.apiUrl;
  config: any = { profiles: [], activeProfileId: null, excludePasswordFromExport: true, categories: {}, favorites: [], preferences: { refreshIntervalSeconds: 10 } };
  selectedProfileId = '';
  isNewProfile = false;
  profileDraft: any = { name: '', environment: 'development', connection: { managementUrl: '', username: '', vhost: 'All' } };
  password = '';
  passwordSavedInConfig = false;
  showPassword = false;
  excludePasswordFromExport = true;
  connectionStatus: 'connected' | 'disconnected' | 'connecting' = 'disconnected';
  lastUpdate: string | null = null;
  private previouslyFocused: HTMLElement | null = null;
  queues = signal<Queue[]>([]);
  messages = signal<any[]>([]);
  selected = signal<Queue | null>(null);
  readonly resizeMin = 220;
  readonly resizeMax = 640;
  readonly resizeDefault = 320;
  sidebarWidth = signal(this.resizeDefault);
  queueTooltip: { text: string; x: number; y: number } | null = null;
  private resizing = false;
  private resizeStartX = 0;
  private resizeStartWidth = this.resizeDefault;
  private sidebarSaveTimer?: ReturnType<typeof setTimeout>;
  search = '';
  private statusValue = signal('');
  private errorValue = signal('');
  errorKind: 'info' | 'danger' = 'danger';
  get status() { return this.statusValue(); }
  set status(value: string) { this.setTimedStatus(this.statusValue, value); }
  get error() { return this.errorValue(); }
  set error(value: string) { this.setTimedStatus(this.errorValue, value); }
  showConfig = false;
  showDeveloper = false;
  connectionTab: 'connect' | 'insert' = 'connect';
  refreshLoading = false;
  messagesLoading = false;
  connectionLoading = false;
  saving = false;
  testLoading = false;
  successToast = '';
  actionMessage: any = null;
  actionType: 'remove' | 'move' | null = null;
  targetQueue = '';
  newGroupName = '';
  private successTimer?: ReturnType<typeof setTimeout>;
  private statusTimer?: ReturnType<typeof setTimeout>;
  private errorTimer?: ReturnType<typeof setTimeout>;
  private timer?: ReturnType<typeof setInterval>;
  private developerPreviouslyFocused: HTMLElement | null = null;
  private actionPreviouslyFocused: HTMLElement | null = null;
  private readonly destroy$ = new Subject<void>();
  private messagesRequestId = 0;
  private readonly countFormatter = new Intl.NumberFormat('pt-BR');

  constructor(private http: HttpClient, private cdr: ChangeDetectorRef) {}

  ngOnInit() {
    this.loadConfig();
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
    this.stopPolling();
    if (this.statusTimer) clearTimeout(this.statusTimer);
    if (this.errorTimer) clearTimeout(this.errorTimer);
    if (this.successTimer) clearTimeout(this.successTimer);
    if (this.sidebarSaveTimer) clearTimeout(this.sidebarSaveTimer);
  }

  private showError(message: string, kind: 'info' | 'danger' = 'danger') {
    this.errorKind = kind;
    this.error = message;
    this.cdr.markForCheck();
  }

  private setTimedStatus(target: WritableSignal<string>, value: string) {
    target.set(value);
    const timer = target === this.statusValue ? 'statusTimer' : 'errorTimer';
    if (timer === 'statusTimer') {
      if (this.statusTimer) clearTimeout(this.statusTimer);
      if (value) this.statusTimer = setTimeout(() => target.set(''), 5000);
    } else {
      if (this.errorTimer) clearTimeout(this.errorTimer);
      if (value) this.errorTimer = setTimeout(() => target.set(''), 5000);
    }
  }

  showSuccess(message: string) {
    this.successToast = message;
    this.cdr.markForCheck();
    if (this.successTimer) clearTimeout(this.successTimer);
    this.successTimer = setTimeout(() => {
      this.successToast = '';
      this.cdr.markForCheck();
    }, 5000);
  }

  private refreshDataAfterAction() {
    this.refresh();
    if (this.selected()) this.loadMessages();
  }

  private clampSidebarWidth(value: number) {
    if (!Number.isFinite(value)) return this.resizeDefault;
    return Math.min(this.resizeMax, Math.max(this.resizeMin, Math.round(value)));
  }

  showQueueTooltip(queue: Queue, event: MouseEvent | FocusEvent) {
    let x: number;
    let y: number;
    if (event instanceof MouseEvent) {
      x = event.clientX + 14;
      y = event.clientY + 18;
    } else {
      const target = event.currentTarget as HTMLElement | null;
      const rect = target?.getBoundingClientRect();
      x = (rect?.left ?? 0) + 12;
      y = (rect?.bottom ?? 0) + 8;
    }
    const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 800;
    const maxX = Math.max(8, viewportWidth - 332);
    const maxY = Math.max(8, viewportHeight - 64);
    this.queueTooltip = {
      text: `${queue.name} (${queue.vhost})`,
      x: Math.max(8, Math.min(x, maxX)),
      y: Math.max(8, Math.min(y, maxY)),
    };
  }

  hideQueueTooltip() {
    this.queueTooltip = null;
  }

  startResize(event: PointerEvent) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    this.hideQueueTooltip();
    this.resizing = true;
    this.resizeStartX = event.clientX;
    this.resizeStartWidth = this.sidebarWidth();
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
  }

  onResizeMove(event: PointerEvent) {
    if (!this.resizing) return;
    this.sidebarWidth.set(this.clampSidebarWidth(this.resizeStartWidth + event.clientX - this.resizeStartX));
  }

  endResize(event: PointerEvent) {
    if (!this.resizing) return;
    this.resizing = false;
    const target = event.currentTarget as HTMLElement;
    if (target.hasPointerCapture?.(event.pointerId)) target.releasePointerCapture(event.pointerId);
    this.persistSidebarWidth();
  }

  onResizeKeydown(event: KeyboardEvent) {
    let next: number | null = null;
    if (event.key === 'ArrowLeft') next = this.sidebarWidth() - 16;
    else if (event.key === 'ArrowRight') next = this.sidebarWidth() + 16;
    else if (event.key === 'Home') next = this.resizeMin;
    else if (event.key === 'End') next = this.resizeMax;
    if (next === null) return;
    event.preventDefault();
    this.sidebarWidth.set(this.clampSidebarWidth(next));
    this.persistSidebarWidth();
  }

  resetSidebarWidth() {
    this.sidebarWidth.set(this.resizeDefault);
    this.persistSidebarWidth();
  }

  private persistSidebarWidth() {
    const queueListWidth = this.sidebarWidth();
    this.config = {
      ...this.config,
      preferences: { ...(this.config?.preferences ?? {}), queueListWidth },
    };
    if (this.sidebarSaveTimer) clearTimeout(this.sidebarSaveTimer);
    this.sidebarSaveTimer = setTimeout(() => {
      this.sidebarSaveTimer = undefined;
      this.saveMetadata(true);
    }, 300);
  }

  get refreshIntervalSeconds() {
    const raw = Number(this.config?.preferences?.refreshIntervalSeconds);
    return Number.isFinite(raw) ? Math.min(300, Math.max(5, Math.round(raw))) : 10;
  }

  openDeveloper() {
    this.developerPreviouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.showDeveloper = true;
    setTimeout(() => document.querySelector<HTMLElement>('.developer-modal .developer-close')?.focus());
  }

  closeDeveloper() {
    this.showDeveloper = false;
    setTimeout(() => this.developerPreviouslyFocused?.focus());
  }

  startPolling() {
    this.stopPolling();
    if (!this.activeProfile()) return;
    this.timer = setInterval(() => this.refresh(), this.refreshIntervalSeconds * 1000);
  }

  stopPolling() {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  openConfig(tab: 'connect' | 'insert' = 'connect') {
    this.previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.connectionTab = tab;
    this.showConfig = true;
    setTimeout(() => document.querySelector<HTMLElement>('.connection-modal button, .connection-modal input, .connection-modal select')?.focus());
  }

  closeConfig() {
    if (this.connectionLoading || this.saving || this.testLoading) return;
    this.showConfig = false;
    this.cdr.markForCheck();
    setTimeout(() => this.previouslyFocused?.focus());
  }

  private trapFocus(modal: HTMLElement, event: KeyboardEvent, selector: string) {
    const focusable = Array.from(modal.querySelectorAll<HTMLElement>(selector));
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }

  @HostListener('document:keydown', ['$event'])
  handleKeydown(event: KeyboardEvent) {
    if (this.showDeveloper) {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.closeDeveloper();
        return;
      }
      if (event.key === 'Tab') {
        const modal = document.querySelector<HTMLElement>('.developer-modal');
        if (modal) this.trapFocus(modal, event, 'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])');
      }
      return;
    }
    if (this.actionMessage) {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.closeMessageAction();
        return;
      }
      if (event.key === 'Tab') {
        const modal = document.querySelector<HTMLElement>('.message-action-modal');
        if (modal) this.trapFocus(modal, event, 'button:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])');
      }
      return;
    }
    if (!this.showConfig) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      this.closeConfig();
      return;
    }
    if (event.key !== 'Tab') return;
    const modal = document.querySelector<HTMLElement>('.connection-modal');
    if (!modal) return;
    this.trapFocus(modal, event, 'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])');
  }

  activeProfile() {
    return (this.config.profiles ?? []).find((p: any) => p.id === this.config.activeProfileId);
  }

  togglePassword() { this.showPassword = !this.showPassword; }

  profileFormValid() {
    return Boolean(
      String(this.profileDraft?.name ?? '').trim() &&
      String(this.profileDraft?.connection?.managementUrl ?? '').trim() &&
      String(this.profileDraft?.connection?.username ?? '').trim() &&
      String(this.password ?? '').trim()
    );
  }

  setConnectionTab(tab: 'connect' | 'insert') {
    this.connectionTab = tab;
    if (tab === 'insert') this.newProfile();
  }

  loadConfig() {
    this.http.get<any>(`${this.api}/config`).pipe(takeUntil(this.destroy$)).subscribe({
      next: cfg => {
        this.config = cfg;
        this.excludePasswordFromExport = cfg.excludePasswordFromExport !== false;
        this.sidebarWidth.set(this.clampSidebarWidth(Number(cfg.preferences?.queueListWidth)));
        this.selectedProfileId = cfg.activeProfileId ?? cfg.profiles?.[0]?.id ?? '';
        this.syncDraftFromProfile();
        if (cfg.activeProfileId) {
          this.startPolling();
          this.refresh();
        }
        this.cdr.markForCheck();
      },
      error: () => this.showError('Backend não disponível.'),
    });
  }

  newProfile() {
    this.isNewProfile = true;
    this.selectedProfileId = '';
    this.profileDraft = { name: '', environment: 'development', connection: { managementUrl: '', username: '', vhost: 'All' } };
    this.password = '';
    this.passwordSavedInConfig = false;
    this.connectionTab = 'insert';
  }

  onProfileSelected() {
    this.isNewProfile = this.selectedProfileId === '__new';
    if (this.isNewProfile) { this.newProfile(); return; }
    this.syncDraftFromProfile();
  }

  syncDraftFromProfile() {
    const profile = (this.config.profiles ?? []).find((p: any) => p.id === this.selectedProfileId);
    this.isNewProfile = false;
    this.profileDraft = profile
      ? { id: profile.id, name: profile.name, environment: profile.environment ?? 'development', connection: { ...profile.connection } }
      : { name: '', environment: 'development', connection: { managementUrl: '', username: '', vhost: 'All' } };
    this.password = typeof profile?.password === 'string' ? profile.password : '';
    this.passwordSavedInConfig = Boolean(profile && typeof profile.password === 'string');
  }

  connectProfile() {
    if (!this.selectedProfileId) { this.showError('Selecione um RabbitMQ configurado.', 'info'); return; }
    this.connectionLoading = true;
    this.connectionStatus = 'connecting';
    this.http.post<any>(`${this.api}/profiles/${encodeURIComponent(this.selectedProfileId)}/connect`, { password: this.password }).pipe(takeUntil(this.destroy$)).subscribe({
      next: cfg => {
        this.config = cfg;
        this.connectionStatus = 'connected';
        this.status = 'Conectado ao perfil selecionado.';
        this.error = '';
        this.connectionLoading = false;
        this.closeConfig();
        this.startPolling();
        this.refresh();
        this.cdr.markForCheck();
      },
      error: err => {
        this.stopPolling();
        this.connectionStatus = 'disconnected';
        this.showError(err.error?.message ?? 'Falha ao conectar ao perfil.');
        this.connectionLoading = false;
        this.closeConfig();
      },
    });
  }

  refresh() {
    if (!this.activeProfile() || this.refreshLoading) {
      if (!this.activeProfile()) this.refreshLoading = false;
      return;
    }
    this.refreshLoading = true;
    this.http.get<Queue[]>(`${this.api}/queues`).pipe(takeUntil(this.destroy$)).subscribe({
      next: queues => {
        const list = Array.from(queues ?? []);
        this.queues.set(list);
        const current = this.selected();
        if (current) {
          const updated = list.find(queue => queue.name === current.name && queue.vhost === current.vhost);
          if (updated) this.selected.set(updated);
        }
        this.error = '';
        this.connectionStatus = 'connected';
        this.lastUpdate = new Date().toLocaleTimeString('pt-BR', { hour12: false });
        this.refreshLoading = false;
        this.cdr.markForCheck();
      },
      error: err => {
        this.connectionStatus = 'disconnected';
        this.showError(err.error?.message ?? 'Falha ao consultar filas.');
        this.refreshLoading = false;
        this.cdr.markForCheck();
      },
    });
  }

  testConnection() {
    this.testLoading = true;
    const profile = this.isNewProfile ? this.profileDraft : { ...this.profileDraft, id: this.selectedProfileId };
    this.http.post<any>(`${this.api}/config/test`, { profile, password: this.password }).pipe(takeUntil(this.destroy$)).subscribe({
      next: r => {
        this.status = `Conectado como ${r.identity?.name ?? r.identity?.user ?? 'usuário'}`;
        this.error = '';
        this.testLoading = false;
        this.closeConfig();
      },
      error: err => {
        this.showError(err.error?.message ?? 'Teste falhou.');
        this.status = '';
        this.testLoading = false;
        this.closeConfig();
      },
    });
  }

  saveConfig() {
    this.saving = true;
    const body = {
      ...this.profileDraft,
      id: this.isNewProfile ? undefined : this.selectedProfileId,
      password: this.password,
      excludePasswordFromExport: this.excludePasswordFromExport,
    };
    this.http.post<any>(`${this.api}/profiles`, body).pipe(takeUntil(this.destroy$)).subscribe({
      next: cfg => {
        this.config = cfg;
        this.selectedProfileId = cfg.activeProfileId;
        this.syncDraftFromProfile();
        this.stopPolling();
        this.connectionStatus = 'disconnected';
        this.queues.set([]);
        this.selected.set(null);
        this.messages.set([]);
        this.lastUpdate = null;
        this.status = '';
        this.error = '';
        this.saving = false;
        this.closeConfig();
        this.showSuccess('Perfil salvo com sucesso.');
        this.cdr.markForCheck();
      },
      error: err => {
        this.showError(err.error?.message ?? 'Falha ao salvar.');
        this.status = '';
        this.saving = false;
        this.closeConfig();
      },
    });
  }

  clearConnection() {
    if (!this.selectedProfileId || !window.confirm('Remover o perfil selecionado e sua senha da sessão?')) return;
    this.http.delete<any>(`${this.api}/config?id=${encodeURIComponent(this.selectedProfileId)}`).pipe(takeUntil(this.destroy$)).subscribe({
      next: cfg => {
        this.config = cfg;
        this.password = '';
        this.selectedProfileId = cfg.activeProfileId ?? '';
        this.syncDraftFromProfile();
        this.stopPolling();
        this.connectionStatus = 'disconnected';
        this.queues.set([]);
        this.selected.set(null);
        this.messages.set([]);
        this.refreshLoading = false;
        this.messagesLoading = false;
        this.lastUpdate = null;
        this.status = 'Perfil removido.';
        this.error = '';
        this.closeConfig();
        this.cdr.markForCheck();
      },
      error: err => {
        this.showError(err.error?.message ?? 'Falha ao remover perfil.');
        this.status = '';
        this.closeConfig();
      },
    });
  }

  hasConnectionData() {
    const connection = this.profileDraft?.connection ?? {};
    return Boolean(
      String(connection.managementUrl ?? '').trim() ||
      String(connection.username ?? '').trim() ||
      String(connection.vhost ?? '').trim() ||
      String(this.profileDraft?.name ?? '').trim() ||
      this.password,
    );
  }

  selectQueue(queue: Queue) {
    this.selected.set(queue);
    this.messages.set([]);
    this.loadMessages();
  }

  loadMessages() {
    const queue = this.selected();
    if (!queue) return;
    const requestId = ++this.messagesRequestId;
    this.messagesLoading = true;
    this.http.post<any[]>(`${this.api}/queues/messages`, { vhost: queue.vhost, name: queue.name, limit: 50 }).pipe(takeUntil(this.destroy$)).subscribe({
      next: messages => {
        if (requestId !== this.messagesRequestId) return;
        this.messages.set(Array.isArray(messages) ? messages : []);
        this.error = '';
        this.messagesLoading = false;
        this.cdr.markForCheck();
      },
      error: err => {
        if (requestId !== this.messagesRequestId) return;
        this.showError(err.error?.message ?? 'Falha ao consultar mensagens.');
        this.messagesLoading = false;
        this.cdr.markForCheck();
      },
    });
  }

  toggleFavorite(queue: Queue) {
    const key = this.favoriteKey(queue);
    const favorites = this.config.favorites ?? [];
    this.config.favorites = favorites.includes(key) ? favorites.filter((v: string) => v !== key) : [...favorites, key];
    this.saveMetadata();
  }

  openMessageAction(message: any, action: 'remove' | 'move', event?: Event) {
    event?.preventDefault();
    event?.stopPropagation();
    this.actionPreviouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.actionMessage = message;
    this.actionType = action;
    this.targetQueue = '';
    setTimeout(() => {
      const modal = document.querySelector<HTMLElement>('.message-action-modal');
      const target = modal?.querySelector<HTMLElement>(action === 'move' ? 'select' : '.message-action-modal-buttons button:last-child');
      target?.focus();
    });
  }

  closeMessageAction() {
    this.actionMessage = null;
    this.actionType = null;
    this.targetQueue = '';
    this.cdr.markForCheck();
    setTimeout(() => this.actionPreviouslyFocused?.focus());
  }

  confirmMessageAction() {
    const message = this.actionMessage;
    if (!message || !this.selected()) return;
    const queue = this.selected()!;
    const action = this.actionType;
    const encodedPayload = message.payload_encoding === 'base64'
      ? `base64:${message.payload}`
      : BufferPayload(message.payload);
    const body = { vhost: queue.vhost, name: queue.name, payload: encodedPayload, targetQueue: this.actionType === 'move' ? this.targetQueue.trim() : undefined };
    if (this.actionType === 'move' && !body.targetQueue) {
      this.showError('Informe o nome da fila de destino.');
      return;
    }
    const request = this.actionType === 'move'
      ? this.http.post(`${this.api}/messages/move`, body)
      : this.http.delete(`${this.api}/messages`, { body });
    request.pipe(takeUntil(this.destroy$)).subscribe({
      next: () => {
        this.closeMessageAction();
        this.refreshDataAfterAction();
        this.status = action === 'move' ? 'Mensagem movida.' : 'Mensagem removida.';
      },
      error: err => this.showError(err.error?.message ?? 'Não foi possível executar a ação.'),
    });
  }

  favoriteKey(queue: Queue) { return this.queueGroupKey(queue); }

  isFavorite(queue: Queue) { return (this.config.favorites ?? []).includes(this.favoriteKey(queue)); }

  saveMetadata(silent = false) {
    this.http.put(`${this.api}/config`, { config: this.config }).pipe(takeUntil(this.destroy$)).subscribe({
      next: () => {
        if (!silent) {
          this.status = 'Alteração salva.';
          if (this.timer) this.startPolling();
        }
      },
      error: err => {
        if (!silent) this.showError(err.error?.message ?? 'Falha ao salvar.');
      },
    });
  }

  filteredQueues() {
    const term = this.search.toLowerCase();
    const filtered = this.queues().filter(q => !term || q.name.toLowerCase().includes(term) || q.vhost.toLowerCase().includes(term));
    return filtered.sort((a, b) => Number(this.isFavorite(b)) - Number(this.isFavorite(a)));
  }

  categoryNames() { return Object.keys(this.config.categories ?? {}).filter(name => name.trim()); }

  private normalizedName(value: string) {
    return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }

  createCategory() {
    const name = this.newGroupName.trim();
    if (!name) { this.showError('O nome do grupo é obrigatório.'); return; }
    if (name.length > 80) { this.showError('O nome do grupo deve ter no máximo 80 caracteres.'); return; }
    if (this.categoryNames().some(existing => this.normalizedName(existing) === this.normalizedName(name))) {
      this.showError('Já existe um grupo com esse nome.');
      return;
    }
    this.config.categories = { ...(this.config.categories ?? {}), [name]: [] };
    this.newGroupName = '';
    this.saveMetadata();
  }

  deleteCategory(name: string) {
    if (!window.confirm(`Excluir o grupo "${name}"? As filas não serão excluídas.`)) return;
    const categories = { ...(this.config.categories ?? {}) };
    delete categories[name];
    this.config.categories = categories;
    this.saveMetadata();
  }

  queueGroupKey(queue: Queue) {
    return `${this.config.activeProfileId ?? ''}|${queue.vhost}/${queue.name}`;
  }

  queueCategory(queue: Queue) {
    return this.categoryNames().find(name => (this.config.categories?.[name] ?? []).includes(this.queueGroupKey(queue)));
  }

  assignQueueToCategory(queue: Queue, event: Event) {
    const target = event.target as HTMLSelectElement;
    const selectedName = target.value;
    const key = this.queueGroupKey(queue);
    const categories = { ...(this.config.categories ?? {}) };
    for (const name of Object.keys(categories)) {
      categories[name] = (categories[name] ?? []).filter((item: string) => item !== key);
    }
    if (selectedName) categories[selectedName] = [...(categories[selectedName] ?? []), key];
    this.config.categories = categories;
    this.saveMetadata();
  }

  filteredQueuesInCategory(name: string) {
    return this.filteredQueues().filter(queue => this.queueCategory(queue) === name);
  }

  ungroupedQueues() {
    return this.filteredQueues().filter(queue => !this.queueCategory(queue));
  }

  exportConfig() {
    const includePassword = !this.excludePasswordFromExport;
    this.http.get(`${this.api}/config/export?includePassword=${includePassword}`, { responseType: 'blob' }).pipe(takeUntil(this.destroy$)).subscribe({
      next: blob => {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'rabbitmq-management-simple.json';
        link.click();
        URL.revokeObjectURL(url);
      },
      error: err => this.showError(err.error?.message ?? 'Falha ao exportar configuração.'),
    });
  }

  importFile(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    file.text().then(text => {
      try {
        const json = JSON.parse(text);
        this.http.post(`${this.api}/config/import`, json).pipe(takeUntil(this.destroy$)).subscribe({
          next: () => { this.loadConfig(); this.status = 'Configuração importada.'; },
          error: err => this.showError(err.error?.message ?? 'Importação inválida.'),
        });
      } catch { this.showError('Arquivo JSON inválido.'); }
    }).finally(() => { input.value = ''; });
  }

  private rawPayload(message: any) {
    if (typeof message?.payload === 'string') return message.payload;
    return JSON.stringify(message?.payload ?? message, null, 2);
  }

  private formattedPayload(message: any): { text: string; isJson: boolean } {
    const raw = this.rawPayload(message);
    if (typeof message?.payload === 'string') {
      try {
        return { text: JSON.stringify(JSON.parse(raw), null, 2), isJson: true };
      } catch {
        return { text: raw, isJson: false };
      }
    }
    return { text: raw, isJson: true };
  }

  payload(message: any) {
    return this.formattedPayload(message).text;
  }

  payloadTokens(message: any): PayloadToken[] {
    const formatted = this.formattedPayload(message);
    if (!formatted.isJson) return [{ type: 'plain', text: formatted.text }];
    return this.tokenizeJson(formatted.text);
  }

  private tokenizeJson(text: string): PayloadToken[] {
    const tokens: PayloadToken[] = [];
    let index = 0;
    while (index < text.length) {
      const char = text[index];
      if (char === '"') {
        let end = index + 1;
        while (end < text.length) {
          if (text[end] === '\\') { end += 2; continue; }
          if (text[end] === '"') { end += 1; break; }
          end += 1;
        }
        let next = end;
        while (next < text.length && /\s/.test(text[next])) next += 1;
        tokens.push({ type: text[next] === ':' ? 'key' : 'string', text: text.slice(index, end) });
        index = end;
        continue;
      }
      if (char === '-' || (char >= '0' && char <= '9')) {
        let end = index + 1;
        while (end < text.length && /[0-9eE.+-]/.test(text[end])) end += 1;
        tokens.push({ type: 'number', text: text.slice(index, end) });
        index = end;
        continue;
      }
      if (text.startsWith('true', index) || text.startsWith('false', index)) {
        const word = text.startsWith('true', index) ? 'true' : 'false';
        tokens.push({ type: 'boolean', text: word });
        index += word.length;
        continue;
      }
      if (text.startsWith('null', index)) {
        tokens.push({ type: 'null', text: 'null' });
        index += 4;
        continue;
      }
      if (/\s/.test(char)) {
        let end = index + 1;
        while (end < text.length && /\s/.test(text[end])) end += 1;
        tokens.push({ type: 'whitespace', text: text.slice(index, end) });
        index = end;
        continue;
      }
      tokens.push({ type: 'punctuation', text: char });
      index += 1;
    }
    return tokens;
  }

  formatNumber(value: number | null | undefined) {
    const numeric = Number(value);
    return this.countFormatter.format(Number.isFinite(numeric) ? numeric : 0);
  }

  queueCountLabel(count: number) {
    return `${count} ${count === 1 ? 'fila' : 'filas'}`;
  }

  messageTitle(message: any, index: number) {
    return message?.properties?.message_id || `Mensagem #${index + 1}`;
  }

  messageKind(message: any): 'JSON' | 'TEXTO' {
    try {
      JSON.parse(this.payload(message));
      return 'JSON';
    } catch {
      return 'TEXTO';
    }
  }

  messageSize(message: any) {
    const raw = message?.payload_bytes;
    if (raw !== null && raw !== undefined && Number.isFinite(Number(raw)) && Number(raw) >= 0) {
      return Number(raw);
    }
    return new TextEncoder().encode(this.rawPayload(message)).length;
  }

  messagesSummary() {
    return `Exibindo ${this.messages().length} de ${this.formatNumber(this.selected()?.messages ?? 0)} · amostra`;
  }

  headerEntries(message: any) {
    return this.entriesOf(message?.properties?.headers);
  }

  propertyEntries(message: any) {
    const properties = message?.properties;
    if (!properties || typeof properties !== 'object' || Array.isArray(properties)) return [];
    const { headers, ...rest } = properties as Record<string, unknown>;
    return this.entriesOf(rest);
  }

  private entriesOf(value: unknown) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
    return Object.entries(value as Record<string, unknown>).map(([key, val]) => ({
      key,
      value: this.displayValue(val),
    }));
  }

  private displayValue(value: unknown) {
    if (value === null) return 'null';
    if (value === undefined) return '';
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }

  copyPayload(message: any) {
    const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
    if (!clipboard?.writeText) {
      this.showError('Não foi possível copiar o payload.');
      return;
    }
    clipboard.writeText(this.rawPayload(message))
      .then(() => this.showSuccess('Payload copiado.'))
      .catch(() => this.showError('Não foi possível copiar o payload.'));
  }
}
