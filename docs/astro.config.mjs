// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import { mkdirSync, writeFileSync } from 'node:fs';
import { faviconHref } from './src/lib/app-icon.mjs';
import { REDIRECTS, appManifest } from './src/site.ts';

/**
 * Files written from src/site.ts at build: the short addresses as the host's
 * `_redirects`, and the newest app as `/app/latest.json`.
 */
const generated = {
  name: 'cantor-generated',
  hooks: {
    'astro:build:done': ({ dir }) => {
      const lines = Object.entries(REDIRECTS).map(([from, to]) => `${from} ${to} 302`);
      writeFileSync(new URL('_redirects', dir), `${lines.join('\n')}\n`);
      mkdirSync(new URL('app/', dir), { recursive: true });
      writeFileSync(new URL('app/latest.json', dir), `${JSON.stringify(appManifest(), null, 2)}\n`);
    },
  },
};

// cantorfm.com: the landing (src/pages/index.astro) and the docs under /docs,
// which Starlight renders from Markdown in src/content/docs/docs/.
export default defineConfig({
  site: 'https://cantorfm.com',
  integrations: [
    generated,
    starlight({
      title: 'Cantor',
      description: 'Songs made on your own computer, kept on your phone.',
      favicon: faviconHref(),
      customCss: ['./src/styles/fonts.css', './src/styles/tokens.css', './src/styles/theme.css'],
      components: {
        SiteTitle: './src/components/starlight/SiteTitle.astro',
        PageTitle: './src/components/starlight/PageTitle.astro',
        PageSidebar: './src/components/starlight/PageSidebar.astro',
        Pagination: './src/components/starlight/Pagination.astro',
      },
      social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/ckadirt/Cantor' }],
      editLink: { baseUrl: 'https://github.com/ckadirt/Cantor/edit/main/docs/' },
      sidebar: [
        {
          label: 'Start here',
          items: [
            { slug: 'docs' },
            { slug: 'docs/start' },
          ],
        },
        {
          label: 'The node',
          items: [
            { slug: 'docs/node', label: 'Overview' },
            {
              label: 'Running',
              items: ['status', 'start', 'stop', 'restart', 'logs', 'run'].map((c) => `docs/node/${c}`),
            },
            {
              label: 'Models',
              items: [
                ...['pull', 'list', 'rm', 'backends'].map((c) => `docs/node/${c}`),
                {
                  label: 'Model guides',
                  items: ['acestep', 'levo2', 'minimax-music3', 'yue2'].map((model) => `docs/models/${model}`),
                },
              ],
            },
            {
              label: 'Phones',
              items: ['pair', 'pairings', 'revoke', 'rename'].map((c) => `docs/node/${c}`),
            },
            { label: 'Making', items: ['docs/node/generate', 'docs/node/queue'] },
            { label: 'Updating', items: ['docs/node/upgrade'] },
            { slug: 'docs/node/files' },
          ],
        },
      ],
    }),
  ],
  vite: {
    // The art is the app's own geometry, imported from cantor/src.
    server: { fs: { allow: ['..'] } },
  },
});
