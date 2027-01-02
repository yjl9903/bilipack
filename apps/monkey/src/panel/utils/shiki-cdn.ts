export async function loadHighlighter() {
  const [core, engine, language, theme] = await Promise.all([
    import('shiki/core'),
    import('shiki/engine/javascript'),
    import('shiki/langs/toml.mjs'),
    import('shiki/themes/github-light.mjs')
  ]);
  return core.createHighlighterCoreSync({
    langs: [language.default],
    themes: [theme.default],
    engine: engine.createJavaScriptRegexEngine()
  });
}
