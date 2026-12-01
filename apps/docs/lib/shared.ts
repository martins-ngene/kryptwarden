import { createGetUrl } from 'fumadocs-core/source';

export const appName = 'KryptWarden Developers';
export const docsRoute = '/docs';
export const docsImageRoute = '/og/docs';
export const siteUrl = 'https://developers.kryptwarden.xyz';

export const links = {
  app: 'https://www.kryptwarden.xyz',
  dashboard: 'https://www.kryptwarden.xyz/dashboard',
  npm: 'https://www.npmjs.com/package/@kryptwarden/sdk',
  github: 'https://github.com/martins-ngene/kryptwarden',
};

export const gitConfig = {
  user: 'martins-ngene',
  repo: 'kryptwarden',
  branch: 'main',
  contentDir: 'apps/docs/content/docs',
};

const getImageUrl = createGetUrl(docsImageRoute);

export function getPageImageUrl(page: { slugs: string[]; locale?: string }) {
  const segments = [...page.slugs, 'image.png'];

  return { segments, url: getImageUrl(segments, page.locale) };
}
