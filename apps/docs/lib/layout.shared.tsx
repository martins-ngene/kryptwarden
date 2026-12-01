import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';
import { gitConfig, links } from './shared';

function Logo() {
  return (
    <span className="inline-flex items-center gap-2 font-semibold tracking-tight">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/kryptwarden-icon.svg" alt="" width={24} height={24} className="dark:hidden" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/kryptwarden-icon-white.svg" alt="" width={24} height={24} className="hidden dark:block" />
      <span>
        KryptWarden <span className="text-fd-muted-foreground font-normal">Developers</span>
      </span>
    </span>
  );
}

export function baseOptions(): BaseLayoutProps {
  return {
    nav: { title: <Logo />, url: '/' },
    githubUrl: `https://github.com/${gitConfig.user}/${gitConfig.repo}`,
    links: [
      { text: 'Docs', url: '/docs', active: 'nested-url' },
      { text: 'Quickstart', url: '/docs/quickstart' },
      { text: 'SDK', url: '/docs/sdk', active: 'nested-url' },
      { text: 'API', url: '/docs/api', active: 'nested-url' },
      { text: 'Dashboard', url: links.dashboard, external: true },
    ],
  };
}
