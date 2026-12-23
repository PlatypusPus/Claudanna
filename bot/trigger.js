// Decides whether a WhatsApp message is an @claude request from the account owner.
const MAX_AGE_S = 60
const MAX_CHARS = 4000

export function checkTrigger(msg, { startedAt, now, handled }) {
  const { key, message } = msg
  if (key?.fromMe !== true || !key.id || !key.remoteJid) return null
  // Statuses, broadcasts and channels are publishing, not chats.
  if (/@(broadcast|newsletter)$/.test(key.remoteJid)) return null
  if (handled.has(key.id)) return null

  const ts = Number(msg.messageTimestamp)
  if (!(ts >= startedAt && now - ts <= MAX_AGE_S)) return null

  // Only plain text counts. Edits arrive wrapped in other types, so they are ignored.
  const m = message?.ephemeralMessage?.message ?? message
  const text = m?.conversation || m?.extendedTextMessage?.text
  const ctx = m?.extendedTextMessage?.contextInfo
  if (!text || ctx?.isForwarded || ctx?.forwardingScore > 0) return null

  const question = /^@claude +(\S.*)$/is.exec(text.trim())?.[1]
  if (!question) return null
  const command = /^(on|off)$/i.test(question) ? question.toLowerCase() : null
  return {
    id: key.id,
    jid: key.remoteJid,
    command,
    question: question.slice(0, MAX_CHARS),
    quoted: quotedText(ctx?.quotedMessage).slice(0, MAX_CHARS),
    expiration: ctx?.expiration || undefined
  }
}

function quotedText(q) {
  q = q?.ephemeralMessage?.message ?? q
  return q?.conversation || q?.extendedTextMessage?.text || q?.imageMessage?.caption ||
    q?.videoMessage?.caption || q?.documentWithCaptionMessage?.message?.documentMessage?.caption || ''
}
