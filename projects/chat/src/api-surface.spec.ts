/**
 * Guard-rail da superfície pública.
 *
 * Congela os exports RUNTIME de cada entry point. Se este teste quebrou,
 * a API pública mudou: ou é intencional (atualize o snapshot abaixo no MESMO
 * commit, e trate o semver na release) ou é vazamento acidental (corrija).
 *
 * Exports type-only (interfaces/types) não aparecem em runtime — só classes,
 * funções e constantes entram nos snapshots.
 */
import { describe, expect, it } from 'vitest';

import * as root from '@mosaicoo/chat';
import * as adapters from '@mosaicoo/chat/adapters';
import * as core from '@mosaicoo/chat/core';
import * as ui from '@mosaicoo/chat/ui';

const surface = (mod: object) => Object.keys(mod).sort();

describe('superfície pública de @mosaicoo/chat', () => {
  it('core (headless)', () => {
    expect(surface(core)).toEqual([
      'ChatEngine',
      'MCH_VERSION',
      'NotificationFeed',
      'createChat',
      'createNotificationFeed',
    ]);
  });

  it('ui', () => {
    expect(surface(ui)).toEqual([
      'DEFAULT_MAX_ATTACHMENT_BYTES', // teto de anexo (o host alinha ao servidor)
      'DEFAULT_MAX_TEXT_CHARS', // teto de texto por mensagem (idem)
      'MCH_LABELS',
      'MCH_LABELS_EN',
      'MCH_LABELS_PTBR',
      'MosChatComposer',
      'MosChatConversationList',
      'MosChatConversationPanel',
      'MosChatMessage',
      'MosChatNotificationBell',
      'MosChatNotificationList',
      'MosChatScreen', // a tela completa (barra + lista + workspace)
      'MosChatSearch',
      'MosChatSupportWidget', // widget de atendimento para site de terceiro
      'MosChatWorkspace',
      'bindDesktopNotifications',
      'desktopNotificationsSupported',
      'formatMessageTime',
      'initials',
      'provideChatLabels',
      'requestDesktopPermission',
    ]);
  });

  it('adapters', () => {
    expect(surface(adapters)).toEqual([
      // erro que carrega o `reason` escrito pelo servidor (docs/backend-contract.md)
      'ChatApiError',
      'MemoryChatAdapter',
      'RestChatAdapter',
      // transporte WS de referência — o par do RestChatAdapter
      'WsChatTransport',
      'bindAdapter',
      'bindTransport',
      // formato de exportação de referência — quem escreve o próprio adapter
      // reaproveita em vez de inventar o dele
      'buildExport',
      'loadHistory',
    ]);
  });

  it('entry primário = core + ui', () => {
    expect(surface(root)).toEqual([...surface(core), ...surface(ui)].sort());
  });
});
