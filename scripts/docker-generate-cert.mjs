#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const certsDir = path.join(__dirname, '..', 'certs')
const certFile = path.join(certsDir, 'dev-cert.pem')
const keyFile = path.join(certsDir, 'dev-key.pem')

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
  if (existsSync(certFile) && existsSync(keyFile)) {
    console.log('[docker-generate-cert] Certificate already exists -- leaving it as-is.')
    return
  }

  mkdirSync(certsDir, { recursive: true })
  const lanIps = lanIpv4Addresses()
  const sanEntries = ['DNS:localhost', 'IP:127.0.0.1', ...lanIps.map((ip) => `IP:${ip}`)]
  if (lanIps.length === 0) {
    console.warn('[docker-generate-cert] No LAN IP found -- generating a localhost-only certificate.')
  }

  console.log(`[docker-generate-cert] Generating a self-signed certificate for: ${sanEntries.join(', ')}`)
  execFileSync('openssl', [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-keyout',
    keyFile,
    '-out',
    certFile,
    '-days',
    '825',
    '-subj',
    '/CN=heyhue',
    '-addext',
    `subjectAltName=${sanEntries.join(',')}`,
  ])
  console.log('[docker-generate-cert] Done. Every new client device will see one certificate-warning click-through, same as the bridge\'s own.')
}

main()
