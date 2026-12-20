# Starvault Video Creator

Video and image editor for people who make STARVAULT content. It runs in the browser, with the clips, heroes, skills and items of the official Creator & Press Kit already in the library.

![The editor with a hero thumbnail open](docs/editor.png)

- **Video**: several tracks, trim, split, speed, transitions, keyframes, captions from SRT, sound. Exports MP4 or WebM.
- **Images**: thumbnails, posts and banners with layers. Exports PNG, JPG or WebP.
- **Items**: the 39 upgrades with the official type, price and description, ready to drop into a build or an item card.
- **Scenes**: hero intro, versus, item build, tier list, victory, end card and more. They are ordinary clips, so everything can be changed.
- **Private**: projects and imported files are stored in your browser and are not uploaded. Save a project file to keep a copy or move to another computer.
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

Four more tests drive a real Chrome. `ui` and `e2e` need `ffmpeg`. Set `CHROME` to its path if it is not in the usual Windows folder:

```
node tests/ui.mjs http://localhost:5173/
node tests/e2e.mjs http://localhost:5173/
node tests/scenes.mjs http://localhost:5173/
node tests/phone.mjs http://localhost:5173/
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
