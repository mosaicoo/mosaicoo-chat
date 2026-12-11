/*
 * Os ícones deste arquivo são do conjunto Feather (MIT, Copyright (c)
 * 2013-2023 Cole Bemis) e do conjunto Lucide (ISC, Copyright (c) Lucide Icons
 * and Contributors), alguns adaptados e cinco próprios. A lista ícone a
 * ícone e os textos integrais das licenças estão em THIRD-PARTY-NOTICES.md,
 * na raiz do repositório e no pacote publicado.
 */
import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** Nomes de ícone da UI do chat (traço 2px, herda `currentColor`). */
export type MchIconName =
  | 'send'
  | 'attach'
  | 'mic'
  | 'stop'
  | 'reply'
  | 'forward'
  | 'edit'
  | 'trash'
  | 'smile'
  | 'retry'
  | 'close'
  | 'minus'
  | 'plus'
  | 'folder'
  | 'pin'
  | 'menu'
  | 'megaphone'
  | 'archive'
  | 'bell'
  | 'search'
  | 'check'
  | 'sparkles'
  // paleta de tipos de conversa + menu da mensagem
  | 'inbox'
  | 'user'
  | 'users'
  | 'headset'
  | 'link'
  | 'chevron-down'
  | 'chevron-left'
  | 'chevron-right'
  | 'download'
  | 'mute'
  // modos de exibição (segmented da barra)
  | 'layout-single'
  | 'layout-grid'
  | 'play';

/**
 * Ícone vetorial INTERNO da camada ui, no lugar de emojis de interface
 * (emoji muda de desenho entre sistemas operacionais). Traço 2px, tamanho
 * por input, decorativo por padrão (aria-hidden — o texto acessível fica no
 * botão que o envolve).
 */
@Component({
  selector: 'mch-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `
    <svg
      [attr.width]="size()"
      [attr.height]="size()"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      @switch (name()) {
        @case ('send') {
          <path d="M22 2 11 13" />
          <path d="M22 2 15 22l-4-9-9-4 20-7z" />
        }
        @case ('attach') {
          <path
            d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66L9.42 17.4a2 2 0 0 1-2.83-2.83l8.49-8.48"
          />
        }
        @case ('mic') {
          <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" />
          <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
          <line x1="12" y1="19" x2="12" y2="22" />
        }
        @case ('stop') {
          <rect x="6" y="6" width="12" height="12" rx="2" />
        }
        @case ('reply') {
          <polyline points="9 14 4 9 9 4" />
          <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
        }
        @case ('forward') {
          <polyline points="15 14 20 9 15 4" />
          <path d="M4 20v-7a4 4 0 0 1 4-4h12" />
        }
        @case ('edit') {
          <path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
        }
        @case ('trash') {
          <path d="M3 6h18" />
          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
          <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
          <line x1="10" y1="11" x2="10" y2="17" />
          <line x1="14" y1="11" x2="14" y2="17" />
        }
        @case ('smile') {
          <circle cx="12" cy="12" r="10" />
          <path d="M8 14s1.5 2 4 2 4-2 4-2" />
          <line x1="9" y1="9" x2="9.01" y2="9" />
          <line x1="15" y1="9" x2="15.01" y2="9" />
        }
        @case ('retry') {
          <polyline points="23 4 23 10 17 10" />
          <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
        }
        @case ('close') {
          <path d="M18 6 6 18" />
          <path d="m6 6 12 12" />
        }
        @case ('minus') {
          <path d="M5 12h14" />
        }
        @case ('plus') {
          <path d="M12 5v14" />
          <path d="M5 12h14" />
        }
        @case ('folder') {
          <path
            d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"
          />
        }
        @case ('pin') {
          <line x1="12" y1="17" x2="12" y2="22" />
          <path d="M8 3h8l-1 6.5 3 3.5H6l3-3.5L8 3z" />
        }
        @case ('menu') {
          <circle cx="12" cy="5" r="1" fill="currentColor" />
          <circle cx="12" cy="12" r="1" fill="currentColor" />
          <circle cx="12" cy="19" r="1" fill="currentColor" />
        }
        @case ('megaphone') {
          <path d="m3 11 18-5v12L3 13v-2z" />
          <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
        }
        @case ('archive') {
          <rect x="2" y="3" width="20" height="5" rx="1" />
          <path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8" />
          <path d="M10 12h4" />
        }
        @case ('bell') {
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        }
        @case ('search') {
          <circle cx="11" cy="11" r="7" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        }
        @case ('check') {
          <polyline points="20 6 9 17 4 12" />
        }
        @case ('sparkles') {
          <path
            d="M12 3l1.9 5.1a2 2 0 0 0 1.2 1.2L20.2 11l-5.1 1.9a2 2 0 0 0-1.2 1.2L12 19.2l-1.9-5.1a2 2 0 0 0-1.2-1.2L3.8 11l5.1-1.9a2 2 0 0 0 1.2-1.2L12 3z"
          />
          <path d="M19 3v3" />
          <path d="M17.5 4.5h3" />
        }
        @case ('inbox') {
          <path d="M22 12h-6l-2 3h-4l-2-3H2" />
          <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
        }
        @case ('user') {
          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
          <circle cx="12" cy="7" r="4" />
        }
        @case ('users') {
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        }
        @case ('headset') {
          <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
          <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3z" />
          <path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
        }
        @case ('link') {
          <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
          <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
        }
        @case ('chevron-down') {
          <polyline points="6 9 12 15 18 9" />
        }
        @case ('chevron-left') {
          <polyline points="15 18 9 12 15 6" />
        }
        @case ('chevron-right') {
          <polyline points="9 18 15 12 9 6" />
        }
        @case ('download') {
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          <polyline points="7 10 12 15 17 10" />
          <line x1="12" y1="15" x2="12" y2="3" />
        }
        @case ('play') {
          <path d="M7 4.5v15l13-7.5-13-7.5z" fill="currentColor" stroke="none" />
        }
        @case ('layout-single') {
          <rect x="3" y="4" width="18" height="16" rx="2" />
        }
        @case ('layout-grid') {
          <rect x="3" y="4" width="7.5" height="7" rx="1.5" />
          <rect x="13.5" y="4" width="7.5" height="7" rx="1.5" />
          <rect x="3" y="13" width="7.5" height="7" rx="1.5" />
          <rect x="13.5" y="13" width="7.5" height="7" rx="1.5" />
        }
        @case ('mute') {
          <path d="M18 8a6 6 0 0 0-9.33-5" />
          <path d="M6 8c0 7-3 9-3 9h14" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
          <line x1="2" y1="2" x2="22" y2="22" />
        }
      }
    </svg>
  `,
  styles: `
    :host {
      display: inline-flex;
      line-height: 0;
    }
  `,
})
export class MchIcon {
  readonly name = input.required<MchIconName>();
  readonly size = input(16);
}
