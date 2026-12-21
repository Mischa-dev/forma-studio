# Local offline studio

Open a **built**, non-hosted copy of Forma at `http://localhost:3000` or the loopback address and port you chose. From **On this device → Offline studio**, check the download size, then confirm. The complete pack contains all four editors, their built-in instruments, demo media, credits and sounds. If your browser offers **Install app** or **Add to Home Screen**, you can also give this address its own window. A shortcut by itself does not download the editors.

**Keep the same address and browser profile.** After “Offline copy ready”, close the local server and reopen that address. Local projects can still be edited, saved, reopened and exported. The standalone Music session uses device storage. Imported source files remain part of their original local project, not the app download. Export a portable copy of important projects; browser cleanup, storage pressure and private browsing can clear site data.

To update, start the new local server, reload the home screen and use **Check for updates**. The old download remains active until the new build passes its file checks. Allow space for both during the update. **Remove offline copy → Remove app files only** clears these built-ins and unregisters Forma’s local offline worker without deleting device projects. An already open offline tab should be reloaded after the server returns.

## Limits

- This is a local-only option, not offline access to hosted accounts. It is absent from hosted sign-in and private project pages. Network sessions, shared projects, linked accounts, external catalogs, remote agents and provider calls need their server. A room or folder link does not open as a device project. There is no automatic upload or merge between local and hosted work. Use an explicit project export/import for a handoff.
- After updating Forma, refresh the offline copy too. An older offline copy can't open songs saved by a newer one, and reports them missing. They are still there, and open again in the updated version.
- Use a dedicated loopback port. The download is available only in secure-context browsers with service workers, cache storage and Web Locks. LAN IP addresses and development servers do not offer this download. Browser and OS installation prompts vary.
- The generated list contains only public build files. Each request omits credentials, refuses redirects and checks the corresponding build digest. The worker does not cache network responses or handle account or project APIs. It prefers a running server and supplies app files only when the network request fails. App updates do not replace projects or undo history.
- Build with `npm run build` before distributing. Use `node scripts/studio-tests.mjs offline` to exercise cancellation, clean launch, server shutdown, browser restart, local edits, media ranges, reconnection and removal in an isolated temporary browser profile.
