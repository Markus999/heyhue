import net from 'node:net'
import tls from 'node:tls'

function createSmtpReader(socket) {
  let buffer = ''
  let pending = null
  const onData = (chunk) => {
    buffer += chunk.toString('utf8')
    tryResolve()
  }
  socket.on('data', onData)
  function tryResolve() {
    if (!pending) return
    const lines = buffer.split('\r\n')
    const endIndex = lines.findIndex((line) => /^\d{3} /.test(line))
    if (endIndex === -1) return
    const reply = lines.slice(0, endIndex + 1).join('\n')
    buffer = ''
    const { resolve } = pending
    pending = null
    resolve(reply)
  }
  return {
    read: () => new Promise((resolve) => {
      pending = { resolve }
      tryResolve()
    }),
    detach: () => socket.off('data', onData),
  }
}

function expectCode(reply, code) {
  if (!reply.startsWith(String(code))) throw new Error(`SMTP server error (expected ${code}): ${reply}`)
}

async function sendCommand(socket, reader, command) {
  socket.write(`${command}\r\n`)
  return reader.read()
}

function dotStuff(text) {
  return text
    .split(/\r\n|\n/)
    .map((line) => (line.startsWith('.') ? `.${line}` : line))
    .join('\r\n')
}

export async function sendEmail({ host, port, username, password, from, to, subject, body }) {
  const implicitTls = Number(port) === 465
  let socket = implicitTls ? tls.connect({ host, port: Number(port) }) : net.connect({ host, port: Number(port) })

  await new Promise((resolve, reject) => {
    socket.once(implicitTls ? 'secureConnect' : 'connect', resolve)
    socket.once('error', reject)
  })

  let reader = createSmtpReader(socket)
  try {
    expectCode(await reader.read(), 220)

    let ehloReply = await sendCommand(socket, reader, 'EHLO heyhue.local')
    expectCode(ehloReply, 250)

    if (!implicitTls && /STARTTLS/i.test(ehloReply)) {
      expectCode(await sendCommand(socket, reader, 'STARTTLS'), 220)
      reader.detach()
      const upgraded = tls.connect({ socket, host })
      await new Promise((resolve, reject) => {
        upgraded.once('secureConnect', resolve)
        upgraded.once('error', reject)
      })
      socket = upgraded
      reader = createSmtpReader(socket)
      ehloReply = await sendCommand(socket, reader, 'EHLO heyhue.local')
      expectCode(ehloReply, 250)
    }

    expectCode(await sendCommand(socket, reader, 'AUTH LOGIN'), 334)
    expectCode(await sendCommand(socket, reader, Buffer.from(username, 'utf8').toString('base64')), 334)
    expectCode(await sendCommand(socket, reader, Buffer.from(password, 'utf8').toString('base64')), 235)

    expectCode(await sendCommand(socket, reader, `MAIL FROM:<${from}>`), 250)
    expectCode(await sendCommand(socket, reader, `RCPT TO:<${to}>`), 250)
    expectCode(await sendCommand(socket, reader, 'DATA'), 354)

    const message = [
      `From: ${from}`,
      `To: ${to}`,
      `Subject: ${subject}`,
      `Date: ${new Date().toUTCString()}`,
      'Content-Type: text/plain; charset=utf-8',
      '',
      dotStuff(body),
    ].join('\r\n')
    expectCode(await sendCommand(socket, reader, `${message}\r\n.`), 250)

    await sendCommand(socket, reader, 'QUIT').catch(() => {})
  } finally {
    socket.end()
  }
}

export const emailModule = {
  id: 'email',
  label: 'Email',
  setupHint:
    'Your own email account\'s SMTP details -- most providers call this "SMTP" or "mail client" settings. Gmail/Outlook and most others need an app-specific password here, not your real account password.',
  configSchema: [
    { key: 'smtpHost', label: 'SMTP host', type: 'text', required: true, scope: 'service', placeholder: 'e.g. smtp.gmail.com' },
    { key: 'smtpPort', label: 'SMTP port', type: 'text', required: true, scope: 'service', placeholder: '587 (STARTTLS) or 465 (implicit TLS)' },
    { key: 'smtpUsername', label: 'SMTP username', type: 'text', required: true, scope: 'service' },
    { key: 'smtpPassword', label: 'SMTP password', type: 'secret', required: true, scope: 'service' },
    { key: 'fromAddress', label: 'From address', type: 'text', required: true, scope: 'service' },
    { key: 'toAddress', label: 'To address', type: 'text', required: true },
    { key: 'subject', label: 'Subject', type: 'text' },
    { key: 'message', label: 'Message', type: 'text' },
  ],
  async send(config, context) {
    const body =
      config.message?.trim() ||
      JSON.stringify({ automation: context.automationName ?? null, event: context.item ?? null, triggeredAt: context.triggeredAt }, null, 2)
    await sendEmail({
      host: config.smtpHost,
      port: config.smtpPort,
      username: config.smtpUsername,
      password: config.smtpPassword,
      from: config.fromAddress,
      to: config.toAddress,
      subject: config.subject?.trim() || `HeyHue: ${context.automationName ?? 'automation'} fired`,
      body,
    })
  },
}
