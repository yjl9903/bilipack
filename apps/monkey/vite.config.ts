import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';
import monkey from 'vite-plugin-monkey';
import { checkArtifact } from './plugins/check-artifact.ts';
import { nativeShikiImport } from './plugins/native-shiki-import.ts';

import pkg from './package.json' with { type: 'json' };

const externalRequires = new Set<string>();
const mediaInfoWasm = `https://cdn.jsdelivr.net/npm/mediainfo.js@${pkg.dependencies['mediainfo.js']}/dist/MediaInfoModule.wasm`;
function libraryUrl(name: string, version: string, file: string) {
  const url = `https://registry.npmmirror.com/${name}/${version}/files/dist/${file}`;
  externalRequires.add(url);
  return url;
}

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
          version: pkg.version,
          updateURL:
            'https://github.com/yjl9903/bilipack/releases/latest/download/bilipack.meta.js',
          downloadURL:
            'https://github.com/yjl9903/bilipack/releases/latest/download/bilipack.user.js',
          description: '让 AI Agent 将素材与文案整理成视频包，用 Bilipack 一次导入 B 站投稿',
          match: ['https://member.bilibili.com/*'],
          'run-at': 'document-idle',
          noframes: true
        },
        server: { open: false, prefix: (name) => `dev: ${name}`, mountGmApi: false },
        build: {
          fileName: 'bilipack.user.js',
          metaFileName: true,
          autoGrant: true,
          systemjs: 'inline',
          externalGlobals: {
            vue: ['Vue', (version) => libraryUrl('vue', version, 'vue.runtime.global.prod.js')],
            diff: ['Diff', (version) => libraryUrl('diff', version, 'diff.js')],
            'mediainfo.js': [
              'MediaInfo',
              (version) => libraryUrl('mediainfo.js', version, 'umd/index.min.js')
            ]
          }
        }
      }),
    !process.env.VITEST && nativeShikiImport(),
    !process.env.VITEST && checkArtifact(pkg.version, externalRequires, mediaInfoWasm)
  ],
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.ts'],
    setupFiles: ['./test/setup.ts']
  }
});
