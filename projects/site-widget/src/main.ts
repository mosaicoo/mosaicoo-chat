import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';

import { ChatEngine, Conversation, createChat } from '@mosaicoo/chat/core';
import {
  bindAdapter,
  bindTransport,
  loadHistory,
  RestChatAdapter,
  WsChatTransport,
} from '@mosaicoo/chat/adapters';
import { MosChatSupportWidget } from '@mosaicoo/chat/ui';

/**
 * BUNDLE EMBEDÁVEL do atendimento.
 *
 * É o que um site de terceiro carrega com uma linha de `<script>`:
 *
 *   <script type="module" src="…/widget/mosaicoo-chat-widget.js"
 *           data-mosaicoo-chat data-api="https://chat.example.com"
 *           data-name="Visitor"></script>
 *
 * O site NÃO precisa ser Angular, não conhece o motor e não guarda nada:
 * este bundle abre a sessão de suporte no back-end, monta motor + adapter +
 * transporte e desenha a bolha. A identidade do visitante é do SERVIDOR —
 * aqui só se guarda o id devolvido, para ele voltar e continuar a conversa.
 */
/**
 * O bundle é ESM (`<script type="module">`), e em módulo o
 * `document.currentScript` é SEMPRE null — por isso a tag também se
 * identifica com `data-mosaicoo-chat`. O `currentScript` fica como
 * primeira opção para quem carregar o bundle de forma clássica.
 */
const script = (document.currentScript ??
  document.querySelector('script[data-mosaicoo-chat]')) as HTMLScriptElement | null;
const config = {
  // vazio = mesma origem que serviu a página (é o caso quando o próprio
  // back-end do chat serve o site; em produção aponta para o domínio dele)
  api: script?.dataset['api'] || window.location.origin,
  name: script?.dataset['name'] ?? '',
  subject: script?.dataset['subject'] ?? '',
  side: (script?.dataset['side'] as 'right' | 'left' | undefined) ?? 'right',
  storageKey: script?.dataset['storageKey'] ?? 'mosaicoo-chat-visitante',
};

/** Id do visitante entre visitas — sem login, sem cookie de terceiro. */
function rememberedVisitor(): string | null {
  try {
    return localStorage.getItem(config.storageKey);
  } catch {
    return null; // navegação privada / storage bloqueado: sessão nova
  }
}

@Component({
  selector: 'mos-chat-embed',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MosChatSupportWidget],
  template: `
    @if (ready(); as session) {
      <mos-chat-support-widget
        [engine]="session.engine"
        [conversationId]="session.conversationId"
        [side]="side"
        [upload]="session.upload"
      />
    }
  `,
})
export class Embed {
  protected readonly side = config.side;
  protected readonly ready = signal<{
    engine: ChatEngine;
    conversationId: string;
    upload: (file: File) => Promise<import('@mosaicoo/chat/core').ChatAttachment>;
  } | null>(null);

  constructor() {
    void this.start();
  }

  private async start(): Promise<void> {
    const clientId = `widget-${Math.random().toString(36).slice(2, 10)}`;
    const adapter = new RestChatAdapter({
      baseUrl: `${config.api}/api/chat`,
      headers: () => ({ 'x-client-id': clientId }),
      uploadEnabled: true,
    });

    // 1) o SERVIDOR abre (ou reabre) o atendimento e diz quem é o visitante
    const response = await fetch(`${config.api}/api/chat/support/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-client-id': clientId },
      body: JSON.stringify({
        name: config.name,
        subject: config.subject,
        visitorId: rememberedVisitor(),
      }),
    });
    const session = (await response.json()) as {
      visitorId: string;
      conversation: Conversation;
    };
    try {
      localStorage.setItem(config.storageKey, session.visitorId);
    } catch {
      /* storage bloqueado: a conversa vale só para esta visita */
    }

    // 2) motor com a identidade do visitante — uma conversa, nada mais
    const engine = createChat({
      currentUserId: session.visitorId,
      conversations: [session.conversation],
    });
    bindAdapter(engine, adapter);
    bindTransport(
      engine,
      new WsChatTransport({
        url: `${config.api.replace(/^http/, 'ws')}/ws`,
        clientId,
        participantId: session.visitorId,
      }),
    );
    await loadHistory(engine, adapter, session.conversation.id, { limit: 50 });

    this.ready.set({
      engine,
      conversationId: session.conversation.id,
      upload: (file) => adapter.uploadAttachment!(file),
    });
  }
}

// o site não precisa declarar nada no HTML: o bundle cria o próprio ponto
// de montagem e some do fluxo do documento (position: fixed no widget)
const mount = document.createElement('mos-chat-embed');
document.body.appendChild(mount);
void bootstrapApplication(Embed);
