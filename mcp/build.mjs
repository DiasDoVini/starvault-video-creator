// Bundles the MCP server into one file with no install step, and packs the same file as a Claude Desktop extension.
import { build } from 'esbuild'
import { strToU8, zipSync } from 'fflate'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const at = p => fileURLToPath(new URL(p, import.meta.url))
const pkg = JSON.parse(readFileSync(at('../package.json'), 'utf8')), out = at('../public/mcp/')
mkdirSync(out, { recursive: true })
await build({
  entryPoints: [at('server.mjs')], outfile: `${out}starvault-mcp.mjs`, bundle: true, platform: 'node', format: 'esm', target: 'node18', minify: true, legalComments: 'none',
  define: { __SITE__: JSON.stringify(pkg.homepage), __VERSION__: JSON.stringify(pkg.version) },
  external: ['bufferutil', 'utf-8-validate'],
  banner: { js: `// Starvault Video Creator MCP server ${pkg.version}. Source: ${pkg.repository.url}\nimport{createRequire as __cr}from'node:module';const require=__cr(import.meta.url);` },
})
const code = readFileSync(`${out}starvault-mcp.mjs`)
const names = [...readFileSync(at('server.mjs'), 'utf8').matchAll(/^(?:tool|pass)\('([a-z_]+)', '((?:[^'\\]|\\.)*)'/gm)].map(([, name, description]) => ({ name, description: description.replace(/\\'/g, "'") }))
const manifest = {
  manifest_version: '0.3', name: pkg.name, display_name: 'Starvault Video Creator', version: pkg.version,
  description: 'Edit STARVAULT videos and thumbnails in the browser editor, with an agent.',
  author: { name: pkg.author }, homepage: pkg.homepage, repository: { type: 'git', url: pkg.repository.url }, license: pkg.license, icon: 'icon.png',
  server: { type: 'node', entry_point: 'server/starvault-mcp.mjs', mcp_config: { command: 'node', args: ['${__dirname}/server/starvault-mcp.mjs'], env: {} } },
  tools: names, compatibility: { platforms: ['win32', 'darwin', 'linux'], runtimes: { node: '>=18.0.0' } },
}
writeFileSync(`${out}starvault-video-creator.mcpb`, zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest, null, 2)), 'icon.png': readFileSync(at('icon.png')), 'server/starvault-mcp.mjs': code }, { level: 9 }))
writeFileSync(`${out}info.json`, JSON.stringify({ version: pkg.version, bytes: code.length, tools: names }))
console.log(`MCP server ${pkg.version}: ${(code.length / 1024).toFixed(0)} KB, ${names.length} tools`)
