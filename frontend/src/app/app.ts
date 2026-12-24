import { Component, HostListener, OnDestroy, OnInit, signal, WritableSignal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';

type Queue = { name: string; vhost: string; messages?: number; messages_ready?: number; messages_unacknowledged?: number };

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
  api = 'http://localhost:3000/api';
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
  search = '';
  private statusValue = signal('');
  private errorValue = signal('');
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

  constructor(private http: HttpClient) {}

  ngOnInit() {
    this.loadConfig();
  }

  ngOnDestroy() {
    this.stopPolling();
    if (this.statusTimer) clearTimeout(this.statusTimer);
    if (this.errorTimer) clearTimeout(this.errorTimer);
    if (this.successTimer) clearTimeout(this.successTimer);
  }

  private setTimedStatus(target: WritableSignal<string>, value: string) {
    target.set(value);
    const timer = target === this.statusValue ? 'statusTimer' : 'errorTimer';
    if (timer === 'statusTimer') {
      if (this.statusTimer) clearTimeout(this.statusTimer);
      if (value) this.statusTimer = setTimeout(() => {
        target.set('');
        this.refreshDataAfterAction();
      }, 5000);
    } else {
      if (this.errorTimer) clearTimeout(this.errorTimer);
      if (value) this.errorTimer = setTimeout(() => target.set(''), 5000);
    }
  }

  showSuccess(message: string) {
    this.successToast = message;
    if (this.successTimer) clearTimeout(this.successTimer);
    this.successTimer = setTimeout(() => {
      this.successToast = '';
      this.refreshDataAfterAction();
    }, 5000);
  }

  private refreshDataAfterAction() {
    this.refresh();
    if (this.selected()) this.loadMessages();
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
    if (this.connectionStatus !== 'connected') return;
    this.timer = setInterval(() => {
      this.refresh();
      if (this.selected()) this.loadMessages();
    }, 10000);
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
    if (this.connectionLoading) return;
    this.showConfig = false;
    setTimeout(() => this.previouslyFocused?.focus());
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
        if (!modal) return;
        const focusable = Array.from(modal.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'));
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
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
    const focusable = Array.from(modal.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'));
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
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
    this.http.get<any>(`${this.api}/config`).subscribe({
      next: cfg => {
        this.config = cfg;
        this.excludePasswordFromExport = cfg.excludePasswordFromExport !== false;
        this.selectedProfileId = cfg.activeProfileId ?? cfg.profiles?.[0]?.id ?? '';
        this.syncDraftFromProfile();
        if (cfg.activeProfileId && this.connectionStatus === 'connected') this.startPolling();
      },
      error: () => this.error = 'Backend não disponível.',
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
    if (!this.selectedProfileId) { this.error = 'Selecione um RabbitMQ configurado.'; return; }
    this.connectionLoading = true;
    this.connectionStatus = 'connecting';
    this.http.post<any>(`${this.api}/profiles/${encodeURIComponent(this.selectedProfileId)}/connect`, { password: this.password }).subscribe({
      next: cfg => { this.config = cfg; this.connectionStatus = 'connected'; this.status = 'Conectado ao perfil selecionado.'; this.error = ''; this.connectionLoading = false; this.closeConfig(); this.refresh(); this.startPolling(); },
      error: err => { this.stopPolling(); this.connectionStatus = 'disconnected'; this.error = err.error?.message ?? 'Falha ao conectar ao perfil.'; this.connectionLoading = false; this.closeConfig(); },
    });
  }

  refresh() {
    if (!this.activeProfile() || this.connectionStatus !== 'connected') {
      this.refreshLoading = false;
      return;
    }
    this.refreshLoading = true;
    this.http.get<Queue[]>(`${this.api}/queues`).subscribe({
      next: queues => { this.queues.set(Array.from(queues ?? [])); this.error = ''; this.connectionStatus = (this.config.activeProfileId ? 'connected' : 'disconnected'); this.lastUpdate = new Date().toLocaleTimeString('pt-BR', { hour12: false }); this.refreshLoading = false; },
      error: err => { this.stopPolling(); this.connectionStatus = 'disconnected'; this.error = err.error?.message ?? 'Falha ao consultar filas.'; this.refreshLoading = false; },
    });
  }

  testConnection() {
    this.testLoading = true;
    const profile = this.isNewProfile ? this.profileDraft : { ...this.profileDraft, id: this.selectedProfileId };
    this.http.post<any>(`${this.api}/config/test`, { profile, password: this.password }).subscribe({
      next: r => { this.status = `Conectado como ${r.identity?.name ?? r.identity?.user ?? 'usuário'}`; this.error = ''; this.testLoading = false; this.closeConfig(); },
      error: err => { this.error = err.error?.message ?? 'Teste falhou.'; this.status = ''; this.testLoading = false; this.closeConfig(); },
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
    this.http.post<any>(`${this.api}/profiles`, body).subscribe({
      next: cfg => { this.config = cfg; this.selectedProfileId = cfg.activeProfileId; this.syncDraftFromProfile(); this.status = ''; this.error = ''; this.saving = false; this.closeConfig(); this.showSuccess('Perfil salvo com sucesso.'); },
      error: err => { this.error = err.error?.message ?? 'Falha ao salvar.'; this.status = ''; this.saving = false; this.closeConfig(); },
    });
  }

  clearConnection() {
    if (!this.selectedProfileId || !window.confirm('Remover o perfil selecionado e sua senha da sessão?')) return;
    this.http.delete<any>(`${this.api}/config?id=${encodeURIComponent(this.selectedProfileId)}`).subscribe({
      next: cfg => {
        this.config = cfg;
        this.password = '';
        this.selectedProfileId = cfg.activeProfileId ?? '';
        this.syncDraftFromProfile();
        this.stopPolling();
        this.connectionStatus = 'disconnected';
        this.queues.set([]);
        this.lastUpdate = null;
        this.status = 'Perfil removido.';
        this.error = '';
        this.closeConfig();
      },
      error: err => { this.error = err.error?.message ?? 'Falha ao remover perfil.'; this.status = ''; this.closeConfig(); },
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
    this.messagesLoading = true;
    this.http.post<any[]>(`${this.api}/queues/messages`, { vhost: queue.vhost, name: queue.name, limit: 50 }).subscribe({
      next: messages => { this.messages.set(messages); this.error = ''; this.messagesLoading = false; },
      error: err => { this.error = err.error?.message ?? 'Falha ao consultar mensagens.'; this.messagesLoading = false; },
    });
  }

  toggleFavorite(queue: Queue) {
    const key = this.favoriteKey(queue);
    const favorites = this.config.favorites ?? [];
    this.config.favorites = favorites.includes(key) ? favorites.filter((v: string) => v !== key) : [...favorites, key];
    this.saveMetadata();
  }

  openMessageAction(message: any, action: 'remove' | 'move') {
    this.actionMessage = message;
    this.actionType = action;
    this.targetQueue = '';
  }

  closeMessageAction() {
    this.actionMessage = null;
    this.actionType = null;
    this.targetQueue = '';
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
      this.error = 'Informe o nome da fila de destino.';
      return;
    }
    const request = this.actionType === 'move'
      ? this.http.post(`${this.api}/messages/move`, body)
      : this.http.delete(`${this.api}/messages/${encodeURIComponent(message.message_id || 'message')}`, { body });
    request.subscribe({
      next: () => {
        this.closeMessageAction();
        this.refreshDataAfterAction();
        this.status = action === 'move' ? 'Mensagem movida.' : 'Mensagem removida.';
      },
      error: err => { this.error = err.error?.message ?? 'Não foi possível executar a ação.'; },
    });
  }

  favoriteKey(queue: Queue) { return `${queue.vhost}/${queue.name}`; }

  isFavorite(queue: Queue) { return (this.config.favorites ?? []).includes(this.favoriteKey(queue)); }

  saveMetadata() {
    this.http.put(`${this.api}/config`, { config: this.config }).subscribe({
      next: () => this.status = 'Alteração salva.',
      error: err => this.error = err.error?.message ?? 'Falha ao salvar.',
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
    if (!name) { this.error = 'O nome do grupo é obrigatório.'; return; }
    if (name.length > 80) { this.error = 'O nome do grupo deve ter no máximo 80 caracteres.'; return; }
    if (this.categoryNames().some(existing => this.normalizedName(existing) === this.normalizedName(name))) {
      this.error = 'Já existe um grupo com esse nome.';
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
    this.http.get(`${this.api}/config/export`, { responseType: 'blob' }).subscribe({
      next: blob => {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'rabbitmq-management-simple.json';
        link.click();
        URL.revokeObjectURL(url);
      },
      error: err => this.error = err.error?.message ?? 'Falha ao exportar configuração.',
    });
  }

  importFile(event: Event) {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    file.text().then(text => {
      try {
        const json = JSON.parse(text);
        this.http.post(`${this.api}/config/import`, json).subscribe({
          next: () => { this.loadConfig(); this.status = 'Configuração importada.'; },
          error: err => this.error = err.error?.message ?? 'Importação inválida.',
        });
      } catch { this.error = 'Arquivo JSON inválido.'; }
    });
  }

  payload(message: any) {
    if (typeof message?.payload === 'string') return message.payload;
    return JSON.stringify(message?.payload ?? message, null, 2);
  }
}
