# Forma Assistant

## Make whole pieces with code

The **Code** panel is in all four workspaces: **File → Code** in Music, and the Tools list or search (**Ctrl / Cmd + K**, “Code”) in Photo, Video and Boards. It is for bigger work than the helper below: a whole song, an illustration, an animated title, a planned board.

AI is good at writing code. Forma reads that code and turns it into ordinary tracks, notes, layers, shapes, clips and cards. There is no picture or music generator involved, and nothing is flattened. You can move a window, rewrite a melody or change a fader by hand afterwards, then ask for more, or run the code again. When it runs again, only what changed in the code is changed in the project. What you did by hand stays, and the panel lists anything that clashed.

**With Claude.** If your server has an Anthropic key, say what you want and press Enter. Claude writes the code, runs it, reads what came out and improves it. In Photo, Video and Boards it also looks at the draft, and in Music it measures the mix. It can’t hear. Everything is a private draft until you press **Keep changes**, and one undo takes it back. Each step is one paid request and counts toward the server’s daily limit, so “Up to 12 requests” is the most one ask can use. You can close the panel while it works.

**With any other AI.** Press **Copy for any AI**, paste it into a chat, add your wish, and paste the answer back into the editor. Then press **Run**.

**By hand.** Choose **Whole project** to see everything in the project as code. Every setting is there. Edit it and press Run.

**Scripts and sliders.** New code is kept in the project as a script. Code can ask for sliders, switches, menus and colors, such as Energy or Window light. Open the script in the Code panel to play with them. Removing a script leaves what it made.

The code runs in a closed box. It can’t reach your files, the internet or the rest of Forma, and it stops by itself if it takes too long.

### Before sending to a provider

Only hosted provider models use these controls. **Panel requests** sets a limit for this open assistant panel (three by default). The limit follows you between provider choices and includes every draft review. Lower it to one for a single pass. **Output cap** bounds the response, not the prompt or media. **Automatic** allows up to 8,192 tokens for current Claude models, which count their thinking as output, and 4,096 for others. A low cap makes Claude think less and can cut off a larger edit. Raise the limit yourself if you want another paid request. Closing and reopening starts a fresh panel, not a fresh daily account allowance.

The receipt shows the latest reported tokens and the host’s last known daily allowance. Only a configured host can estimate standard text rates. A token estimate is not a bill. **Cancel request** drops pending edits and asks the provider connection to stop; already received content or charges cannot be recalled. There are no automatic retries, except that Forma asks Claude once more, without its optional settings, if the account doesn’t have them. The refused attempt is free. A solo excerpt stays on that track for a follow-up review. You can always discard a draft or listen locally without sending another request.

**Use project tools** lets a hosted model ask for the current editor’s outline, look up an action schema, then propose an edit or answer a question. Try “Find the adjustment layer and set its contrast to 37.” The panel shows which tools ran. A draft requires an inspection first. Review it in the editor, then apply once or discard. If the project changes, request a fresh preview. Applied changes can be undone as a group.

Tool mode needs a model that supports native tool calls. It sends the prompt and editor type, then structured data only if requested. It never sends rendered images or audio. Allow at least two requests; each turn counts against both limits and has its own output cap. A run stops at three requests, one inspection, one optional schema lookup, and at most one draft of up to 24 actions. Canceled or timed-out calls still count. A request the provider turns down doesn’t, and it stays in the box so you can send it again. Turn off project tools for the usual single request with optional media.

For OpenAI, Anthropic and compatible model setup, see [hosted models](RED-HAT.md). The default built-in mode is described below.

Select a clip and open Assistant. The label above the prompt shows which clip is selected. Use the small × beside that label to work on the whole track. Ask in English, then press Enter. The assistant lists what changed. **Hear before** and **Hear edit** compare the two versions, and **Undo edit** takes it back. Changes to a shared project are visible to everyone in the room.

The studio also understands “Find 808 kick samples”, “Show me acoustic loops” and “Slice this into 8 pieces”. Search opens Sounds. Slicing an audio clip creates a keyboard sampler on a new track. These browser actions work locally. Play the pads in Sampler to audition the slices.

### Layer selected notes

In the piano roll, select notes on a melodic clip. Open the built-in Assistant and try **“Move these notes onto the beat and layer a copy one octave lower.”** Compare Original and Layered privately. **Apply layer** commits timing and copies as one edit. **Undo** restores the phrase. Without a note selection, the assistant asks you to select notes instead of guessing.

For an upper octave with the original timing, try “Double these notes an octave above.” “Quantize to 1/16 and add a copy an octave below” uses the clip grid. “Onto the beat” follows the current meter and requires the clip to start on a beat without a meter change inside it. The other assistant commands still target clips or tracks, not individual notes.

## Start with a musical idea

| What you want | Try typing |
| --- | --- |
| Explore the selected part | What’s in this clip? |
| Keep the original and try a higher version | Transpose this up 3 semitones onto a new track |
| Add a second voice in the project key | Harmonize this melody |
| Write a new rhythm | Add an 8-bar hyperpop beat at bar 5 |
| Build a song from a blank project | Create an acoustic backing track |
| Try a different style | Make this sound more hyperpop |
| Tighten timing and add bounce | Quantize to 1/16 then add swing |
| Loosen the timing | Make it less robotic |
| Change the whole song | Transpose the song to G minor |
| Set tempo and mixer levels | Set tempo to 145 then set master to 80% |
| Shape a specific track | Pan track 2 left 15% then add delay |
| Work on audio | Reverse this then fade out over 2 beats |
| Give a vocal a processed sound | Hard tune the vocals to D minor then polish the vocals |
| Keep the pitch correction subtle | Tune this naturally then set pitch correction to 60% and 85 ms |
| Find matching parts | Show me hyperpop bass loops |
| Use a library part with a different instrument | Add a hyperpop bass loop at bar 5 then use cello |
| Switch the sound while keeping your notes | Use a lead preset |
| Layer effects | Add a bitcrusher at 40% mix then insert a ping pong delay |
| Try a complete chain | Use Hyperpop Lead preset |
| Compare the sound without an effect | Bypass the first insert |
| Work on the whole mix | Put a limiter on the master |
| Shape the tone | Boost mids at 2 kHz by 3 dB then cut lows by 2 dB |
| Bring in session players | Add a jazz band for 16 bars |
| Write a whole song from a blank project | Write me a full lo-fi song |
| Direct a player | Make the drummer busier, or More fills in the chorus |
| Hear another idea from a player | Give me another take |
| Change a player’s style | Make the guitarist play funk |
| Change the drums | Use the 808 kit |
| Tidy up | Put the drums and bass in a folder called Rhythm |
| Save computer power | Freeze everything |
| Turn a melody into a singer | Make the lead sing |
| Loop a part in place | Loop this until bar 17 |
| Change the mood | Make it sadder |
| Mark a section | Add a marker called Chorus at bar 5 then loop bars 5 to 8 |

Everyday wording works too. “The drums are too loud”, “could you make this a bit brighter” and small typing slips are understood. After an edit, say “a bit more”, “less” or “do it again”. When a request needs a choice only you can make, the assistant offers a button for the right tool.

Generated parts start at the selected clip, or at the playhead’s bar when there’s no selected clip. You can specify a different bar. The assistant writes up to 16 bars per request and chains up to eight changes with “then”. Check where the loop ends if you add parts outside it.

The default assistant runs locally. A command interpreter handles precise requests and a small text classifier uses TF-IDF similarity to match descriptive phrases to supported edits. It can describe project data, generate editable MIDI from patterns, and apply track settings. It cannot hear a recording or infer its key. Song transposition uses the project key, skips percussion tracks, and shifts audio by the root interval, up to an octave. A major to minor change maps MIDI notes to the new scale. You can transpose audio separately.

Pitch correction works best with a single voice or solo instrument. Check the key before applying it. A short retune time snaps a singer rapidly to a scale note. A longer time lets more of the original pitch movement through. Switching correction styles preserves manual pitch edits.

Ask to “show me effects” or “list effect chains” for ideas. Effect chains append inserts to the selected track, up to 16 in a rack. Name the master explicitly to process the whole song. Use “insert a delay” for a separate effect in the rack, or “set delay to 20%” for the track’s built-in delay control. Try a sound on a copied track to compare without losing the original.

## Optional language model

For more open-ended requests, run [Ollama](https://ollama.com/) on the same computer as the Forma server. Use a local model with structured output support and check its license and hardware requirements. For example, after installing Ollama and starting it, run these commands in the Forma directory.

```sh
ollama pull qwen3:4b
npm run build
FORMA_OLLAMA_MODEL=qwen3:4b npm start
```

Ask an open-ended music question, or begin a prompt with `/ai` to request the model explicitly. The host sends requests to Ollama on loopback port 11434. If the model is enabled, unmatched requests and explicit `/ai` prompts send the prompt, project tempo, key, meter, track names and a short selection summary to the host. Audio, individual MIDI notes and chat history are excluded. The model can return advice or a list of commands, which the same editor interprets. Review the result and undo it if necessary.

Leave `FORMA_OLLAMA_MODEL` unset to disable this endpoint. Only enable it on a trusted private network or behind authenticated access. Anyone with access to the server can otherwise use its model. The server processes one model request at a time. The model needs enough local memory and time to respond within 29 seconds.

## Connect an MCP client

The optional [Model Context Protocol](https://modelcontextprotocol.io/) server runs over standard input and output. It connects to one live Forma room at a time. Start a shared session in Forma, then take the 32-character room code after `#room=` in the invite link. Keep this code private. It permits editing the room.

In your desktop MCP client, add an entry like this one. Replace the absolute path, room code and server address with your own values. Node.js and the Forma dependencies must be installed on the machine running the client.

```json
{
  "mcpServers": {
    "forma": {
      "command": "npm",
      "args": ["--prefix", "/absolute/path/to/forma", "run", "--silent", "mcp"],
      "env": {
        "FORMA_URL": "http://127.0.0.1:3000",
        "FORMA_ROOM": "replace_with_active_room_code",
        "FORMA_READ_ONLY": "1"
      }
    }
  }
}
```

Start with read-only access. Ask your client to inspect the project and suggest a bass part. Remove `FORMA_READ_ONLY` and restart the client when you want it to make live changes. Save a project copy before allowing changes. A room edit from MCP arrives as a collaborator’s edit.

| Tool | Purpose |
| --- | --- |
| `project_overview` | List track and clip IDs, mix settings, key, tempo and meter |
| `clip_notes` | Read up to 256 MIDI notes per page |
| `search_library` | Look up loops, synth presets, sampled instruments, effects and chains by style or name |
| `studio_command` | Apply an English editing command |
| `write_midi` | Add up to 512 exact note events on a new or existing instrument track |
| `load_sound` | Add a library loop or switch a MIDI track’s sound by library ID |
| `edit_effects` | Insert, adjust, move, bypass, enable or remove an effect, or append a preset chain |
| `tune_audio` | Apply key, scale, strength and retune speed to an audio clip |
| `mix_track` | Change pan, volume, cutoff, EQ, effects, solo or mute |

MCP times use quarter-note beats starting at zero. A note start is relative to its clip. MIDI pitches range from 0 to 127. Velocity and volume range from 0 to 1. Pan ranges from −1 for full left to 1 for full right.

The search tool reads the local catalog. Every other tool joins the room, reads its project, waits for any edits to be acknowledged, and disconnects. The MCP process receives the project including embedded audio during sync. The tools expose metadata and MIDI notes to the client. Use a trusted client and machine. If a call times out, check the project before repeating it to avoid duplicating an edit.

## Photo, Video and Boards

Open **Ask Forma** with **Ctrl / Cmd + J**. Select a layer, clip or card for context. The built-in helper works without a model. Say what you want in your own words, such as “the photo is too dark”, “add a soft shadow to the title”, “add a lower third that says Ana”, “put a dip to black on every cut” or “slow down in the middle”. Try “Crop to a square”, “Use Snap easing for scale”, “Build a 4 shot storyboard” or “Assign task 2 to Sam due 2030-02-21”. Compare the preview and the proposed steps. Applying the group creates one undo step, and a bar shows what changed with **Undo changes**. Ask again with “a bit more” or “less”. If a request needs a tool where you choose by hand, such as removing an object, Forma offers a button that opens it.

For broader requests choose a configured provider or Ollama. See [host configuration](RED-HAT.md). The model gets your prompt and a bounded outline of up to 48 items with the selection prioritized. The outline can include names, dimensions, colors, timing, marker labels and mix settings. **Include text from items and captions** opts in to excerpts. Keep identifying information out of names and prompts. Hosted models can also receive the [media you explicitly check](SDK.md). A visible canvas or video frame can reveal text even with item text turned off. It proposes supported operations, with at most 24 per plan. It cannot publish, invite users or run system commands. Review its choices before applying them.

### Visual project tools for MCP

Use **File → Download project** in a visual workspace. In your MCP client's private server configuration, reuse the command and arguments from the Music example above and replace its environment with the following. Use absolute paths on the machine running the MCP process.

```json
{
  "FORMA_VISUAL_INPUT": "/path/to/cover.forma.zip",
  "FORMA_VISUAL_OUTPUT": "/path/to/cover-alternate.forma.zip"
}
```

The input enables visual tools. The output must be a new filename. Omit it or use `FORMA_READ_ONLY=1` to inspect and preview only. Set `FORMA_VISUAL_TEXT=1` only if you want the client to receive excerpts of item text. The client may forward results to its model provider.

1. Call `visual_outline` for numbered items. An optional `selection` array uses one-based numbers. For video, `time` is in seconds.
2. Call `visual_preview` with a local `prompt` or a list of `actions`. Review the steps and resulting outline. Only the most recent preview can be saved.
3. Call `visual_save_copy` with the returned `preview` ID. Reopen the new archive in Forma. A change to the original invalidates the preview. Saving never overwrites an existing file.

The tools operate on this local archive. They have no live connection to your visual library. Keep media and both ZIPs private. The Music room settings are independent.
