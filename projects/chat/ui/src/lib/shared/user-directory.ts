import { ChatParticipant } from '@mosaicoo/chat/core';

/**
 * Diretório de usuários do tenant.
 *
 * É a ÚNICA coisa das telas de chat que a lib não pode saber: quem existe,
 * quem o usuário atual pode ver, como se pesquisa gente.
 *
 * Mora aqui (e não na tela) porque a TELA e o PAINEL usam o mesmo seletor
 * de pessoas — se o tipo ficasse na tela, o painel importaria dela e o
 * ciclo de imports voltaria pela porta dos fundos.
 */
export type ChatUserDirectoryFn = (query: string) => Promise<readonly ChatParticipant[]>;
