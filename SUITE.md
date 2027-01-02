# A release in four workspaces

Start in a recent desktop Chrome or Edge browser. Choose a workspace tile to explore a project or use its **+** for a blank one. The Forma logo returns home. The menu next to it switches tools. Press **Ctrl + K** (Cmd + K on Mac) and type part of a command if you lose track of a panel.

## Keep one piece of work together

A **project folder** holds a song, its pictures, its video and its boards. Open the menu next to the Forma logo and choose **Keep in a project folder…**, or find **Project folder…** in the File menu. The menu then lists everything in the folder, so you can move between the song and its cover without going home. New projects started from the folder, and anything you send to another workspace, join it. **Download everything** saves the whole folder as one `.forma` file; opening that file brings back every project with its links. Removing a folder never deletes the projects in it.

## Find anything in the Library

**File → Library**, or the books in the top bar of Photo, Video and Boards, opens one place for sounds, pictures, videos, fonts, colors and presets. Type to search all of it at once. Click a star to add something to **Favorites**, which are the same in every workspace. Something that belongs to another workspace still shows up and says where it works. **Add files** keeps pictures, sounds, videos and fonts for later. Under Colors, **Save this project’s colors** makes a palette you can use anywhere. What you collect on your 12 most recent boards is here too, along with your media shelf, saved looks, brushes, effect chains and synth sounds. Favorites are kept on this device, except files on your account, which keep theirs with the account.

## Arrange the workspace

In Photo, Video or Boards, choose **File → Panel layout**. Move the inspector to either side, change its width or follow the Studio home accent. Drag the inner edge, double-click it to fit, or focus it with Tab. Left and right arrows move it by 8 pixels (40 with Shift). Home and End select the smallest and largest widths. Enter or right-click opens the same settings. For a shortcut, type **Dock inspector left** or **Reset panel layout** in the command palette.

The layout belongs to this editor, browser and account, never to the project. A phone or narrow tablet uses a drawer without replacing your desktop settings. Music keeps its own dock below the arrangement.

## Light or dark, larger or smaller

Open **File → Appearance and size**, or the sun and moon button on the home page. Choose **Dark**, **Light** or **Match device**, and an interface size from 80% to 175%. The size changes buttons, panels and words, never your project. Both stay on this device and apply to all four workspaces.

## Work by touch or by keyboard

On a tablet or phone, one finger scrolls a timeline, a tap picks a clip or note, and two fingers zoom. Drag something you have picked to move it. Hold a finger on an empty place, then drag, to select several.

In Music, Tab stops once at each track's name and once at its clips. From a track name, **Up** and **Down** change track, **F2** renames and **Right** goes to its clips. From a clip, the arrow keys go to the clips beside, above and below it, **Enter** opens it, **Alt + Left** and **Right** move it, and **Alt + Shift + Left** and **Right** make it shorter or longer. In Video, Tab reaches each clip and Enter selects it. The edges of panels take focus too, and the arrow keys resize them. Screen readers hear where a clip starts and ends and the value on each control.

## Start with a song

1. In **Music**, pick a template such as Write a song, Candy Circuit or Front Porch, or choose **Explore an example** for the Neon Drift arrangement. Press Space to listen and B to browse instruments, samples and patterns. [The music guide](STUDIO.md) covers the first session.
2. Open **MIDI** to select a device and learn controller assignments. For a laptop duet, arm an instrument and use the typing keyboard. Try the Orbit synthesizer, drum pads, live scenes and piano roll. Use the chord track to audition a progression or generate editable accompaniment.
3. Click the tempo display to open the tempo map. Add a change at a section boundary and a ramp into the chorus. Import or export Standard MIDI to exchange musical parts. Use the score editor for staff notation, MusicXML or a printed part. The system print dialog can save a PDF.
4. To turn a pattern of taps into electronic drums, select the recording and choose **Audio → Hits to MIDI**. Pick one pad, move Threshold to skip soft hits and audition the result. **Add drum track** keeps your original recording and puts the hits on a new track. Use that track as a Groove guide to play along. Try a single sound, not a full mix: this detects attacks, not instruments.
5. Review vocal takes, choose phrases, edit their pitch and timing and listen in context. Use spectral repair for localized noise, the mixer for routing and sends, and the automation recorder to ride controls. Save a version before committing a mix experiment.
6. Export a WAV to share a listening copy. For synchronized stems choose dry sources, processed tracks or groups and returns. These are printed before master processing. Use the same start point in the next application. Choose **Forma project** to preserve the editable song.

## Make the cover and video together

In Music, choose **Send to workspace → Video markers**. Pick a MIDI track and, for a mixed kit, a pad such as Kick. Chords give one marker per start. A muted track can act as a timing guide; muted regions and silent pads are skipped. Choose Loop for just that section. The new markers replace project markers in the video, not the original song.

For a pulsing sticker, add it to the media shelf in Photo, then choose **Cover** in Music’s send dialog. Select the artwork in Video and choose **Cut to beat → Pulse clip → Markers**. Pulse clip needs room between hits and supports up to 360 pulses in one pass. With the Visualizer design, choose a title instead: the cover already has animated scale.

Open **Release kit** from home or find it in Music with the command menu. Use the current mix or bring a song, artwork, title and artist name. Preview a layout and choose a style. Set the cover size and movie aspect ratio. Review the destination and choose **Create 3 projects** to generate an editable cover, visualizer and release plan. You can also select just the projects you need.

- In **Photo**, unlock a layer in Layers. Double-click text to edit it, or place a new image. Use **Shift + D** for Develop, compare the original against your grade and add local brush or gradient masks. Keep the original and export a 16-bit PNG from Develop if you need the extra precision. The canvas keeps 8 bits a color unless you choose more under **Colors**.
- For a series of related designs, open **Linked components** above the layer list. Choose a text, shape, path or image layer and make a linked copy. Edit either independently. Reopen the dialog, select the source and the specific destinations, then copy appearance, content, or both. Locked instances are protected. Masks, transforms, warp, crop and grades stay independent. Recheck mask alignment after swapping embedded image content. Updates are explicit and undo together; detach to stop receiving changes. Links live inside the portable project, not on a remote server. A copied image shares an embedded source rather than a live filesystem reference.
- **File → Artboards** starts with the full canvas. Choose **Customize layers** or **Selection only** for an independent stack. Each board has its own background, ordering and X/Y offsets. Duplicate a board for a variant. The canvas still edits the source layers, including their visibility and masks. Boards never unhide a layer; clipped and adjustment layers use that board's order. New canvas layers only appear automatically in boards still using canvas order. Export a PNG or **ZIP all**. The project ZIP contains all source layers, not just the chosen PNGs.
- Press **Shift + M** for **Cut out subject**. Use **Keep** (K) on the subject and **Remove** (R) on the background. Hold Alt to swap tools. Press **[** or **]** to change the brush diameter shown in pixels. You can also focus the preview, move the brush with the arrows and press Enter to mark a point. Hold Shift to move ten pixels at a time.
- Check the black and white **Mask** view. **Balance** to the right keeps fainter edges. On a plain backdrop, fine tracing checks the original pixels so thin branches and small gaps can survive. Turn off **Trace fine edges** if parts of the subject match the backdrop. On a transparent image, **Use original transparency** preserves translucent edges. Choose **Largest region** for one object, or **Only with Keep marks** to pick several. A Remove stroke can separate touching subjects.
- Apply the mask, then press **M** to paint corrections. Reopen the cutout to adjust it. **Keep painted corrections and mask settings** retains the brush work, density and inversion. Undo works on strokes and settings inside the dialog. After you apply, Undo restores the previous mask.
- In **Develop**, a drag or a brush stroke is one undo step. Each section has its own reset. Focus a gradient handle and use the arrow keys to move or resize it. In the **Pixel selection** tool, Undo and Redo also work for refinements and deselection. On a touch screen, tap with two fingers to undo or three to redo.
- To export a cutout from a project with a solid canvas color, choose **PNG** or **WebP** and select **Transparent background**. The project keeps its canvas color. Visible background layers still appear, so hide them first if needed.
- Open any **Font** list to search and preview typefaces. **Add font files…** takes TTF, OTF, TTC, WOFF and the ZIP files that font sites offer; you can also drop them anywhere in Forma. In Chrome and Edge, **Show fonts on this computer** lists the installed ones. Added fonts stay on this device and appear in every workspace. A project carries a copy of the fonts it uses, so it looks the same for people you share it with. Fonts whose license forbids embedding stay behind. When a font is missing, Forma names it, shows the text in Inter and keeps the original choice.
- Use selections, masks, clone and retouch tools for cleanup. Try the pen and path tools for a logo, or Warp for perspective and liquify edits. Check the scopes after grading. Export PNG, JPEG or WebP for delivery. Use a Forma archive for full fidelity. PSD interchange supports a subset of Photoshop features, so check fonts, effects and masks after transfer. Opening one keeps its adjustment layers, blend modes, fill layers and groups; a group with its own opacity, mask, blend mode or effects becomes a smart object, and a message names anything left out. Saving a PSD keeps adjustments as layers: an adjustment you didn't change since opening it stays the same kind, simple ones become Curves, a Channel Mixer or Invert, and the rest become a Color Lookup. Vignette and grain become layers of their own beside it. Blur, pixelate, sharpen, color split and color removal have no match, so the file gets a merged picture with the separate layers in a hidden group under it, and the export window says so. Very large pictures, over about 100 million pixels of layers, merge adjustments with what is below them.
- To take something out of a picture, press **R** and brush over it, along with its shadow. Forma fills the gap to match its surroundings on a new layer, so you can hide or erase the patch. **Quick blend** is faster for small marks on smooth surfaces. You can also press **L**, choose **Object selection**, click the thing and choose **Remove**. After one click, **Part**, **More** and **Whole** change how much is selected. A gap in front of a busy scene, such as a crowded street, may need a second pass or some cloning.
- Choose **Image → Remove background** to put the subject on its own layer, with the original hidden underneath. For more control, press **L** and choose **Select subject**, then **Refine hair and edges**. Brush over strands it missed with the **Hair brush**. **Lift** copies the selection to a new layer and takes the old background's color out of soft edges.
- To make a picture wider or taller, press **C**, turn on **Extend**, drag an edge outward and choose **Extend**. Forma continues the scene into the new space. Small extensions look the most natural.
- These tools run on your own computer and never send the picture anywhere. Each one downloads what it needs the first time, up to 55 MB, and keeps it for later. Expect a few seconds to a minute, depending on the computer.
- Press **B** for the brush and pick one of 20 in the panel: ink, pencil, charcoal, chalk, watercolor, oil, spray and more. The eraser, mask and clone tools use the same brushes. **Smoothing** steadies a shaky line. **[** and **]** change the size, number keys set the opacity, **Shift**-click joins strokes with a straight line and **Alt**-click picks up a color. Open **Customize brush** to change the tip, surface, pressure and tilt, then **Save brush** to keep it on this device.
- Draw with a pen for pressure and tilt; its eraser end erases and its side button picks a color. Once Forma sees a pen, one finger moves the canvas and a resting palm is ignored. **Pen and touch** in the brush panel changes that, and how hard you need to press. Pinch to zoom, tap two fingers to undo and three to redo.
- Select a layer and open **Layer effects** to add an outline, glow, inner shadow, bevel or gradient. Each one stays editable and follows the layer as you paint, type or resize. Lower **Fill** to fade the layer and keep its effects. Use **Copy effects** and **Paste effects** from the command menu to give several layers the same look.
- Choose **Make smart object** to pack the selected layers into one. Resize, warp or grade it as often as you like: Forma always draws it from the original layers. Double-click it to edit what's inside, then choose **Done**. Duplicates share their contents, so one edit changes every copy; **Make this copy independent** separates one. Layer effects and smart objects stay editable in PSD files. Photoshop draws bevels and glows a little differently, and a smart object with a warp, corner radius or brush strokes of its own is saved to a PSD as a picture. A Forma archive keeps all of it.
- Select part of the words in **Edit text** and the font, size, weight and color controls change only those letters. **Bend text** curves a line into an arch, bowl, wave or circle, and **Text inside shape** wraps words to the edges of any closed shape. Groups can hold other groups. Mixed styles stay editable in PSD files and groups keep their structure; bent text and text inside a shape are saved to a PSD as pictures.
- With nothing selected in Photo, **Colors** on the right sets how many colors the project keeps. **High · 16-bit** keeps gradients smooth through strong edits, and **Wide color · Display P3** adds colors that ordinary screens can't show; choose **P3** beside a color to make it as vivid as possible. Both take more memory and draw more slowly, and need a current Chrome or Edge. New projects stay at 8 bits. PNG and PSD files keep all 16 bits, and 16-bit PSD files open with theirs.
- **Preview print colors** shows how the picture will look in ink, and can gray out colors that print can't reach. **Export → Print** saves a CMYK PDF or TIFF for coated paper in Europe or North America. Ask your print shop which profile it wants. The file is one flat picture: text and shapes aren't kept as outlines, and there are no bleed or crop marks. The first use fetches a print profile of 3 to 9 MB, then keeps it on this device.
- For a cutout or sticker, press **C → Trim** in Photo. The crop box fits all visible pixels, including faint edges. Drag a handle to add space. Press **Enter** to crop or **Esc** to cancel. Layers and the original source stay editable.
- Ease a clip between slow and fast with **Clip → Speed ramp**, tap a cut to choose a transition, and export at the right size for YouTube, TikTok or Instagram. See the [Video guide](VIDEO-EDITING.md#speed-ramps).
- To put a cutout over footage, choose **Export → Sticker PNG** in Photo. Set the round border and clear margin. **Save sticker** downloads the PNG, or **Add to shelf** makes it available in Video and Boards on this device. This copy uses visible layers without the canvas color. The trimmed artwork fits within 1,024 px before the border is added.
- A picture, mix or movie sent from another workspace stays linked. Change the cover in Photo and the video updates a few seconds after the change is saved, while the video is open or the next time you open it. The panel on the right says where a linked layer comes from, with **Edit original**. Nothing changes while you play, drag or export, and your trims, position and effects stay. **Project links** lists every link: turn off **Keep up to date** to update only when you choose **Refresh**, or **Unlink** to keep the current picture for good. Links made before this feature update only on **Refresh** until you turn it on. The project keeps its own rendered copy, so it opens without the original. Updating needs access to the original. A video linked to score in Music is still updated by hand.
- Import footage to the bin, set in and out points and edit onto a lane. Drag edges to trim. Press **S** to cut and **Shift + Delete** for ripple delete. Use the rhythm tools to place markers or build an editable montage from selected media. **Shift + P** opens proxies for smoother previews. Keep the source files available for final export.
- To make a cover or title move to the music without cutting it, select one visual clip with no Scale keys. Open **Cut to beat → Pulse clip**, then choose a tempo, detected accents or your own markers. Check the pulse graph, set Zoom and Release, and choose **Add pulses**. The new Scale keys are editable with **Shift + G**. One Undo removes the set.
- Add a title or select a visual clip. Use keyframes and **Shift + G** to adjust curves. Shape separate channels with handles or easing presets and play the transition back. Use **Shift + M** for tracked windows and masks. Inspect the track when the subject moves quickly or goes out of frame.
- **Shift + X** opens the mixer. Balance the music against dialogue, duck the backing and check loudness. Use **Shift + C** to type, import, tap or transcribe captions, then check individual word timings. Review a short test export before rendering a full movie. MP4 and WebM availability depends on browser codecs and hardware.

To score an existing cut, find **Link Video project to score** in Music. Work against picture, then send your mix back to Video. **Send to workspace** also moves selected material between editors. Save frequently when changing workspaces. Use the media shelf for assets you want to reuse.

In Photo or Video, open **Export → Frame pack**. Tap a subject in the artwork or current video frame to see four crops together. Arrow keys move the focus 1% at a time (Shift: 10%). Download one ZIP with square, 4:5, 9:16 and 16:9 PNGs. Each crop uses the largest whole-pixel rectangle at that ratio, from a snapshot up to 2048 pixels on its long edge. The frame pack never changes the canvas or sequence.

To reuse the colors of a cover, video frame or board, open **File → Style kits** and choose **Sample artwork**, **Sample frame** or **Sample board**. Adjust the swatches and choose **Save only** to keep the layers untouched. In the next project, pick the saved project in **From project…**. The ratio compares only Ink and Paper, not text over a changing image.

## Plan and review in Boards

Collect references, draw, pin colors and record a voice memo. Start from a storyboard template or draw frames around groups of references. Arrange the shots, set durations against a soundtrack, present the sequence and send it to Video as an animatic.

Paste or drop almost anything on a board. A web link becomes a card with the page's title and picture (Forma's server reads the page, so other sites see the server, not you). Color codes become a palette, a font file becomes a specimen card, and other text becomes a note. Paste a Forma project's address, or choose **Insert → Add Forma project**, for a card that always shows the latest version. Its play button plays the song or video on the board, and **Open** opens the project.

In any workspace, choose **File → Moodboards** to use what a board has collected. Click a color to apply it to the selection, a font to use it for selected text, or a picture, video or sound to add it. **Add to color pickers** puts a palette first in every color picker on this device.

**Make rough cut**, under Frames, opens the storyboard in Video in one step. A shot built around a video uses the real footage, with anything drawn over it on a track above. If a clip is shorter than its shot, its last picture is held. Other shots become stills. **Rough cut options…** sets the frame rate, shape, camera moves and dialogue captions.

**Present** shows the board full screen and glides from frame to frame. Without frames, it visits each group of cards. Use the arrow keys, Space, a click or a swipe. Click a card on the whole board to look closer. O shows the whole board, N shows a shot's direction, and Escape stops. **Play** still runs the storyboard in time with its soundtrack.

Use **Arrange → Song & project map** to start an arrangement or edit the Song map from Creative library. Each section can change meter, bar count and quarter-note BPM. Set by duration instead to solve for the tempo. Reorder sections with their notes, detach a pair without deleting the cards, then export a timed CSV. Hidden sections are omitted. Existing text-only layouts stay untouched.

In **Project map**, follow connections, find reference cards, play linked copies or export a snapshot of visible notes and connections. CSV includes text you typed, not media files or project access. Select a source card and try “Brainstorm from this card” in the assistant to preview a connected idea. The local suggestion uses the card type; it does not send or analyze media.

Open **Production planner** with **Shift + P**. Add a checklist, assign tasks, mark shot status and drag work between stages. Dates appear in the calendar and the **Schedule** on the home screen. Names are labels. Assigning a task does not invite someone to a project. Share the board or folder separately. Export a CSV for a spreadsheet or an ICS file for a calendar. Each export is a snapshot.

Use **Ctrl / Cmd + Alt + M** to open project notes on the server. Pin feedback to an item or a moment, reply and resolve it together. For detailed edits, work on different items and wait for the save indicator before closing. Changes to the same property may compete. Keep a named version before a large edit.

## Ask Forma

Select a layer, clip or card and press **Ctrl / Cmd + J**. Try “Give it a warm film look”, “Fade in and out over 1 second” or “Create a release checklist”. Review the proposed steps and preview before applying them. Undo reverses the group. Music has its own Assistant panel with note and mix commands. [Assistant and MCP](ASSISTANT.md) explains provider settings and access to project files.

## Where work lives

| Mode | Storage and collaboration |
| --- | --- |
| Local launcher | Browser storage on this device and origin. Temporary music rooms run in host memory. Clearing browser data removes projects, so choose a [backup folder](#back-up-and-use-two-computers). The home page shows how much space they use. **Protect projects** asks the browser not to clear them when the disk fills up. |
| [Hosted studio](RED-HAT.md) | Private accounts, project gallery, folders, shared edits, review notes, media and persistent versions. The server stores the database and media directory together. |
| Portable files | **File → Download project** saves one `.forma` file with everything in it, from any editor. Drop it into any workspace and it opens in the right one. Older `.forma.zip` downloads still open. Links become independent media. Review threads and version history aren't included. |

Music recordings and samples on this device are stored beside each song, not inside it, so an edit doesn't rewrite them. Songs from earlier versions open as they are and convert on their next edit. Forma warns when space runs low. If a save doesn't fit, your last saved version stays intact.

### Back up and use two computers

On the home page choose **Choose folder** under your projects and pick any folder: one on another drive, or one that iCloud Drive, Dropbox, OneDrive or Google Drive keeps on your computer. Forma makes a **Forma Backup** folder inside and copies every project there as you work, with its recordings, media, named versions and notes. It needs Chrome or Edge on a computer, and works while Forma is open. If the browser asks again after a restart, choose **Allow on every visit**, or press **Resume** on the home page.

To use a second computer, choose the same folder there. Projects, favorites, saved looks, brushes and added fonts then travel both ways. Let the cloud app finish before you switch computers.

- **Nothing is overwritten when both computers changed a project.** Forma keeps both. The latest keeps the name, and the other appears beside it as “Name (from iMac)”.
- A project that's open is never changed under you. The newer copy arrives once you close it.
- Deleting a project deletes it on the other computer too, unless it was changed there since. A last copy stays in the folder for 60 days.
- **Older copies** brings back an earlier copy or a deleted project, always as a new project.
- Don't rename or edit files inside **Forma Backup**. Turning backup off leaves the folder as it is.

In a hosted studio the server already carries your projects between devices, and favorites and saved looks follow your account. The folder is then a second copy of the projects you can open. The [host also makes daily backups](RED-HAT.md#daily-backups).

New projects are private by default. A shared folder grants editing access to everything placed inside. A direct grant survives a folder change. Removing access cannot recall a download or media already copied to another project. Check sharing on each destination when transferring private work.

Hosted visual documents support 12 MiB of project data, separate from attached media. Individual uploads can be up to 2 GiB. A portable archive supports up to 512 MiB of source media. Available memory, storage quotas, decoder support and image dimensions also limit practical working sizes. For large projects, keep original media and make server backups. Use the desktop layout for dense timelines, precise masks and large renders.

Automatic captions use optional Whisper weights. Choose a download only if you want it. The browser can fetch weights from Hugging Face or use verified files mirrored on the studio server. Inference runs in the browser. It can be slow on lower-powered devices, and singing or overlapping voices may need manual correction.

## Sharing assets and recovering a revision

On a hosted Studio, open a folder and choose **Folder access → Share with** to review the recipient, projects and shelf files. Nothing is shared until you choose **Confirm folder access**. New additions will also be shared. If someone reorganizes the folder while you review it, open a fresh preview. **Stop sharing** ends inherited access immediately. It does not revoke separate direct shares, downloads or independent copies. An editor's own contributions return to their library.

From **Media shelf → Discover**, preview a sound or search Wikimedia Commons. Check the destination before adding a file. On a hosted studio, choose the private shelf or an existing folder before opening Discover. A shared folder makes added assets visible to its members. The local shelf stays on that device. Save credits for downloaded material.

In Photo, Video or Boards, select an object and open **Transform → Step and repeat**. Set spacing in pixels. Leave Columns at zero to keep moving in a line. For Video, Delay is in seconds. Try a 0.1 second delay and 75% opacity for an echo on a title. Each copy remains editable. Undo removes the batch.

Choose **Version history → Compare** to preview a saved revision beside the current composition. Select one item and **Recover as copy** to bring it into the current project. The copy is an ordinary edit and appears for collaborators. In Music, use **Version history → Recover part** to copy a track or region instead.
