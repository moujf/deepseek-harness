import { defineConfig } from 'tsdown'

// Same shape as the official bundle packages (e.g. cot-translation-bundle):
// one inert Node entry; runtime rows live in cordis.patch.yml.
export default defineConfig({ entry: ['lib/types/index.js'], outDir: 'lib', format: ['esm'], platform: 'node', target: 'es2024', fixedExtension: false, dts: false, clean: false })
