// @claude WhatsApp bot.
//   node bot.js link +<number>   link this machine as a WhatsApp device, then exit
//   node bot.js                  run. BOT_SEND: unset = dry run, "self", "all", or comma-separated chat JIDs
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import makeWASocket, { Browsers, DisconnectReason, generateMessageIDV2, makeCacheableSignalKeyStore, useMultiFileAuthState } from 'baileys'
import pino from 'pino'
import { askClaude } from './claude.js'
import { chatHistory, summaryCount } from './history.js'
import { checkTrigger } from './trigger.js'

process.umask(0o077)
const DIR = `${homedir()}/.local/share/claude-mention-bot`
const STATE = `${DIR}/state.json`
const MAX_REPLIES_PER_HOUR = 20
const MAX_REPLY_CHARS = 1500
const SEND = process.env.BOT_SEND ?? ''
const linkNumber = process.argv[2] === 'link' ? (process.argv[3] ?? '').replace(/\D/g, '') : null
const startedAt = Math.floor(Date.now() / 1000)
const logger = pino({ level: 'silent' }) // Baileys logs can contain message content
const log = (...a) => console.log(new Date().toISOString(), ...a)

// handled holds IDs already seen and IDs the bot sent. Entries older than 60 s
// can never trigger again, so keeping the last 500 is plenty.
const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : { enabled: true, handled: [], replies: [] }
const handled = new Set(state.handled)
function save() {
  state.handled = [...handled].slice(-500)
  writeFileSync(`${STATE}.tmp`, JSON.stringify(state))
  renameSync(`${STATE}.tmp`, STATE)
}

const sent = new Map() // recent replies, so WhatsApp can ask for a resend
let sock
let queue = Promise.resolve()

const bare = jid => jid?.replace(/:\d+(?=@)/, '')
function maySend(jid) {
  if (SEND === 'all') return true
  if (SEND === 'self') return [sock.user?.id, sock.user?.lid].map(bare).includes(bare(jid))
  return SEND.split(',').includes(jid)
}

async function reply(t, msg, text) {
  if (!maySend(t.jid)) return log('dry run: would reply', t.jid, `${text.length} chars`)
  const id = generateMessageIDV2(sock.user?.id)
  handled.add(id) // recorded before sending, so the bot never answers itself
  save()
  const full = `[Claude] ${text.replaceAll('**', '*')}` // WhatsApp bold is *one star*
  const body = full.length > MAX_REPLY_CHARS ? full.slice(0, MAX_REPLY_CHARS - 1) + '…' : full
  const m = await sock.sendMessage(t.jid, { text: body }, { quoted: msg, messageId: id, ephemeralExpiration: t.expiration })
  sent.set(id, m?.message)
  if (sent.size > 50) sent.delete(sent.keys().next().value)
  log('replied', t.jid)
}

// The message server files direct chats under phone numbers, while WhatsApp may use a @lid address.
async function chatAddresses({ remoteJid, remoteJidAlt }) {
  if (!remoteJid.endsWith('@lid')) return [remoteJid]
  const pn = await sock.signalRepository.lidMapping.getPNForLID(remoteJid)
  return [...new Set([pn, remoteJidAlt].map(bare).filter(j => j?.endsWith('@s.whatsapp.net')))]
}

async function answer(t, msg) {
  if (!state.enabled) return
  let text
  try {
    const count = summaryCount(t)
    const history = count ? await chatHistory(await chatAddresses(msg.key), t.id, count) : ''
    text = count && !history ? 'I have no saved messages from this chat to summarize.'
      : await askClaude(count ? 'Summarize this chat.' : t.question, { quoted: t.quoted, history })
  } catch (e) {
    log(e.message)
    text = "Sorry, I couldn't answer that."
  }
  if (state.enabled) await reply(t, msg, text) // it may have been switched off meanwhile
}

function onMessage(msg) {
  const now = Math.floor(Date.now() / 1000)
  const t = checkTrigger(msg, { startedAt, now, handled })
  if (!t) return
  handled.add(t.id) // before answering: a crash means no answer, never two
  let job
  if (t.command) {
    state.enabled = t.command === 'on'
    log('switched', t.command)
    job = () => reply(t, msg, `Switched ${t.command}.`)
  } else if (state.enabled) {
    state.replies = state.replies.filter(s => now - s < 3600)
    if (state.replies.length >= MAX_REPLIES_PER_HOUR) log('hourly limit reached, ignoring', t.jid)
    else {
      state.replies.push(now)
      job = () => answer(t, msg)
    }
  }
  save()
  if (job) queue = queue.then(job).catch(() => log('reply failed')) // one at a time
}

async function start() {
  const auth = await useMultiFileAuthState(`${DIR}/auth`)
  if (!auth.state.creds.registered && !auth.state.creds.me && !linkNumber) {
    log('not linked: run  node bot.js link +<number>')
    process.exit(0)
  }
  sock = makeWASocket({
    auth: { creds: auth.state.creds, keys: makeCacheableSignalKeyStore(auth.state.keys, logger) },
    logger,
    browser: Browsers.ubuntu('Chrome'),
    markOnlineOnConnect: false, // keep phone notifications working
    shouldSyncHistoryMessage: () => false,
    getMessage: async key => sent.get(key.id)
  })
  sock.ev.on('creds.update', auth.saveCreds)
  let asked = false
  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (qr && linkNumber && !asked) {
      asked = true
      try {
        const code = await sock.requestPairingCode(linkNumber)
        console.log(`\nPairing code: ${code}\nWhatsApp > Linked devices > Link a device > Link with phone number instead\n`)
      } catch { log('could not get a pairing code; wait a minute and try again'); process.exit(1) }
    }
    if (connection === 'open') {
      log('connected; sending:', SEND || 'nothing (dry run)', '; bot is', state.enabled ? 'on' : 'off')
      if (linkNumber) {
        console.log('Linked. Finishing up for 15 seconds, please wait...')
        setTimeout(() => process.exit(0), 15_000)
      }
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode
      if (code === DisconnectReason.loggedOut) { log('logged out by WhatsApp; link again'); process.exit(0) }
      log('connection closed', code, '- reconnecting')
      setTimeout(start, code === DisconnectReason.restartRequired ? 0 : 5000)
    }
  })
  sock.ev.on('messages.upsert', ({ messages, requestId }) => {
    if (!linkNumber && !requestId) messages.forEach(onMessage) // requestId = resend of an old message
  })
}

if (linkNumber !== null && linkNumber.length < 8) {
  console.log('usage: node bot.js link +<number with country code>')
  process.exit(1)
}
await start()
