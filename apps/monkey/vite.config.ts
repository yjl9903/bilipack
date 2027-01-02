import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';
import monkey, { npmCdn, type ImportDependency } from 'vite-plugin-monkey';
import { checkArtifact } from './plugins/check-artifact.ts';

import pkg from './package.json' with { type: 'json' };

const mediaInfoWasm = `https://cdn.jsdelivr.net/npm/mediainfo.js@${pkg.dependencies['mediainfo.js']}/dist/MediaInfoModule.wasm`;
const shiki: ImportDependency = {
  url: {
    resolve: ({ name, version, importName }) =>
      `https://esm.sh/${name}@${version}${importName.slice(name.length)}`
  }
};

export default defineConfig({
  define: { __MEDIAINFO_WASM_URL__: JSON.stringify(mediaInfoWasm) },
  optimizeDeps: { exclude: ['bilipack'] },
  plugins: [
    vue(),
    // Vitest shares Vue transforms but does not need userscript tooling.
    !process.env.VITEST &&
      monkey({
        entry: 'src/main.ts',
        userscript: {
          name: 'Bilipack',
          namespace: 'https://github.com/yjl9903/bilipack',
          author: 'OneKuma',
          homepageURL: 'https://github.com/yjl9903/bilipack',
          supportURL: 'https://github.com/yjl9903/bilipack/issues',
          updateURL:
            'https://github.com/yjl9903/bilipack/releases/latest/download/bilipack.meta.js',
          downloadURL:
            'https://github.com/yjl9903/bilipack/releases/latest/download/bilipack.user.js',
          description: '让 AI Agent 将素材与文案整理成视频包，用 Bilipack 一次导入 B 站投稿',
          match: ['https://member.bilibili.com/*'],
          'run-at': 'document-idle',
          noframes: true,
          // Without an explicit list, the dev installer requests every GM permission.
          grant: []
        },
        devNamePrefix: 'dev: ',
        scriptFile: 'bilipack.user.js',
        metaFile: true,
        externalGlobals: {
          vue: npmCdn.npmmirror({ name: 'Vue', path: 'dist/vue.runtime.global.prod.js' }),
          diff: npmCdn.npmmirror({ name: 'Diff', path: 'dist/diff.js' })
        },
        externalImports: {
          'mediainfo.js': npmCdn.jsdelivr({ path: 'dist/esm-bundle/index.min.js' }),
          'shiki/core': shiki,
          'shiki/engine/javascript': shiki,
          'shiki/langs/toml.mjs': shiki,
          'shiki/themes/github-light.mjs': shiki
        }
      }),
    !process.env.VITEST && checkArtifact()
  ],
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.ts'],
    setupFiles: ['./test/setup.ts']
  }
});
