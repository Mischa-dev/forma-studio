# Forma on Red Hat Enterprise Linux

Run one private family studio. Only the host needs server software. Both players use desktop Chrome or Edge. Instruments, sample decoding, pitch editing, playback and WAV rendering run in each browser. The server handles logins, files, WebSocket edits, SQLite and optional AI requests. It needs no GPU. Use one process and one persistent database.

## Install once

These steps use a current RHEL 9 or 10 system with rootless Podman and Quadlet. Use a dedicated regular Linux user. Install Podman and enable that user's services at boot from the regular account.

```bash
sudo dnf install -y podman unzip
sudo loginctl enable-linger "$USER"
unzip Forma-Studio.zip
cd "Forma Studio"
bash forma-host.sh install
bash forma-host.sh gate
```

Enter the public HTTPS origin without a trailing slash and a private five-digit code at the prompts. Keep the code out of source control. **Create an account** appears until two accounts exist. Each person chooses a unique username and their own strong password of 10–256 characters. The code is also required at sign-in. Five wrong codes in 15 minutes temporarily lock sign-in and registration for the entire studio. Anyone with the code can claim a vacant seat. Register both users promptly.

Rerun the gate command to rotate the code. Without FORMA_INVITE_CODE, self-registration is disabled and existing users sign in with passwords alone. To provision or reset a user manually, run `bash forma-host.sh account NAME` and restart the service. Each account has its own library. Both accounts can use configured models.

The installer pulls Node 24, copies the prebuilt website and server, and starts a user service called forma. The listener is bound to the server's loopback address. Test it with `curl http://127.0.0.1:3000/api/home`. It should report hosted mode and an empty user. Use `systemctl --user status forma.service` or `journalctl --user -u forma.service` for startup errors. The app and database have separate directories. Keep the original ZIP for upgrades and recovery.

## Get a browser link

Before publishing, confirm that `curl -fsS http://127.0.0.1:3000/api/home` returns hosted and gated both true. Check settings in `~/.config/forma/server.env` if either is false. Keep this file private. Run one [named Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/) connector as a service on the host. Route your public hostname to `http://127.0.0.1:3000`. Leave port 3000 closed to the internet. Use HTTPS, enable WebSockets, bypass caching of /api/* and HTML and leave Cloudflare Access off. Forma handles sign-in. Keep tunnel credentials outside the project. Use the same hostname as PUBLIC_ORIGIN.

Test /api/home over the public HTTPS address. In a private browser window the projects endpoint should return HTTP 401 until sign-in. Verify live edits from two separate networks and check that the song persists after a service restart. Avoid restarting during a recording.

## Studio home

After sign-in, **Studio home** lists your private and shared projects by last edit, with search and a per-account favorites list. Click the Forma logo in the editor to return. **Local draft** opens the browser draft on this device. Use the cloud button to save that draft to the server.

- New songs, imports, demos and folders start private. The **Save to** picker shows who can edit a new project. Creating or moving a project inside a shared folder grants access to its editors.
- Choose the lock on a project row or **Share** in the editor, then **Share with** the other account. To share a folder, select it and click **Private** beside its name. This includes present and future songs, audio and notes. Both people can add songs. Sharing one song keeps the other songs and the private folder name hidden.
- The link button copies an address. A recipient needs permission and a signed-in account. Only the creator controls sharing and location. Each song and folder supports one direct collaborator.
- Use **Stop sharing** to revoke a direct invitation. A separate folder grant or direct project invitation still applies. To make your song private, move it to **Unfiled** and remove any direct grant. When a folder stops being shared, the collaborator's contributions return to their own Unfiled list. Existing downloads and copies stay with the recipient.
- Permissions apply between studio accounts. Administrators with database or backup access can still read the songs. Use separate browser profiles on shared devices for local downloads and drafts.
- Click the speech bubble next to a project or open **Share → Project notes** in the editor. Post a note for the next session. The latest 100 notes are shown with timestamps and authors. The project list refreshes on focus and every 12 seconds while visible.
- Existing folders and songs from the original shared library retain studio-wide access. The old database cannot identify their creators. Use **Open a private copy** to work independently. Copies include music and recordings and start without project notes. Tempo, key, track count and last editor appear after the next edit. Back up the database with the service stopped before upgrading. Install the new package with the same user and data directory. Existing accounts, settings and songs are retained.

## Make a song together

1. Open the same HTTPS website on both computers and sign in separately. Choose **New project** or save the current draft from the cloud menu. Grant access through **Share** or choose a shared folder.
2. The other player can reopen **Server projects** from the cloud icon and choose the song, or use the Share link. A login is required even with the link. Use different tracks and **Follow playback** to listen together. Internet latency still affects live playing.
3. Wait for **Live** before leaving. A shared song saves on creation and on each acknowledged edit. The server records small changes and periodically folds them into snapshots. It keeps recordings when users disconnect. Use **Export → Forma project** for a portable backup. Closing the library without choosing a song keeps a browser draft. Local versions and sound favorites stay on that device. Opening a .forma file creates a separate private project.
4. Sign out through **Server projects**. Sessions expire after 24 hours or a server restart. If disconnected, export unsent edits before reloading.

The current shared limits are eight players per song, 16 rooms in memory, 32 MiB of distinct encoded audio and 15 MiB of metadata per song. Recording uploads happen after takes finish. Long recordings can exceed the limit. Export a copy before importing large audio. Saved songs do not expire automatically. Monitor disk space and back up `~/.local/share/forma/db` with the service stopped. The database contains songs, recordings and salted password hashes. Protect backups and the separate settings file.

## Connect real models

Edit the private file `~/.config/forma/server.env` on the host. Uncomment only the providers you want. Substitute API keys and model IDs available on your accounts. Use one setting per line.

```ini
OPENAI_API_KEY=replace-on-server
OPENAI_MODELS=gpt-5-mini
ANTHROPIC_API_KEY=replace-on-server
ANTHROPIC_MODELS=claude-sonnet-4-6
FORMA_DAILY_LIMIT=30
```

For a third OpenAI-compatible Chat Completions service, set `FORMA_COMPAT_URL` to its API base including /v1, `FORMA_COMPAT_KEY` and `FORMA_COMPAT_MODELS`. Model lists accept comma-separated IDs. Restart the service, sign in and select a provider in **Assistant**. The built-in assistant remains the default. No keys belong in the browser, project or chat. Keep settings readable only by the host account.

Try “Write an eight-bar syncopated bass line in the song key. Leave a gap before each downbeat and put a soft chorus on it.” The model can write original notes, replace selected MIDI, draw gain automation, adjust channel settings, create insert chains and invoke the studio command library. Each accepted group is one undoable edit. The model cannot execute host commands. Double-check its musical choices. Some requests may be unsupported or too long for a single response.

Using hosted models sends the prompt, up to four recent exchanges for that model, song and track names, mix details and up to 180 notes from the selection. No raw audio or recordings are sent to the model. Avoid identifying material. Check provider age and privacy terms before enabling access for younger players. API charges are separate from chat subscriptions. The daily limit counts requests per account in memory, resets on restart or a new UTC day, and is not a spending cap. Set provider billing limits where available. Leave keys unset for local use.

Optional MCP access requires a separate random `FORMA_MCP_TOKEN` of at least 32 characters in both server settings and the trusted MCP client environment. The token can join legacy studio-wide rooms. It has no automatic access to newly owned projects. Leave it unset to disable hosted MCP access. Use HTTPS for remote connections. See ASSISTANT.md.

## Without Podman

With Node 24 installed in the extracted folder, set `FORMA_DATA` to a private absolute directory outside the website, and create each account using the bundled server. The account command reads a password from standard input. The server reads provider options from its environment. This example starts a loopback-only listener.

```bash
umask 077
export FORMA_DATA="$HOME/.local/share/forma/db"
read -rsp 'Password for producer ' pass
printf '%s' "$pass" | node studio.mjs account producer
unset pass
HOST=127.0.0.1 node studio.mjs
```

Repeat the account step for the second user. Without FORMA_DATA the original temporary room mode is active, without a login or the paid model endpoints. The Mac and Windows launchers use that temporary mode by default.

## Optional Home sign-in

Use a confidential OpenID Connect client with an exact HTTPS redirect URI at `/auth/oidc/callback` on this app's origin. Enable authorization code and S256 PKCE. Set `FORMA_HOME_CONFIG` to the path of a private JSON file readable only by the app service, outside of all served folders. With that variable unset the regular login screen stays unchanged.

The file needs `issuer` (the exact HTTPS issuer URL), `origin` (this app's HTTPS origin without a trailing slash), `clientId`, `clientSecret`, and `accounts` (an object mapping each approved issuer subject to the exact, existing studio username). Keep one subject per account. Require separate confirmation of ownership before adding any mapping. Protect the file as a secret and never commit it.

Restart after changing mappings. By default an unknown subject cannot create or claim an account. On a private issuer, set the boolean `allowMembers` to true to let every member create a separate local identity on first use, independent of the two invite-code slots. Anyone admitted to that issuer can join the studio, including access to legacy shared projects. Never enable this with a public issuer. Matching names never grant an existing account. New projects remain private until shared. Existing passwords still work. Remove the setting and restart to turn off Home login. Existing sessions follow the app's usual lifetime, so revoke them separately when removing access.
