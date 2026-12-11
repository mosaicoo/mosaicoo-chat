import { ChatNotification, NotificationFeed } from '@mosaicoo/chat/core';

export interface DesktopNotificationOptions {
  /** Clique na notificação do SO — o host foca a janela e abre a conversa. */
  onOpen?: (notification: ChatNotification) => void;
  /** Só notifica com a aba em segundo plano (default true — evita spam). */
  onlyWhenHidden?: boolean;
  /** Ícone da notificação (URL do host). */
  icon?: string;
  /** Textos da notificação do SO (default pt-BR). */
  labels?: {
    sentAttachment?: string;
    mentionTitle?: (author: string, conversation: string) => string;
    messageTitle?: (author: string, conversation: string) => string;
    /** Reservas quando o core não conseguiu resolver título/autor. */
    unnamedConversation?: string;
    unknownAuthor?: string;
  };
}

/** O navegador suporta notificações do sistema? (SSR/jsdom: false) */
export function desktopNotificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

/**
 * Pede permissão ao usuário. DEVE ser chamado a partir de um gesto dele
 * (clique num botão "ativar avisos") — navegadores ignoram pedidos
 * automáticos. Devolve 'denied' onde não há suporte.
 */
export async function requestDesktopPermission(): Promise<NotificationPermission> {
  if (!desktopNotificationsSupported()) return 'denied';
  return Notification.requestPermission();
}

/**
 * Liga a central de avisos às notificações do SISTEMA.
 *
 * Opt-in do host: sem permissão concedida nada acontece. Cada aviso novo
 * do feed vira uma notificação; clicar foca a janela e chama `onOpen`
 * (mesmo contrato do `(open)` dos componentes). Retorna o desligamento.
 */
export function bindDesktopNotifications(
  feed: NotificationFeed,
  options: DesktopNotificationOptions = {},
): () => void {
  if (!desktopNotificationsSupported()) return () => {};

  const onlyWhenHidden = options.onlyWhenHidden ?? true;
  const sentAttachment = options.labels?.sentAttachment ?? 'Enviou um anexo';
  const mentionTitle =
    options.labels?.mentionTitle ??
    ((author: string, conversation: string) => `${author} mencionou você em ${conversation}`);
  const messageTitle =
    options.labels?.messageTitle ??
    ((author: string, conversation: string) => `${author} · ${conversation}`);
  const unnamedConversation = options.labels?.unnamedConversation ?? 'Conversa';
  const unknownAuthor = options.labels?.unknownAuthor ?? 'Alguém';
  const shown = new Set<string>();
  const live = new Map<string, Notification>();

  const unsubscribe = feed.subscribe((state) => {
    // aviso que saiu da fila (mensagem apagada antes de ser lida, conversa
    // lida, dispensado) não pode continuar na bandeja do SO apontando para
    // o vazio — fecha o que já tinha sido mostrado
    const pending = new Set(state.items.map((item) => item.id));
    for (const [id, notification] of live) {
      if (pending.has(id)) continue;
      notification.close();
      live.delete(id);
    }

    if (Notification.permission !== 'granted') return;
    if (onlyWhenHidden && typeof document !== 'undefined' && !document.hidden) return;

    // do mais antigo para o mais novo, para a ordem no SO fazer sentido
    for (const item of [...state.items].reverse()) {
      if (shown.has(item.id)) continue;
      shown.add(item.id);

      const body = item.text || (item.hasAttachments ? sentAttachment : '');
      const author = item.authorName || unknownAuthor;
      const conversation = item.conversationTitle || unnamedConversation;
      const notification = new Notification(
        item.kind === 'mention'
          ? mentionTitle(author, conversation)
          : messageTitle(author, conversation),
        { body, tag: item.id, ...(options.icon ? { icon: options.icon } : {}) },
      );
      notification.onclick = () => {
        window.focus();
        notification.close();
        live.delete(item.id);
        options.onOpen?.(item);
      };
      live.set(item.id, notification);
    }
  });

  return () => {
    unsubscribe();
    for (const notification of live.values()) notification.close();
    live.clear();
    shown.clear();
  };
}
