import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://family.samluiz.com',
  base: '/',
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
