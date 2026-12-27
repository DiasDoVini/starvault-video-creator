# Starvault Video Creator

Video and image editor for people who make STARVAULT content. It runs in the browser, with the clips, heroes, skills and items of the official Creator & Press Kit already in the library.

![The editor with a hero thumbnail open](docs/editor.png)

- **Video**: several tracks, trim, split, speed, transitions, keyframes, captions from SRT, sound. Exports MP4 or WebM.
- **Images**: thumbnails, posts and banners with layers. Exports PNG, JPG or WebP.
- **Items**: the 39 upgrades with the official type, price and description, ready to drop into a build or an item card.
- **Scenes**: hero intro, versus, item build, tier list, victory, end card and more. They are ordinary clips, so everything can be changed.
- **Private**: projects and imported files are stored in your browser and are not uploaded. Save a project file to keep a copy or move to another computer. Visits are counted with [GoatCounter](https://www.goatcounter.com/), without cookies and without any outside script: only the kind of screen (home, editor, gallery...) and the screen size are sent, and browsers that ask not to be tracked are not counted.
- **Ready-made videos**: hero guide, top 5 plays, patch notes, match recap and build guide, with marked places for your own footage. Builds and duels saved in the Starvault calculator become scenes.
- **From the Starvault calculator**: a strategy drawn on its map becomes a tactical board video, two teams of five become a versus and line-ups, and its range view becomes a picture. The page `#/calculator` (or `#/calculator?kind=plan|teams|range`) lists everything it saved in the same browser, so the calculator can link straight to it.
- **Tactical board**: heroes on the official map, routes, arrows, zones and labels, explained step by step. Arrows that draw themselves also work on their own.
- **Tournaments and streams**: bracket, score, line-up, schedule, and overlays with countdowns, filled in through a form.
- **Time and camera**: freeze frame, slow motion and zoom on a play, green screen, masks in the game's shapes, and one-tap camera corners.
- **Beats**: see the beat of your music, snap to it, and cut your clips on it.
- **More ways out**: GIF, animated PNG, PNG frames and transparent WebM for OBS, with presets for Discord emoji and stickers.
- **Safe work**: automatic copies to a folder (Chrome and Edge on a computer), one backup file with everything, and the editor opens without internet.
- **Automatic captions**: turns the voice of a video into captions inside the browser, with each word highlighted as it is said. The speech model is downloaded once from Hugging Face, when you ask for it, and the sound never leaves the device.
- **Scenes of your own**: save clips as a scene, fill it in again in any size, share it by file or link, and browse the [scene gallery](https://diasdovini.github.io/starvault-video-creator/#/gallery). [How to send one](CONTRIBUTING.md).
- **Channel brand**: save your name, @handle, logo and two colours once, and every scene uses them.
- **Narration**: record it straight onto the timeline, with the other sounds going down while you talk.
- **Highlights**: mark the best moments with M and turn a long match into a highlight cut.
- **Copies**: make the other sizes of a project in one step, or the same project in English or Portuguese. The original stays as it is.
- **Publishing assistant**: drafts the title, description, chapters and hashtags from your project, checks the video against each network, and shows how a thumbnail looks at small sizes.
- **Before and after**: a scene that compares a hero, skill or item between two versions, with the numbers you type.
- **Several items**: select with a rectangle or by tapping, then align, space out and group; zoom the preview with the wheel or two fingers.
- **Phones and tablets**: the preview stays on screen, two fingers move, resize and turn, and the result goes to the share sheet. It can be added to the home screen.
- **English by default, Portuguese in one click.**

Export needs a browser with WebCodecs, such as a recent Chrome or Edge.

## Use it with an agent (MCP)

The site has a page called **For agents** with the MCP server to download: one file, no install, Node.js 18 or newer. With it, an agent can search the kit, build and change projects, look at frames and export files while you watch.

```
claude mcp add starvault --scope user -- node "/path/to/starvault-mcp.mjs"
```

The server listens on 127.0.0.1 only and accepts only this site, with a pairing code that you approve in the page.

## Development

```
npm install
npm run mcp     # builds the MCP server into public/mcp
npm run dev     # http://localhost:5173
npm test        # timeline, templates and MCP server
npm run build   # the site, in dist/
```

More tests drive a real Chrome, one per file in `tests/*.mjs`. Some need `ffmpeg`. Set `CHROME` to its path if it is not in the usual Windows folder:

```
node tests/ui.mjs http://localhost:5173/
node tests/e2e.mjs http://localhost:5173/
node tests/scenes.mjs http://localhost:5173/
node tests/phone.mjs http://localhost:5173/
node tests/offline.mjs dist            # after a build
node scripts/hear-kit.mjs http://localhost:5173/   # after adding sounds or clips to the kit
```

To use a local site with the MCP server, set `STARVAULT_SITE=http://localhost:5173/`.

| Folder | What is in it |
|---|---|
| `src/model` | project format, timeline operations, scenes |
| `src/engine` | one renderer for preview, stills and export |
| `src/store` | saved projects, undo, library |
| `src/ui` | screens |
| `src/commands.ts` | every action an agent can take |
| `mcp` | MCP server |
| `scripts` | builds `public/kit` from the original kit |

A push to `main` publishes the site with GitHub Actions.

## License

The code is MIT. The files in `public/kit` belong to Theia Games and are not covered by it: see [public/kit/LICENSE.txt](public/kit/LICENSE.txt). Teko, Orbitron and Saira use the SIL Open Font License.

Community tool, not an official Theia Games product.
