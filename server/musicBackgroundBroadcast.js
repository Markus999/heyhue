const clients = new Set()

export function registerMusicBackgroundClient(res) {
  clients.add(res)
  return () => clients.delete(res)
}

export function broadcastMusicBackground(update) {
  if (clients.size === 0) return
  const payload = `data: ${JSON.stringify(update)}\n\n`
  for (const client of clients) client.write(payload)
}
