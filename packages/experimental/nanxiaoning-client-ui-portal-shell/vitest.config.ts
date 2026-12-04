import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import tsconfigPaths from 'vite-tsconfig-paths'
import { defineConfig } from 'vitest/config'
import { standardDecoratorPlugin } from '../../../vitest.shared.ts'

// React is a platform external in the production bundle, so this package does
// not link it under its own node_modules. Vitest needs a concrete entry: resolve
// the workspace copy through a package that declares the same React peer.
const reactRequire = createRequire(fileURLToPath(new URL('../../client/ui-schedule/package.json', import.meta.url)))

export default defineConfig({
  root: import.meta.dirname,
  plugins: [
    standardDecoratorPlugin(),
    tsconfigPaths({ projects: [fileURLToPath(new URL('../../../tsconfig.base.json', import.meta.url))] }),
  ],
  resolve: {
    alias: {
      react: reactRequire.resolve('react'),
    },
  },
  test: {
    include: ['tests/**/*.spec.ts'],
  },
})
