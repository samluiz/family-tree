import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://samluiz.github.io',
  base: '/family-tree',
  output: 'static',
  trailingSlash: 'ignore',
  build: {
    assets: '_astro',
  },
  vite: {
    build: {
      target: 'es2020',
    },
  },
});
