const clients = new Set()

export function registerEntertainmentPreviewClient(res) {
  clients.add(res)
  return () => clients.delete(res)
}

export function broadcastEntertainmentPreview(updates) {
  if (clients.size === 0 || updates.length === 0) return
  const payload = `data: ${JSON.stringify({ updates })}\n\n`
  for (const client of clients) client.write(payload)
}
