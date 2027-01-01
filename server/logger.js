import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { reportError } from './newrelicIntegration.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const LOG_DIR = path.join(__dirname, 'data', 'logs')
const LOG_FILE = path.join(LOG_DIR, 'error.log')

function appendLine(line) {
  fs.appendFile(LOG_FILE, line + '\n', () => {})
}

function formatArgs(args) {
  return args
    .map((arg) => (arg instanceof Error ? (arg.stack ?? arg.message) : typeof arg === 'string' ? arg : JSON.stringify(arg)))
    .join(' ')
}

function errorFromArgs(args) {
  return args.find((arg) => arg instanceof Error) ?? new Error(formatArgs(args))
}

export function installErrorLogging() {
  fs.mkdirSync(LOG_DIR, { recursive: true })

  const originalConsoleError = console.error.bind(console)
  console.error = (...args) => {
    originalConsoleError(...args)
    appendLine(`[${new Date().toISOString()}] ${formatArgs(args)}`)
    reportError(errorFromArgs(args))
  }

  process.on('uncaughtException', (err) => {
    console.error('[uncaughtException]', err)
  })

  process.on('unhandledRejection', (reason) => {
    console.error('[unhandledRejection]', reason)
  })

  process.on('warning', (warning) => {
    appendLine(`[${new Date().toISOString()}] [warning] ${warning.stack ?? warning.message}`)
  })
}
