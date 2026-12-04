import { clientBundle } from '../../client/tsdown.client.ts'

// The Node halves are emitted by tsc (`lib/types`); the browser face compiles
// through the shared client-bundle preset like every other Client plugin.
export default clientBundle(import.meta.dirname, ['lib/types/index.js'])
