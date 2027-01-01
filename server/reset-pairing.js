import { setSetting } from './db.js'

setSetting('pairingRequired', false)
console.log('Pairing requirement turned off. The app is reachable without a token again.')
console.log('Turn it back on from Settings -> Security whenever you\'re ready -- a browser that')
console.log('already had the old pairing link will still work, unless you regenerate it there.')
