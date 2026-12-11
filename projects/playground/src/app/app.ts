import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';

import {
  ChatAttachment,
  ChatMessage,
  ChatNotification,
  Conversation,
  createChat,
  createNotificationFeed,
} from '@mosaicoo/chat/core';
import {
  bindDesktopNotifications,
  desktopNotificationsSupported,
  MosChatConversationPanel,
  MosChatNotificationBell,
  MosChatScreen,
  requestDesktopPermission,
  WorkspaceLayout,
} from '@mosaicoo/chat/ui';
import {
  bindAdapter,
  bindTransport,
  ChatDataAdapter,
  ChatTransport,
  loadHistory,
  MemoryChatAdapter,
  RestChatAdapter,
  WsChatTransport,
} from '@mosaicoo/chat/adapters';

import { BroadcastChatTransport } from './broadcast-transport';
import { DemoAssistant } from './demo-assistant';
import { OllamaAssistant, resolveOllamaBaseUrl } from './ollama-assistant';

/** Usuário "logado" da demo — `?user=rafael` na 2ª janela loga o outro
 * lado (tempo real entre janelas do mesmo navegador). */
const ME =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('user') === 'rafael'
    ? 'u-rafael'
    : 'u-lucas';

const NAMES: Record<string, string> = {
  'u-lucas': 'Lucas Andrade',
  'u-rafael': 'Rafael Moreira',
  'u-beatriz': 'Beatriz Nunes (Coordenadora)',
  'u-ai': 'Assistente Mosaicoo',
};

const CONVERSATIONS: Conversation[] = [
  {
    id: 'c-produto',
    kind: 'channel',
    title: 'Grupo · Central de Conversas',
    participants: [
      { id: 'u-lucas', name: NAMES['u-lucas'], role: 'owner', presence: 'online' },
      { id: 'u-rafael', name: NAMES['u-rafael'], role: 'member', presence: 'online' },
      { id: 'u-beatriz', name: NAMES['u-beatriz'], role: 'admin', presence: 'away' },
    ],
  },
  {
    id: 'dm-rafael',
    kind: 'dm',
    participants: [
      { id: 'u-lucas', name: NAMES['u-lucas'], presence: 'online' },
      { id: 'u-rafael', name: NAMES['u-rafael'], presence: 'online' },
    ],
    unreadCount: 1,
  },
  {
    id: 'avisos',
    kind: 'channel',
    title: 'Avisos da Coordenação',
    broadcast: true,
    participants: [
      { id: 'u-lucas', name: NAMES['u-lucas'], role: 'member' },
      { id: 'u-rafael', name: NAMES['u-rafael'], role: 'member' },
      { id: 'u-beatriz', name: NAMES['u-beatriz'], role: 'owner' },
    ],
  },
  {
    id: 'ai-assistente',
    kind: 'ai',
    title: 'Assistente Mosaicoo',
    participants: [
      { id: 'u-lucas', name: NAMES['u-lucas'] },
      { id: 'u-rafael', name: NAMES['u-rafael'] },
      { id: 'u-ai', name: NAMES['u-ai'], presence: 'online' },
    ],
  },
  {
    /** Grupo de setor: alvo dos disparos feitos por telas OPERACIONAIS. */
    id: 'fin-operacoes',
    kind: 'channel',
    title: 'Financeiro · Operações',
    participants: [
      { id: 'u-lucas', name: NAMES['u-lucas'], role: 'admin' },
      { id: 'u-beatriz', name: NAMES['u-beatriz'], role: 'owner' },
      { id: 'u-rafael', name: NAMES['u-rafael'], role: 'member' },
    ],
  },
  {
    id: 'th-kanban-card-482',
    kind: 'entity-thread',
    title: 'Cartão · Proposta #482',
    entityRef: { product: 'kanban', entityId: 'card-482', label: 'Proposta #482' },
    // admin de propósito: quem abre a conversa de um card costuma ser o
    // responsável por ele, e adicionar participante exige `manage-participants`
    // no core — com um membro comum a demo não mostraria a ação
    participants: [
      { id: 'u-lucas', name: NAMES['u-lucas'], role: 'admin' },
      { id: 'u-beatriz', name: NAMES['u-beatriz'], role: 'member' },
    ],
  },
];

/**
 * Imagem da demo como data URL (SVG): sem arquivo no repo, sem requisição
 * de rede e determinística para o E2E — o produto só precisa de uma `url`.
 */
const demoImage = (cor: string, texto: string): string =>
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420">` +
      `<rect width="100%" height="100%" fill="${cor}"/>` +
      `<text x="50%" y="50%" font-size="40" fill="#fff" text-anchor="middle">${texto}</text></svg>`,
  );

const MESSAGES: ChatMessage[] = [
  {
    id: 'm1',
    conversationId: 'c-produto',
    authorId: 'u-rafael',
    text: 'Boa tarde, equipe!\nO relatório do trimestre está pronto, com o histórico completo das vendas e as planilhas anexas.',
    createdAt: '2026-08-08T16:58:00-03:00',
    status: 'read',
  },
  {
    id: 'm2',
    conversationId: 'c-produto',
    authorId: 'u-beatriz',
    text: 'Ótimo. Inclui também o campo de pesquisa de satisfação?',
    createdAt: '2026-08-08T17:17:00-03:00',
    editedAt: '2026-08-08T17:17:40-03:00',
    status: 'read',
  },
  {
    id: 'm3',
    conversationId: 'c-produto',
    authorId: 'u-lucas',
    text: 'Incluo ainda hoje?',
    createdAt: '2026-08-08T17:34:00-03:00',
    status: 'read',
    replyToId: 'm1',
  },
  {
    id: 'm4',
    conversationId: 'c-produto',
    authorId: 'u-beatriz',
    text: 'Pode incluir, sim.',
    createdAt: '2026-08-08T17:35:00-03:00',
    status: 'read',
    reactions: [{ emoji: '👍', participantIds: ['u-rafael'] }],
  },
  {
    id: 'm5',
    conversationId: 'c-produto',
    authorId: 'u-beatriz',
    text: 'Segue a planta do galpão e a foto do pátio.',
    createdAt: '2026-08-08T17:40:00-03:00',
    status: 'read',
    attachments: [
      {
        id: 'att-planta',
        name: 'planta.png',
        mimeType: 'image/png',
        kind: 'image',
        url: demoImage('#5e35b1', 'planta.png'),
      },
      {
        id: 'att-patio',
        name: 'patio.webp',
        mimeType: 'image/webp',
        kind: 'image',
        url: demoImage('#0f766e', 'patio.webp'),
      },
    ],
  },
  {
    id: 'd1',
    conversationId: 'dm-rafael',
    authorId: 'u-rafael',
    text: 'Lucas, conseguiu ver a proposta que te mandei?',
    createdAt: '2026-08-09T09:12:00-03:00',
  },
  {
    id: 'a1',
    conversationId: 'avisos',
    authorId: 'u-beatriz',
    text: '📢 Reunião geral sexta às 9h. Presença obrigatória.',
    createdAt: '2026-08-09T08:00:00-03:00',
  },
  {
    id: 'ai0',
    conversationId: 'ai-assistente',
    authorId: 'u-ai',
    text: 'Olá! Sou o assistente da central. Pergunte qualquer coisa — respondo em streaming, como um LLM de verdade (demo sem servidor).',
    createdAt: '2026-08-10T08:30:00-03:00',
  },
  {
    id: 't1',
    conversationId: 'th-kanban-card-482',
    authorId: 'u-beatriz',
    text: 'Esse cartão está travado no financeiro, alguém sabe o motivo?',
    createdAt: '2026-08-09T10:30:00-03:00',
  },
];

/**
 * LLM real (opt-in `?ai=ollama`). O endereço vem de `?ollama=http://host:11434`;
 * sem ele, a instância local. Nenhum endereço fica em código.
 */
const OLLAMA = {
  baseUrl: resolveOllamaBaseUrl(typeof window !== 'undefined' ? window.location.search : ''),
  model: 'qwen2.5:3b',
  system:
    'Você é o Assistente Mosaicoo, dentro da central de conversas da ' +
    'plataforma. Responda em português do Brasil, de forma breve e útil.',
};

const AI_PARAM =
  typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('ai')
    : null;

/**
 * Modo BACK-END (opt-in `?backend=1`, ou `?backend=http://host:porta`).
 *
 * Troca os dublês por infraestrutura de verdade: `RestChatAdapter` contra
 * o servidor de referência (`tools/dev-server`) e `WsChatTransport` no
 * lugar do BroadcastChannel. É o caminho de produção inteiro —
 * gateway → transporte → delta → bindTransport → motor.
 * Sem o parâmetro nada muda: memória + demo (testes/CI determinísticos).
 */
const BACKEND_PARAM =
  typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('backend')
    : null;
const BACKEND_URL =
  BACKEND_PARAM && BACKEND_PARAM !== '1' && BACKEND_PARAM !== 'true'
    ? BACKEND_PARAM.replace(/\/$/, '')
    : 'http://localhost:4750';
/**
 * `?bulk=N` injeta N mensagens sintéticas na conversa do grupo.
 *
 * Existe para tornar a MEDIÇÃO reproduzível: foi assim que se mediu que
 * 5.000 bolhas no DOM custavam 145 ms de relayout a cada mensagem nova, e
 * é assim que o E2E prova que a janela de renderização segura o número.
 * Sem o parâmetro nada muda.
 */
const BULK = Number(
  (typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('bulk')
    : null) ?? 0,
);

/** Identifica ESTA aba: o servidor não devolve o eco para quem originou. */
const CLIENT_ID = `${ME}-${Math.random().toString(36).slice(2, 8)}`;

const LAYOUT_KEY = `mch-demo-layout-${ME}`;

function loadLayout(): WorkspaceLayout {
  try {
    const raw = localStorage.getItem(LAYOUT_KEY);
    if (raw) return JSON.parse(raw) as WorkspaceLayout;
  } catch {
    /* primeiro acesso ou storage indisponível */
  }
  return { panes: [{ conversationId: 'c-produto', size: 'M' }] };
}

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MosChatConversationPanel, MosChatNotificationBell, MosChatScreen],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  protected readonly me = ME;
  protected readonly meName = NAMES[ME];
  protected readonly theme = signal<'light' | 'dark'>('light');
  /** Mostra a TELA OPERACIONAL no lugar do chat (prova da integração). */
  protected readonly opsMode = signal(false);
  /** Layout do workspace — serializável; a demo persiste no localStorage. */
  protected readonly layout = signal<WorkspaceLayout>(loadLayout());
  /** A tela do produto; o host a comanda por método (abrir do sino/busca). */
  private readonly screen = viewChild(MosChatScreen);
  private remoteCount = 0;

  /** Com back-end o motor nasce VAZIO e é hidratado pelo servidor. */
  protected readonly engine = createChat({
    currentUserId: ME,
    ...(BACKEND_PARAM ? {} : { conversations: CONVERSATIONS, messages: MESSAGES }),
  });

  /** Tempo real: WebSocket do servidor de referência, ou BroadcastChannel
   * entre janelas do mesmo navegador. */
  private readonly transport: ChatTransport = BACKEND_PARAM
    ? new WsChatTransport({
        url: `${BACKEND_URL.replace(/^http/, 'ws')}/ws`,
        clientId: CLIENT_ID,
        participantId: ME,
      })
    : new BroadcastChatTransport(ME);

  /** Persistência: REST de verdade, ou o adapter em memória fazendo o papel
   * do servidor (já nasce com o histórico, senão a busca não acha nada). */
  private readonly adapter: ChatDataAdapter = BACKEND_PARAM
    ? new RestChatAdapter({
        baseUrl: `${BACKEND_URL}/api/chat`,
        headers: () => ({ 'x-client-id': CLIENT_ID }),
        searchEnabled: true,
        uploadEnabled: true,
        exportEnabled: true,
        markReadEnabled: true,
      })
    : new MemoryChatAdapter({ conversations: CONVERSATIONS, messages: MESSAGES });

  /** Capabilities: vêm do adapter — em memória ou REST, mesma API. */
  protected readonly uploadFn = (file: File) => this.adapter.uploadAttachment!(file);
  protected readonly searchFn = (query: string, options?: { conversationId?: string }) =>
    this.adapter.search!(query, options);
  /** Capability de exportação: quem monta o arquivo é o back-end, que tem o
   * histórico inteiro. */
  protected readonly exportFn = (conversationId: string, format: 'json' | 'md') =>
    this.adapter.exportConversation!(conversationId, format);

  /**
   * DIRETÓRIO DE USUÁRIOS — a única coisa da tela que o produto não pode
   * saber. Aqui a "lista do tenant" é o `NAMES` da demo; num host real é o
   * endpoint de usuários dele. Com isto a tela monta sozinha criar conversa,
   * criar grupo e adicionar participante.
   */
  protected readonly listUsersFn = async (query: string) => {
    const needle = query.trim().toLocaleLowerCase();
    return Object.entries(NAMES)
      .filter(([, name]) => !needle || name.toLocaleLowerCase().includes(needle))
      .map(([id, name]) => ({ id, name }));
  };

  /**
   * Central de avisos — é o que alimenta o sino do topbar. Conversa VISÍVEL
   * não gera aviso: aqui, painel aberto no workspace (ou a ativa, no modo
   * conversa única).
   */
  protected readonly feed = createNotificationFeed(this.engine, {
    isVisible: (conversationId) =>
      this.layout().panes.some((p) => p.conversationId === conversationId),
  });

  /** Mensagem a destacar quando o usuário chega por aviso/busca. */
  protected readonly highlight = signal<{
    conversationId: string;
    messageId: string;
  } | null>(null);

  protected readonly desktopSupported = desktopNotificationsSupported();
  protected readonly desktopOn = signal(false);
  private unbindDesktop: (() => void) | null = null;

  /** Assistente da conversa `ai`: demo por padrão (determinístico p/
   * testes/CI); `?ai=ollama` troca pelo LLM REAL após o probe. */
  private assistant: DemoAssistant | OllamaAssistant | null = BACKEND_PARAM
    ? null // com back-end quem responde é o GATEWAY do servidor, não o browser
    : new DemoAssistant(this.engine, 'ai-assistente', 'u-ai', ME);
  private ollamaActive = false;
  /** Modo corrente da IA, exibido no cabeçalho da demo. */
  protected readonly aiMode = signal(BACKEND_PARAM ? 'gateway do servidor' : 'demo');
  /** Origem dos dados, exibida no cabeçalho: memória ou o servidor real. */
  protected readonly backendLabel = signal(
    BACKEND_PARAM ? `conectando… ${BACKEND_URL}` : 'memória (sem back-end)',
  );

  /**
   * Capability de TRANSCRIÇÃO (0.21.0) — DEMO: devolve um texto fixo, com
   * o nome e a duração do arquivo, de propósito determinístico para o E2E.
   *
   * Num host real isto é o gateway de fala do servidor (Whisper e afins),
   * que já tem o arquivo. Não existe caminho de navegador: a Web Speech
   * API escuta o microfone ao vivo, não transcreve gravação.
   */
  protected readonly transcribeFn = async (attachment: ChatAttachment): Promise<string> => {
    await new Promise((r) => setTimeout(r, 300)); // o modelo demora; a UI mostra "Transcrevendo…"
    const tamanho = attachment.sizeBytes ? `${Math.round(attachment.sizeBytes / 1024)} kB` : '';
    return `Transcrição de demonstração de ${attachment.name}${tamanho ? ` (${tamanho})` : ''}: a proposta do galpão travou no desconto, podem olhar?`;
  };

  /** Capability de RESUMO — demo local e determinística; num host real é o
   * gateway LLM do back-end. */
  protected readonly summarizeFn = async (
    _conversationId: string,
    messages: readonly ChatMessage[],
  ): Promise<string> => {
    // com o Ollama ativo (?ai=ollama), o resumo é do LLM DE VERDADE
    if (this.ollamaActive) {
      const transcript = messages
        .filter((m) => m.text && !m.deletedAt)
        .slice(-20)
        .map((m) => `${NAMES[m.authorId] ?? m.authorId}: ${m.text}`)
        .join('\n');
      return OllamaAssistant.complete(OLLAMA, [
        {
          role: 'system',
          content:
            'Resuma a conversa a seguir em até 3 frases, em português do ' +
            'Brasil, citando decisões e pendências.',
        },
        { role: 'user', content: transcript },
      ]);
    }
    await new Promise((resolve) => setTimeout(resolve, 400)); // latência simulada
    const authors = [...new Set(messages.map((m) => NAMES[m.authorId] ?? m.authorId))];
    const lastTexts = messages
      .filter((m) => m.text && !m.deletedAt)
      .slice(-3)
      .map((m) => `• ${(NAMES[m.authorId] ?? '?').split(' ')[0]}: ${m.text!.slice(0, 60)}`);
    return (
      `${messages.length} mensagens entre ${authors.join(', ')}.\n` +
      `Últimos pontos:\n${lastTexts.join('\n')}\n` +
      '(resumo de demonstração — no host real, gerado pelo LLM)'
    );
  };

  constructor() {
    const unbindAdapter = bindAdapter(this.engine, this.adapter);
    const unbindTransport = bindTransport(this.engine, this.transport, {
      onSendError: (error) => this.backendLabel.set(`falha no canal: ${error}`),
    });

    // com back-end, o histórico vem do servidor (o motor nasceu vazio)
    if (BACKEND_PARAM) void this.hydrate();

    if (BULK > 0) this.injetarCarga(BULK);

    // LLM real é OPT-IN (?ai=ollama): probe curto e, se acessível, o
    // DemoAssistant dá lugar ao OllamaAssistant; senão avisa e segue demo
    if (AI_PARAM === 'ollama' && !BACKEND_PARAM) {
      void OllamaAssistant.probe(OLLAMA.baseUrl).then((reachable) => {
        if (!reachable) {
          this.aiMode.set(`Ollama indisponível (${OLLAMA.baseUrl}) — demo`);
          return;
        }
        this.assistant?.destroy();
        this.assistant = new OllamaAssistant(
          this.engine,
          'ai-assistente',
          'u-ai',
          ME,
          OLLAMA,
        );
        this.ollamaActive = true;
        this.aiMode.set(`Ollama · ${OLLAMA.model}`);
      });
    }

    inject(DestroyRef).onDestroy(() => {
      this.unbindDesktop?.();
      this.assistant?.destroy();
      unbindTransport();
      unbindAdapter();
      this.feed.destroy();
      this.engine.destroy();
    });
  }

  /** Sino/busca → abre a conversa e destaca a mensagem (contrato do host). */
  protected openFromNotification(notification: ChatNotification): void {
    this.openAt(notification.conversationId, notification.id);
  }

  protected openFromSearch(message: ChatMessage): void {
    this.openAt(message.conversationId, message.id);
  }

  private openAt(conversationId: string, messageId: string): void {
    this.open(conversationId);
    this.highlight.set({ conversationId, messageId });
  }

  /** Notificações do SO: permissão sob gesto do usuário (regra do browser). */
  protected async toggleDesktop(): Promise<void> {
    if (this.desktopOn()) {
      this.unbindDesktop?.();
      this.unbindDesktop = null;
      this.desktopOn.set(false);
      return;
    }
    const permission = await requestDesktopPermission();
    if (permission !== 'granted') return;
    this.unbindDesktop = bindDesktopNotifications(this.feed, {
      onOpen: (notification) => this.openFromNotification(notification),
    });
    this.desktopOn.set(true);
  }

  /** Composer avisou que estamos digitando → sai pelo canal. */
  protected onTyping(conversationId: string): void {
    this.transport.sendTyping?.(conversationId);
  }

  /**
   * Hidrata o motor a partir do servidor: conversas primeiro, histórico
   * depois. É o que um host real faz no boot da tela de chat.
   */
  private async hydrate(): Promise<void> {
    try {
      const { conversations } = await this.adapter.load();
      for (const conversation of conversations) {
        this.engine.execute({ type: 'upsertConversation', conversation });
      }
      for (const conversation of conversations) {
        await loadHistory(this.engine, this.adapter, conversation.id, { limit: 50 });
      }
      this.backendLabel.set(BACKEND_URL);
    } catch (error) {
      this.backendLabel.set(`indisponível (${BACKEND_URL}) — suba o tools/dev-server`);
      console.error('[playground] back-end indisponível', error);
    }
  }

  // -- TELA OPERACIONAL (chat integrado a outra tela) ---------------------
  //
  // Esta seção simula OUTRA parte do sistema (um card, uma tela de
  // operações). Ela usa o motor direto — nenhuma UI de chat montada — que é
  // o arranjo recomendado para um host: `core`+`adapters` no host, e a `ui`
  // carregada só quando o usuário abre o chat de fato.

  /** Conversa aberta na GAVETA contextual (dentro da tela operacional). */
  protected readonly drawer = signal<string | null>(null);
  /** Confirmação do disparo — a tela operacional dá o retorno, não o chat. */
  protected readonly opsFlash = signal<string | null>(null);

  /**
   * "Falar sobre este cartão": garante a thread da ENTIDADE e abre a gaveta.
   *
   * O id é DERIVADO do entityRef, então a operação é idempotente sem
   * endpoint novo — abrir duas vezes não cria duas conversas (docs/integration-guide.md).
   * Um back-end real pode preferir um `POST /conversations/by-entity`, que
   * resolve participantes e permissão do lado dele.
   */
  protected openEntityThread(entity: { product: string; entityId: string; label: string }): void {
    const conversationId = `th-${entity.product}-${entity.entityId}`;
    if (!this.engine.query.conversation(conversationId)) {
      this.engine.execute({
        type: 'createConversation',
        conversation: {
          id: conversationId,
          kind: 'entity-thread',
          title: `Cartão · ${entity.label}`,
          entityRef: entity,
          participants: [
            { id: ME, name: NAMES[ME], role: 'owner' },
            { id: 'u-beatriz', name: NAMES['u-beatriz'], role: 'member' },
          ],
        },
      });
    }
    this.drawer.set(conversationId);
  }

  /**
   * "Avisar o financeiro": dispara para o grupo do setor SEM abrir o chat.
   * É um comando do motor — a razão de o motor morar no host.
   */
  protected notifyTeam(conversationId: string, text: string): void {
    const result = this.engine.execute({ type: 'send', conversationId, text });
    this.opsFlash.set(
      result.ok
        ? `Enviado ao grupo — sem abrir o chat (${new Date().toLocaleTimeString('pt-BR')})`
        : `Não foi possível enviar: ${result.error}`,
    );
    setTimeout(() => this.opsFlash.set(null), 4000);
  }

  /**
   * O usuário saiu de uma conversa: o painel dela não faz mais sentido
   * aberto. Quem decide isso é o HOST — a lib só avisa.
   */
  protected onLeft(conversationId: string): void {
    this.onLayout({
      panes: this.layout().panes.filter((p) => p.conversationId !== conversationId),
    });
  }

  /**
   * Abre a conversa pela TELA (e não mexendo no layout na mão): assim o
   * modo atual — lado a lado × uma conversa — é respeitado.
   */
  protected open(conversationId: string): void {
    this.screen()?.openConversation(conversationId);
  }

  protected onLayout(layout: WorkspaceLayout): void {
    this.layout.set(layout);
    try {
      localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
    } catch {
      /* storage indisponível: segue só em memória */
    }
  }

  /** Simula o transporte sem 2ª janela: mensagem remota no DM. */
  protected simulateRemote(): void {
    this.remoteCount++;
    this.engine.execute({
      type: 'applyRemote',
      event: {
        type: 'message',
        message: {
          id: `remoto-${this.remoteCount}`,
          conversationId: 'dm-rafael',
          authorId: ME === 'u-rafael' ? 'u-lucas' : 'u-rafael',
          text: `Mensagem remota nº ${this.remoteCount} — olha o badge!`,
          createdAt: new Date().toISOString(),
        },
      },
    });
  }

  /** Carga sintética do `?bulk=N` — ver a constante BULK. */
  private injetarCarga(total: number): void {
    const base = Date.UTC(2026, 0, 1, 9, 0, 0);
    this.engine.execute({
      type: 'ingest',
      conversationId: 'c-produto',
      messages: Array.from({ length: total }, (_, i) => ({
        id: `bulk-${i}`,
        conversationId: 'c-produto',
        authorId: i % 2 ? 'u-beatriz' : ME,
        text: `Mensagem de carga ${i} — texto de tamanho realista para a bolha ter altura variável.`,
        createdAt: new Date(base + i * 60_000).toISOString(),
        status: 'read' as const,
      })),
    });
  }

  protected toggleTheme(): void {
    const next = this.theme() === 'light' ? 'dark' : 'light';
    this.theme.set(next);
    // o tema é um atributo na RAIZ do documento ([data-theme])
    document.documentElement.setAttribute('data-theme', next);
  }
}
