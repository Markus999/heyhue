import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

try {
  require.resolve('newrelic/esm-loader.mjs')
  await import('newrelic/esm-loader.mjs')
} catch (err) {
  if (err.code !== 'MODULE_NOT_FOUND' && err.code !== 'ERR_MODULE_NOT_FOUND') throw err
}
