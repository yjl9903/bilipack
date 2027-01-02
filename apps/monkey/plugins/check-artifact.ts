import assert from 'node:assert/strict';
import type { Plugin } from 'vite';
import pkg from '../package.json' with { type: 'json' };

export function checkArtifact(): Plugin {
  const { version, dependencies } = pkg;
  return {
    name: 'bilipack:check-artifact',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      // Validate after vite-plugin-monkey emits the userscript and metadata.
      order: 'post',
      handler(_options, bundle) {
        const readArtifact = (fileName: string) => {
          const output = Object.values(bundle).find((file) => file.fileName === fileName);
          assert(output, `Missing artifact: ${fileName}`);
          return output.type === 'chunk'
            ? output.code
            : typeof output.source === 'string'
              ? output.source
              : new TextDecoder().decode(output.source);
        };
        const code = readArtifact('bilipack.user.js');
        const meta = readArtifact('bilipack.meta.js');
        const header = code.match(/^\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==/)?.[0];
        assert(header, 'Missing userscript metadata');
        assert.equal(meta.trim(), header.trim());
        assert.match(header, /@name\s+Bilipack\s*$/m);
        assert(!header.includes('file://'), 'Unexpected local path in release metadata');
        assert.match(header, new RegExp('@version\\s+' + version.replaceAll('.', '\\.')));
        assert.deepEqual(
          [...header.matchAll(/@match\s+([^\r\n]+)/g)].map(([, url]) => url.trim()),
          ['https://member.bilibili.com/*'],
          'Unexpected userscript match scope'
        );
        assert(
          [...header.matchAll(/@grant\s+([^\n]+)/g)].every(([, grant]) => grant.trim() === 'none'),
          'Unexpected GM permission'
        );
        assert.match(header, /@noframes/);
        for (const [key, file] of [
          ['updateURL', 'bilipack.meta.js'],
          ['downloadURL', 'bilipack.user.js']
        ]) {
          const values: RegExpMatchArray[] = [
            ...header.matchAll(new RegExp(`@${key}\\s+([^\\r\\n]+)`, 'g'))
          ];
          assert.equal(values.length, 1, `Expected one @${key}`);
          assert.equal(
            values[0][1].trim(),
            `https://github.com/yjl9903/bilipack/releases/latest/download/${file}`
          );
        }
        assert(!/@(?:resource|connect)\s/.test(header), 'Unexpected remote resource or permission');
        const requires = [...header.matchAll(/@require\s+([^\r\n]+)/g)].map(([, url]) =>
          url.trim()
        );
        const mirror = 'https://registry.npmmirror.com';
        assert.deepEqual(
          requires.toSorted(),
          [
            `${mirror}/vue/${dependencies.vue}/files/dist/vue.runtime.global.prod.js`,
            `${mirror}/diff/${dependencies.diff}/files/dist/diff.js`
          ].toSorted(),
          'Unexpected external libraries'
        );
        const mediaInfo = `https://cdn.jsdelivr.net/npm/mediainfo.js@${dependencies['mediainfo.js']}/dist`;
        assert(
          code.includes(`${mediaInfo}/MediaInfoModule.wasm`),
          'Missing pinned MediaInfo WASM URL'
        );
        const shiki = `https://esm.sh/shiki@${dependencies.shiki}`;
        const imports = [...code.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)];
        assert.deepEqual(
          imports.map(([, url]) => url).toSorted(),
          [
            `${mediaInfo}/esm-bundle/index.min.js`,
            `${shiki}/core`,
            `${shiki}/engine/javascript`,
            `${shiki}/langs/toml.mjs`,
            `${shiki}/themes/github-light.mjs`
          ].toSorted(),
          'Expected native imports for the pinned MediaInfo and Shiki modules'
        );
        assert(
          !/System\.register|class ShikiError|var ShikiError/.test(code),
          'Unexpected SystemJS loader or inline Shiki runtime'
        );
        assert(
          !/localhost|127\.0\.0\.1|@vite\/client|node:(?:fs|path|crypto)|unsafeWindow/.test(code),
          'Unexpected development or Node dependency'
        );
        console.log('Userscript metadata, permissions and bundled artifact verified');
      }
    }
  };
}
