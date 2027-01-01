#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const certsDir = path.join(__dirname, '..', 'certs')

function fail(message) {
  console.error(`\n✗ ${message}\n`)
  process.exit(1)
}

function checkMkcertInstalled() {
  try {
    execFileSync('mkcert', ['-version'], { stdio: 'ignore' })
  } catch {
    fail(
      'mkcert is not installed or not on PATH.\n\n' +
        '  Arch Linux:  sudo pacman -S mkcert\n' +
        '  macOS:       brew install mkcert\n' +
        '  Debian/Ubuntu: sudo apt install mkcert  (or see the project README)\n' +
        '  Windows:     choco install mkcert  (or see the project README)\n\n' +
        'Full instructions: https://github.com/FiloSottile/mkcert#installation',
    )
  }
}

function lanIpv4Addresses() {
  const addresses = []
  for (const iface of Object.values(networkInterfaces())) {
    for (const addr of iface ?? []) {
      if (addr.family === 'IPv4' && !addr.internal) addresses.push(addr.address)
    }
  }
  return addresses
}

function main() {
  checkMkcertInstalled()

  console.log('Installing the local mkcert CA (may ask for your password)...')
  const install = spawnSync('mkcert', ['-install'], { stdio: 'inherit' })
  if (install.status !== 0) {
    console.warn(
      '\n⚠ mkcert -install did not complete (see its output above) -- continuing to generate the ' +
        'certificate anyway, but browsers will show an untrusted-certificate warning until you ' +
        'run `mkcert -install` successfully (it may need sudo/admin rights).\n',
    )
  }

  const lanIps = lanIpv4Addresses()
  if (lanIps.length === 0) {
    console.warn(
      '⚠ No LAN IP address found (not connected to a network?) -- generating a cert for ' +
        'localhost only. Re-run this script once connected if you want phone/LAN access.',
    )
  }

  mkdirSync(certsDir, { recursive: true })
  const certFile = path.join(certsDir, 'dev-cert.pem')
  const keyFile = path.join(certsDir, 'dev-key.pem')
  const names = ['localhost', '127.0.0.1', '::1', ...lanIps]

  console.log(`\nGenerating a certificate for: ${names.join(', ')}`)
  const gen = spawnSync('mkcert', ['-cert-file', certFile, '-key-file', keyFile, ...names], {
    stdio: 'inherit',
  })
  if (gen.status !== 0 || !existsSync(certFile)) {
    fail('mkcert failed to generate a certificate -- see its output above.')
  }

  const caRoot = execFileSync('mkcert', ['-CAROOT'], { encoding: 'utf8' }).trim()

  console.log(`
✓ HTTPS is set up for this machine. Restart \`npm run dev\` and the backend (\`server/\`) to pick
  it up.

To use HeyHue from a phone or other device on the same network, that device also needs to
trust the mkcert CA -- otherwise it'll see an untrusted-certificate warning of its own. The CA's
public certificate (safe to share, contains no private key) is at:

  ${path.join(caRoot, 'rootCA.pem')}

Get that file onto the other device (AirDrop, email, a quick temporary local web server -- ask
your assistant if unsure) and install it as a trusted root certificate. The exact steps differ by
OS (Android: Settings > Security > Encryption > Install a certificate > CA certificate. iOS:
AirDrop/download it, install the resulting profile in Settings, then separately enable full trust
for it under Settings > General > About > Certificate Trust Settings).
`)
}

main()
