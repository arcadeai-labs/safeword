import path from 'node:path';

import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';
import mermaid from 'astro-mermaid';

const __dirname = import.meta.dirname;
const site = 'https://arcadeai-labs.github.io';
const socialImage = `${site}/safeword/og.png`;
const socialImageAlt = "Safeword: Your agent doesn't get to finish until the tests pass.";

export default defineConfig({
  site,
  base: '/safeword',
  vite: {
    cacheDir: path.resolve(__dirname, 'node_modules/.vite'),
    ssr: {
      // Keep Sätteri in its package so its platform-specific optional dependency
      // resolves relative to the package instead of the prerender bundle.
      external: ['satteri'],
    },
  },
  integrations: [
    // Must come before starlight so it processes ```mermaid fences first.
    mermaid({
      theme: 'neutral',
      autoTheme: false,
      enableLog: false,
      // Keep labels at their natural size; custom.css lets a wide diagram scroll.
      mermaidConfig: {
        fontFamily: "'IBM Plex Sans', sans-serif",
        flowchart: { useMaxWidth: false, wrappingWidth: 280 },
      },
    }),
    starlight({
      title: 'Safeword',
      customCss: ['./src/styles/custom.css'],
      components: {
        Footer: './src/components/footer.astro',
        Header: './src/components/header.astro',
        ThemeProvider: './src/components/theme-provider.astro',
        ThemeSelect: './src/components/theme-select.astro',
      },
      expressiveCode: {
        themes: ['github-dark-default'],
        useStarlightUiThemeColors: false,
        styleOverrides: {
          borderRadius: '6px',
          borderWidth: '0px',
          codeBackground: '#000',
          codeFontFamily: "'Monaspace Krypton', monospace",
          codePaddingBlock: '1.5rem',
          codePaddingInline: '1.25rem',
          frames: { terminalBackground: '#000', frameBoxShadowCssValue: 'none' },
        },
      },
      description:
        'The first coding agent discipline system for Claude Code, Codex, OpenCode, Grok Build, and Antigravity',
      head: [
        // Open Graph
        { tag: 'meta', attrs: { property: 'og:type', content: 'website' } },
        {
          tag: 'meta',
          attrs: {
            property: 'og:title',
            content: 'Safeword - The first coding agent discipline system',
          },
        },
        {
          tag: 'meta',
          attrs: {
            property: 'og:description',
            content:
              "Your agent doesn't get to finish until the tests pass. Discipline for Claude Code, Codex, OpenCode, Grok Build, and Antigravity.",
          },
        },
        {
          tag: 'meta',
          attrs: { property: 'og:site_name', content: 'Safeword' },
        },
        { tag: 'meta', attrs: { property: 'og:image', content: socialImage } },
        { tag: 'meta', attrs: { property: 'og:image:width', content: '1200' } },
        { tag: 'meta', attrs: { property: 'og:image:height', content: '630' } },
        { tag: 'meta', attrs: { property: 'og:image:alt', content: socialImageAlt } },
        // Twitter
        { tag: 'meta', attrs: { name: 'twitter:image', content: socialImage } },
        { tag: 'meta', attrs: { name: 'twitter:image:alt', content: socialImageAlt } },
        {
          tag: 'meta',
          attrs: { name: 'twitter:card', content: 'summary_large_image' },
        },
        {
          tag: 'meta',
          attrs: {
            name: 'twitter:title',
            content: 'Safeword - Coding agent discipline system',
          },
        },
        {
          tag: 'meta',
          attrs: {
            name: 'twitter:description',
            content: "Your agent doesn't get to finish until the tests pass.",
          },
        },
      ],
      social: [
        {
          icon: 'github',
          label: 'GitHub',
          href: 'https://github.com/arcadeai-labs/safeword',
        },
      ],
      sidebar: [
        { label: 'Quick Start', slug: 'getting-started/quick-start' },
        { label: 'The Workflow', slug: 'getting-started/workflow' },
        { label: 'FAQ', slug: 'getting-started/faq' },
        {
          label: 'Reference',
          items: [
            { label: 'CLI', slug: 'reference/cli' },
            { label: 'Hooks & Skills', slug: 'reference/hooks-and-skills' },
            { label: 'Configuration', slug: 'reference/configuration' },
          ],
        },
      ],
      editLink: {
        baseUrl: 'https://github.com/arcadeai-labs/safeword/edit/main/packages/website/',
      },
    }),
  ],
});
