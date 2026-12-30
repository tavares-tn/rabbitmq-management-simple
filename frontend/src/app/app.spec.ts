import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { App } from './app';

const emptyConfig = {
  profiles: [],
  activeProfileId: null,
  excludePasswordFromExport: true,
  categories: {},
  favorites: [],
  preferences: { refreshIntervalSeconds: 10 },
};

describe('App', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    httpMock.expectOne('http://localhost:3000/api/config').flush(emptyConfig);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('should render the brand and the empty connection state', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    httpMock.expectOne('http://localhost:3000/api/config').flush(emptyConfig);
    await fixture.whenStable();
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.brand strong')?.textContent).toContain('RabbitMQ Management Simple');
    expect(compiled.querySelector('.brand-mark')).toBeTruthy();
    expect(compiled.textContent).toContain('Nenhuma conexão ativa');
  });

  it('should update the view after asynchronous config and queue responses', async () => {
    const config = {
      ...emptyConfig,
      profiles: [{
        id: 'profile-1',
        name: 'Local Dev',
        environment: 'development',
        connection: { managementUrl: 'http://localhost:15672', username: 'guest', vhost: 'All' },
      }],
      activeProfileId: 'profile-1',
    };
    const fixture = TestBed.createComponent(App);
    fixture.autoDetectChanges();
    httpMock.expectOne('http://localhost:3000/api/config').flush(config);
    httpMock.expectOne('http://localhost:3000/api/queues').flush([
      { name: 'pedidos.processamento', vhost: '/', messages: 120, messages_ready: 100, messages_unacknowledged: 20, consumers: 3 },
    ]);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.connection-name')?.textContent).toContain('Local Dev');
    expect(compiled.querySelectorAll('.queue')).toHaveLength(1);
    expect(compiled.querySelector('.stat')).toBeNull();
    fixture.destroy();
  });

  it('should render queue metrics and redesigned message cards', async () => {
    const config = {
      ...emptyConfig,
      profiles: [{
        id: 'profile-1',
        name: 'Local Dev',
        environment: 'development',
        connection: { managementUrl: 'http://localhost:15672', username: 'guest', vhost: 'All' },
      }],
      activeProfileId: 'profile-1',
      categories: { Pedidos: ['profile-1|//pedidos.processamento'] },
    };
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    httpMock.expectOne('http://localhost:3000/api/config').flush(config);
    httpMock.expectOne('http://localhost:3000/api/queues').flush([
      { name: 'pedidos.processamento', vhost: '/', messages: 120, messages_ready: 100, messages_unacknowledged: 20, consumers: 3 },
    ]);
    await fixture.whenStable();
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.textContent).toContain('Local Dev');
    expect(compiled.querySelector('.group-label')?.textContent).toContain('Pedidos');

    compiled.querySelector<HTMLButtonElement>('.queue-main')!.click();
    httpMock.expectOne('http://localhost:3000/api/queues/messages').flush([
      {
        payload: '{"pedidoId":"PED-1","valor":10}',
        payload_bytes: 33,
        properties: {
          message_id: 'msg-1',
          headers: { 'x-retry': 0, source: 'api' },
          delivery_mode: 2,
          priority: 5,
        },
      },
    ]);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(compiled.querySelector('.breadcrumb')?.textContent).toContain('Pedidos');
    expect(compiled.querySelector<HTMLSelectElement>('.queue-category select')?.value).toBe('Pedidos');
    expect(compiled.querySelectorAll('.stat')).toHaveLength(3);
    expect(compiled.querySelector('.stat')?.textContent).toContain('Mensagens prontas');
    expect(compiled.textContent).toContain('100');
    expect(compiled.textContent).toContain('20');
    expect(compiled.textContent).toContain('Consumidores');
    expect(compiled.textContent).toContain('3');
    expect(compiled.querySelector('.message-card .message-id')?.textContent).toContain('msg-1');
    expect(compiled.querySelector('.message-card .kind')?.textContent).toContain('JSON');
    const payloadBlock = compiled.querySelector('.message-card .json-block');
    expect(payloadBlock?.textContent).toContain('"pedidoId": "PED-1",');
    expect(payloadBlock?.textContent).toContain('\n  ');
    expect(payloadBlock?.querySelector('.tok-key')?.textContent).toBe('"pedidoId"');
    expect(payloadBlock?.querySelector('.tok-string')?.textContent).toBe('"PED-1"');
    expect(payloadBlock?.querySelector('.tok-number')?.textContent).toBe('10');
    const actionButtons = compiled.querySelectorAll<HTMLButtonElement>('.message-card .message-actions button');
    expect(actionButtons[0].getAttribute('title')).toBe('Mover para outra fila');
    expect(actionButtons[1].getAttribute('title')).toBe('Remover');
    expect(compiled.querySelector('.message-card .chips')?.textContent).toContain('x-retry');
    fixture.destroy();
  });

  it('should format JSON payloads and generate syntax highlighting tokens', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    httpMock.expectOne('http://localhost:3000/api/config').flush(emptyConfig);
    const app = fixture.componentInstance;

    expect(app.payload({ payload: '{"pedidoId":"PED-1","valor":10}' }))
      .toBe('{\n  "pedidoId": "PED-1",\n  "valor": 10\n}');
    expect(app.payload({ payload: 'texto simples' })).toBe('texto simples');

    const raw = '{"pedidoId":"PED-1","valor":10,"ok":true,"nada":null}';
    const formatted = app.payload({ payload: raw });
    const tokens = app.payloadTokens({ payload: raw });
    expect(tokens.map(token => token.text).join('')).toBe(formatted);
    expect(tokens.find(token => token.text === '"pedidoId"')?.type).toBe('key');
    expect(tokens.find(token => token.text === '"PED-1"')?.type).toBe('string');
    expect(tokens.find(token => token.text === '10')?.type).toBe('number');
    expect(tokens.find(token => token.text === 'true')?.type).toBe('boolean');
    expect(tokens.find(token => token.text === 'null')?.type).toBe('null');
    expect(app.payloadTokens({ payload: 'texto simples' })).toEqual([{ type: 'plain', text: 'texto simples' }]);
    fixture.destroy();
  });

  it('should format counts and describe message payload metadata', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    httpMock.expectOne('http://localhost:3000/api/config').flush(emptyConfig);
    const app = fixture.componentInstance;

    expect(app.formatNumber(1296)).toBe('1.296');
    expect(app.queueCountLabel(1)).toBe('1 fila');
    expect(app.queueCountLabel(4)).toBe('4 filas');
    expect(app.messageKind({ payload: '{"ok":true}' })).toBe('JSON');
    expect(app.messageKind({ payload: 'texto simples' })).toBe('TEXTO');
    expect(app.headerEntries({ properties: { headers: { 'x-retry': 0, source: 'api' } } }))
      .toEqual([{ key: 'x-retry', value: '0' }, { key: 'source', value: 'api' }]);
    expect(app.propertyEntries({ properties: { headers: { ignored: true }, delivery_mode: 2, nested: { a: 1 } } }))
      .toEqual([{ key: 'delivery_mode', value: '2' }, { key: 'nested', value: '{"a":1}' }]);
  });

  it('should copy the message payload and report success', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    httpMock.expectOne('http://localhost:3000/api/config').flush(emptyConfig);
    const app = fixture.componentInstance;

    app.copyPayload({ payload: '{"pedidoId":"PED-1"}' });
    await Promise.resolve();
    await Promise.resolve();

    expect(writeText).toHaveBeenCalledWith('{"pedidoId":"PED-1"}');
    expect(app.successToast).toBe('Payload copiado.');
  });
});
