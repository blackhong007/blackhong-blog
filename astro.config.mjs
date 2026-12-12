// @ts-check

import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import { defineConfig } from 'astro/config';

// https://astro.build/config
export default defineConfig({
	site: process.env.SITE_URL || 'https://blackhong.com',
	integrations: [mdx(), sitemap({ filter: url => !/^\/(admin|subscription)\/?$/.test(new URL(url).pathname) })],
});
