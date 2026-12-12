# Making music together with Forma

For persistent rooms and separate accounts, see [Red Hat hosting](RED-HAT.md). The following instructions describe temporary sessions.

**You can collaborate for free.** One computer runs the studio and keeps a shared song in memory. Both browsers play their own sounds. No paid API, Cloudflare account, or subscription is required.

## Start the host

Install [Node.js 24 LTS](https://nodejs.org/en/download) on one computer. In the unpacked project directory, run these commands once.

```sh
npm ci
npm run build
```

Start each session with `npm start`. Keep the terminal open and the host awake. Open [the studio](http://localhost:3000) in Chrome or Edge. Use **Project menu → Save a copy** to download a `.forma` file before sharing and again before you finish.

## On the same trusted Wi-Fi

1. On the host computer, open your song at [localhost](http://localhost:3000). Click **Share → Start session** and wait for **Live**. If your firewall prompts, allow the app on private networks only.
2. In **Invite address**, choose **Local network**. If several addresses appear, select the IPv4 address shown in the host’s Wi-Fi settings. Choose **This computer only** for two windows on the same computer. The studio reads private addresses directly from the host when opened on localhost. It does not contact an external lookup service.
3. Click **Copy link** and send the entire link privately. Your guest can edit the song, including recordings. Each person should click Play and then Stop once to enable audio. Pick separate instruments and try playing the computer keyboard together.

If there is no address menu, replace `localhost` in the guest link with the host’s local IPv4 address, for example `192.168.1.20`. Keep the port and the full room code. The server must be listening on the local network. Browsers generally require localhost or HTTPS for MIDI devices, the microphone and automatic clipboard copying. Use HTTPS for device access on both computers or for confidential material. Local HTTP sends the song unencrypted.

## Listen together

Playback is independent by default. To listen along, open **Share** and turn on **Follow playback** on the computer that should follow. Ask the other person to press Play. The follower receives play, pause, stop and seek cues during playback. Turn the option off to audition edits independently. Recording takes priority over incoming playback cues.

The server estimates travel time from each connection’s ping. Network delays and audio devices still affect timing. After joining or reconnecting, wait for the next playback cue. The room does not save playback position.

## Working from different locations

Use the [hosted studio guide](RED-HAT.md) for the private code, accounts, HTTPS tunnel and persistent storage. Keep the temporary guest server on a trusted network.

## What gets shared

- The room link contains a random 128-bit code. Anyone who can reach the server and has that code can read and change the song. Use nicknames and keep invitations private. Make a fresh room to change who participates.
- Rooms sync edits, completed takes, imported audio, played note events and playback cues. Audio from a microphone is shared after recording stops. There is no voice call or sample-accurate remote monitoring.
- Separate edits merge by track, clip, note, marker and effect ID. Two people can adjust different controls on one insert. For simultaneous edits of the same property, the server’s last accepted edit wins. Reconnects retry pending changes while the page stays open. Save a local copy if sync fails.
- Shared sessions support eight connections each, 32 MiB total encoded audio and 15 MiB metadata. Copies of the same recording count once toward the audio limit. There are at most 16 rooms per server. Rooms expire 30 minutes after the last connection leaves or when the server stops. Download a project copy for long-term storage.
- The production server listens on all network interfaces by default. Set `HOST=127.0.0.1` for local-only or tunnel use. Set `PORT` to change the port. A reverse proxy must support [WebSockets](https://developers.cloudflare.com/network/websockets/) at `/api/session` and preserve the original Host header or set `PUBLIC_ORIGIN` to the exact public origin. Run a single server process per library of rooms.
- Use `npm run dev` only for local development. Keep optional AI services private. Leave [online sample search](SOUNDS.md) off unless everyone who can reach the host is trusted to use your Freesound quota.
