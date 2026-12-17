# PMTypingNotify

A desktop [Velacord](https://velacord.dev/) plugin for Discord Phoenix by **Dupl3xx**. See who starts typing in a direct message or group DM, even if they never send a message.

**[Download the plugin](https://github.com/Dupl3xx/velacord-pm-typing-notify/releases/latest/download/pm-typing-notify.wasm)** · [Releases](https://github.com/Dupl3xx/velacord-pm-typing-notify/releases) · [Česky](#česky)

## Install

1. Launch Discord Phoenix through Velacord. Open **Settings → Velacord → Plugins**.
2. Choose **Install from link** and paste the URL below, or download the file and choose **Install from file**.
3. Review the permissions, enable **pm-typing-notify**, choose **Language** and click **Test notification**. The preview stays local.

```text
https://raw.githubusercontent.com/Dupl3xx/velacord-pm-typing-notify/main/pm-typing-notify.wasm
```

To update, install the new file under the same name. To remove it, use the plugin menu in Velacord.

## Settings

| Option | Default | Behavior |
| --- | --- | --- |
| Language | English | Changes the settings, preview and alerts. Reopen the panel if labels haven't refreshed. |
| Group DMs | On | Switch off for one-to-one chats only. |
| Cooldown | 60 seconds | Per person across chats. Set to 0 for every typing event. Maximum 86,400. |
| Background sound | Off | Plays a short two-note chime when Discord is in the background. The preview also plays it when enabled. |

**Languages** · English, Čeština, Slovenčina, Deutsch, Polski, Français, Español, Português (Brasil), Українська, Русский.

The plugin skips servers, your own events, blocked or ignored people and the conversation you're actively viewing. It needs a typing event and a matching local profile and channel. Velacord controls where the banner appears. A native Windows toast is not guaranteed.

## Privacy and permissions

**Gateway** provides typing events and read access to the local Phoenix cache. The plugin looks up the channel type, profile and relationship status. It never requests message contents or sends messages. Cooldowns live in memory and reset on account switch. Velacord may fetch avatars from Discord's CDN. **Audio** plays a locally generated tone. No microphone or external audio service is used.

Independent community plugin. Client modifications may violate [Discord's terms](https://discord.com/terms). This project is not affiliated with Discord or Velacord.

## Česky

Ve Velacordu otevři **Plugins → Install from link** a vlož odkaz výše. V nastavení pluginu vyber **Language → Čeština** a klikni na **Vyzkoušet upozornění**. Pro živou zkoušku otevři jiný chat a nech si od někoho začít psát. Stejná osoba ve výchozím nastavení vyvolá maximálně jedno upozornění za minutu.

## Build and test

Built against [Velacord Update 13](https://github.com/xMitzux/velacord/tree/f19047d65da1d8c8d60d2641c4e62711ef6b59df). With Node.js 24.22 or later, run `node test.mjs` to test the included binary. The suite extracts its WebAssembly core module and runs it against simulated host events and in-memory SQLite. It does not exercise a live Discord session or OS notifications.

To rebuild, check out that Velacord revision and copy this directory into its `plugins/pm-typing-notify` directory. Add `"pm-typing-notify",` to the members array in `plugins/Cargo.toml`. Install Rust via rustup and Binaryen 132 with wasm-opt on PATH. The plugins workspace pins its Rust nightly. From the Velacord root run:

```sh
cargo +stable run --locked -p plugin-pack -- plugins/pm-typing-notify --out out
node plugins/pm-typing-notify/test.mjs out/pm-typing-notify.wasm
```
