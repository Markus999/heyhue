const clients = new Set()

export function registerOverlayClient(res) {
  clients.add(res)
  return () => clients.delete(res)
}

export function broadcastOverlay(message) {
  const payload = `data: ${JSON.stringify({ message })}\n\n`
  for (const client of clients) client.write(payload)
}
