'use strict'
try {
  require.resolve('newrelic')
  require('newrelic')
} catch (err) {
  if (err.code !== 'MODULE_NOT_FOUND') throw err
  console.log('[heyhue-server] New Relic backend monitoring not installed -- skipping (see README.md to enable it)')
}
