import { clientBundle } from '../../client/tsdown.client.ts'

// The scaffold's Node halves are emitted by tsc (`lib/types`), and its
// browser face compiles through the shared client-bundle preset like every
// other Client plugin; without this config the root tsdown run would apply
// the default `lib/types/{index,startup}.js` entry to this package.
export default clientBundle(import.meta.dirname, ['lib/types/index.js'])
