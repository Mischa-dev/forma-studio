# Forma Plugins

A small Mac app that lets Forma, which runs in a browser, play the VST3 and Audio Unit instruments installed on the computer. It lives in the menu bar.

## How it works

- **The door** (`source/Door.cpp`) listens on port 47810 of this computer only. It lists instruments and opens them.
- **A player** (`source/Player.cpp`) is a separate process for each open plugin, with its own connection. When a plugin crashes, only its track goes quiet.
- **Forma keeps the time.** It sends notes and asks for the next stretch of sound, a little ahead of the speakers (`src/plugins/feed.ts`). The app never talks to the sound card. Songs therefore play on their exact sample, and only notes played by hand wait, about 20 milliseconds on top of the browser's own delay.
- **Exports** use a second copy of the plugin and run as fast as it can go.

The messages are JSON, except for sound, which is described in `src/plugins/wire.ts`. That file and `Player.cpp` have to change together.

## Keeping other websites out

- A website can't do anything until the person chooses **Allow** in a window that shows its address. Until then it learns only that the app is asking. **Don't Allow** lasts until the app restarts, and one question shows at a time.
- Browsers put the website's address on every connection and pages can't change it. Requests without one, or sent to another host name, are refused.
- Each player accepts one connection, from the same website, with a random token.
- Plugins are opened by their place in the app's own list, never by a file path.

This doesn't protect against other programs already running on the computer, which could open the plugins themselves.

## Building

You need CMake 3.22 or later and Xcode. JUCE is downloaded on the first build.

```sh
cmake -S helper -B build -G Xcode
cmake --build build --config Release
```

It also builds on Linux, which is handy for working on it. `helper/tests/helper.test.ts` runs the real app with a test instrument (`probe/`), which has to be copied to the usual plugin folder first. See `.github/workflows/plugins.yml`.

The app isn't signed with an Apple developer account, so macOS asks for confirmation the first time it opens.

## License

The code in this folder is licensed under the [GNU AGPL v3](LICENSE), because it uses [JUCE](https://github.com/juce-framework/JUCE) under that license. The rest of Forma talks to it over a local connection and isn't part of it.

VST is a trademark of Steinberg Media Technologies GmbH.
