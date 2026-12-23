# Claudanna

Use WhatsApp through Claude, from a small Linux machine at home.

There are two separate parts, each linked to WhatsApp as its own device:

1. **WhatsApp for Claude Code.** Claude can read and summarize chats, and send messages after you approve each one. You use it from a terminal, or from your phone with Remote Control.
2. **The `@claude` bot.** Type `@claude explain recursion` in any WhatsApp chat and a reply appears there. Only the account owner can trigger it.

```
Phone / browser ── Remote Control ──> Claude Code (~/whatsapp)
                                          │ asks before every send
                                          ▼
                            mcp-whatsapp on 127.0.0.1:8765 ──> WhatsApp

You type "@claude ..." ──> bot (Baileys) ──> claude -p, no tools ──> reply in the same chat
```

Neither part opens a port to the network or the internet.

> Both parts use unofficial WhatsApp clients. That may break WhatsApp's terms and could get an account restricted. Messages Claude reads, and text you send or quote to `@claude`, go to Anthropic for processing.

## What is in this repository

| Path | Purpose |
|---|---|
| `server/whatsapp-mcp.service` | systemd user service for the WhatsApp server |
| `whatsapp/CLAUDE.md` | Rules Claude follows in the WhatsApp folder |
| `whatsapp/.claude/settings.json` | Which tools run freely and which must ask |
| `bot/` | The `@claude` bot, its tests and its service |

The WhatsApp server itself is [Sealjay/mcp-whatsapp](https://github.com/Sealjay/mcp-whatsapp) and is not copied here.

## What we used

Debian 13 on an old x86_64 laptop with 6 GB of memory, running from a USB stick. Versions: mcp-whatsapp v0.10.1, Go 1.27.5, Node.js 26.15.1, Baileys 7.2.4, Claude Code 2.1.357 with a Pro subscription.

## Part 1: WhatsApp for Claude Code

### Build the server

```bash
sudo apt-get install -y build-essential git tmux curl
```

Install Go from https://go.dev/dl/ and check its SHA-256 before unpacking. We put it in `~/.local/go`, which needs no `sudo`. Then:

```bash
mkdir -p ~/src && cd ~/src
git clone https://github.com/Sealjay/mcp-whatsapp.git
cd mcp-whatsapp && git checkout v0.10.1
export PATH=$HOME/.local/go/bin:$PATH
export GOCACHE=/tmp/go-build   # spares the USB stick when /tmp is in memory
make build
```

Before building, we read the server's own network code. We found no telemetry, and nothing sent anywhere except WhatsApp by default. Transcription, link previews and media transfer can contact other places, so they stay off. We did not audit its dependencies.

### Start it read-only and link WhatsApp

```bash
install -d -m 700 ~/.local/share/whatsapp-mcp
mkdir -p ~/.config/systemd/user
cp server/whatsapp-mcp.service ~/.config/systemd/user/   # from this repository
```

For the first run, add `-read-only` to the end of the `ExecStart` line. Then:

```bash
systemctl --user daemon-reload
systemctl --user enable --now whatsapp-mcp
sudo loginctl enable-linger "$USER"   # start at boot without logging in
```

To link, open a private tunnel from a computer that has a browser:

```bash
ssh -N -L 127.0.0.1:8765:127.0.0.1:8765 user@your-server
```

Open http://127.0.0.1:8765/pair there and scan the code under **WhatsApp > Linked devices**. Keep the phone online while history arrives. Our first attempt used the server's terminal `login` command and saved no session, so check the result:

```bash
curl -s http://127.0.0.1:8765/readyz   # {"ready":true}
ss -ltn | grep 8765                    # 127.0.0.1 only
```

### Connect Claude Code

```bash
cp -r whatsapp ~/whatsapp   # from this repository; ~/whatsapp must not exist yet
cd ~/whatsapp
claude mcp add --transport http whatsapp http://127.0.0.1:8765/mcp
claude
```

- Trust the folder, so its permissions apply.
- Run `/mcp` and turn off other connectors, such as Gmail and Drive. A malicious message could try to make Claude use them.
- Read-only mode shows 16 tools. Compare a summary or two with your phone.

### Turn on sending

Remove `-read-only`, then run `systemctl --user daemon-reload && systemctl --user restart whatsapp-mcp`. There are now 45 tools. Five reading tools run freely. All 29 that send or change something ask first, as do media downloads and history requests.

Test it by messaging your own number. Decline one approval and check nothing arrives, then approve one.

The approvals come from Claude Code, not the server. Any program on the machine can reach port 8765 and send without asking. Never choose "don't ask again" for a sending tool, and don't use auto or bypass modes in this folder.

### Use it from your phone

```bash
tmux new -A -s whatsapp
cd ~/whatsapp && claude remote-control --name "WhatsApp" --permission-mode default
```

Detach with `Ctrl+B`, then `D`. In the Claude app, open **Code > WhatsApp**. Turn on **Require trusted devices** in your Claude settings. Start Remote Control again after a reboot or a long network outage.

A normal Claude chat can't reach this server. When we tried one, Claude took control of the browser on a PC instead, so use the Code tab.

## Part 2: The `@claude` bot

### Install

Install Node.js from https://nodejs.org/dist/ into `~/.local/node`, and check its SHA-256. Then:

```bash
cp -r bot ~/src/claude-mention-bot   # from this repository
cd ~/src/claude-mention-bot
export PATH=$HOME/.local/node/bin:$PATH
npm ci --ignore-scripts
npm audit signatures
npm test
install -d -m 700 ~/.local/share/claude-mention-bot ~/.local/share/claude-mention-empty
```

Use only the official `baileys` package. Fake copies that steal logins have been published.

### Link and test

```bash
node bot.js link +<your number with country code>
```

Enter the code under **WhatsApp > Linked devices > Link a device > Link with phone number instead**. `BOT_SEND` then decides where the bot may reply:

| Command | Effect |
|---|---|
| `node bot.js` | Dry run: logs what it would do, sends nothing |
| `BOT_SEND=self node bot.js` | Replies only in your chat with yourself |
| `BOT_SEND=<chat JID> node bot.js` | Replies only in the listed chats, separated by commas |
| `BOT_SEND=all node bot.js` | Replies in any chat where you use it |

Start with the dry run. Before using `all`, ask a friend to send `@claude hello` and to reply to one of your `@claude` messages. Neither should get an answer.

### Run it as a service

The service file uses `BOT_SEND=all`.

```bash
cp claude-mention-bot.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now claude-mention-bot
```

### Summarize a chat

`@claude summarize this chat` summarizes up to the last 100 messages of the chat you type it in. `@claude summarize last 50` reads fewer. To summarize one message, reply to it with `@claude summarize this`.

This needs the WhatsApp server from Part 1 on the same machine. The bot's own code fetches the messages and gives them to Claude as text. The summary covers only what that server has saved, and everyone in the chat sees it. Other chats can't be summarized this way: use **Code > WhatsApp** for those.

### How it stays safe

- **Only the owner can trigger it.** It uses the sender ID from WhatsApp, never a name, a number in the text or a quoted message. `sender.test.js` checks this against Baileys' own decoder. Anything sent from your account counts as you, including WhatsApp Web and other linked bots.
- **Strict trigger.** The text must start with `@claude` and a space. Forwards, edits, statuses and channels are ignored.
- **No loops or repeats.** It records its own message IDs and every ID it has handled, and ignores messages older than 60 seconds or sent before it started.
- **Claude has no tools.** It runs with no built-in tools, no MCP servers, no user settings, one turn and an empty folder. Questions go in through standard input, never a shell command. Quoted and chat messages are labelled as untrusted.
- **Only this chat.** Claude sees your question and the message you quote. For a summary request, it also sees recent messages from that same chat. The bot first checks that your request, matched by its unique message ID, is among the messages it fetched. If not, it refuses. Deleted messages are left out.
- **Limits.** One request at a time, 90 seconds each, 20 an hour, and 1,500 characters per reply.
- **Off switch.** Send `@claude off` or `@claude on` in any chat. It is remembered across restarts.

## Undo

1. In WhatsApp, open **Linked devices** and log out both devices. Do this first if anything looks wrong.
2. Stop the services: `systemctl --user disable --now whatsapp-mcp claude-mention-bot`
3. Remove the connection: `cd ~/whatsapp && claude mcp remove whatsapp`
4. Delete `~/.local/share/whatsapp-mcp` and `~/.local/share/claude-mention-bot`. This removes the saved logins and messages for good.

Never commit or share those two folders. They hold your WhatsApp login.
