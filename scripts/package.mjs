import { readFileSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'

const read = name => readFileSync(name,'utf8')
const meta = JSON.parse(execFileSync('cargo',['metadata','--format-version','1','--locked','--offline','--filter-platform','wasm32-unknown-unknown']))
const app = meta.packages.find(pkg => pkg.name === 'monocut')
if (!app) throw new Error('monoCut package metadata was not found')
const appVersion = app.version
const notices = new Set([read('LICENSE')])
const packages = []
for (const pkg of meta.packages) {
  packages.push([pkg.name,pkg.version,pkg.license].join(' '))
  const dir = dirname(pkg.manifest_path)
  if (pkg.license.includes('Apache-2.0')) {
    if (pkg.name === 'wasm-bindgen') notices.add(read(join(dir,'LICENSE-APACHE')))
    if (pkg.license.includes('Unicode')) notices.add(read(join(dir,'LICENSE-UNICODE')))
  } else {
    for (const name of ['LICENSE-MIT','LICENSE','LICENSE.md']) {
      try { notices.add(read(join(dir,name))); break } catch {}
    }
  }
}
const version = JSON.parse(read('node_modules/mediabunny/package.json')).version
notices.add('Mediabunny ' + version + ' (MPL-2.0). Source available at https://registry.npmjs.org/mediabunny/-/mediabunny-' + version + '.tgz')
notices.add(read('node_modules/mediabunny/LICENSE'))
const aac = JSON.parse(read('node_modules/@mediabunny/aac-encoder/package.json')).version
notices.add('Mediabunny AAC encoder ' + aac + ' (MPL-2.0), with FFmpeg libavcodec (LGPL-2.1-or-later). Source available at https://registry.npmjs.org/@mediabunny/aac-encoder/-/aac-encoder-' + aac + '.tgz and https://github.com/Vanilagy/mediabunny/tree/main/packages/aac-encoder')
notices.add(read('node_modules/@mediabunny/aac-encoder/licenses/ffmpeg/COPYING.LGPLv2.1'))
for(const name of ['@noble/hashes','@zip.js/zip.js','fzstd','three']) notices.add(name+'\n'+read('node_modules/'+name+'/LICENSE'))
notices.add('three-vrm '+JSON.parse(read('node_modules/@pixiv/three-vrm/package.json')).version+' (MIT)\n'+read('node_modules/@pixiv/three-vrm/LICENSE'))
notices.add('Humanoit (MIT), https://github.com/azakhary/humanoit: how light spreads in skin, and its fine surface\n'+read('LICENSES/humanoit.txt'))
notices.add('GNM Body by Google (Apache-2.0), https://github.com/google/GNM: the shapes and joints of the realistic people, changed for monoCut\n'+read('LICENSES/gnm.txt'))
notices.add(packages.join('\n'))
const licenses = [...notices].join('\n\n').replaceAll('&','&amp;').replaceAll('<','&lt;')
const offline = read('dist/index.html').replace('</body>', () => '<template id="licenses">'+licenses+'</template></body>')
const branded = offline.replace('<meta name="theme-color"', `<meta name="application-version" content="${appVersion}">\n  <meta name="theme-color"`)
// The single file carries its own icon, so it asks for nothing else wherever it is opened.
const icon = (name, type) => `href="data:${type};base64,${readFileSync('docs/'+name).toString('base64')}"`
const single = branded.replace('href="./icon-32.png"', icon('icon-32.png','image/png')).replace('href="./icon.svg"', icon('icon.svg','image/svg+xml')).replace(/\s*<link rel="apple-touch-icon"[^>]*>/, '')
writeFileSync('dist/index.html',branded)
writeFileSync('dist/monoCut.html',single)
execFileSync(process.platform === 'win32' ? 'python' : 'python3',['scripts/icons.py'])
mkdirSync('dist/site',{recursive:true})
const site = branded.replace('</head>',`
<link rel="manifest" href="./manifest.webmanifest">
<link rel="apple-touch-icon" href="./icon-192.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<script>if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js')</script>
</head>`)
writeFileSync('dist/site/index.html',site)
for (const n of [16,24,32,48,64,128,180,192,256,512]) copyFileSync('dist/icon-'+n+'.png','dist/site/icon-'+n+'.png')
copyFileSync('dist/icon.svg','dist/site/icon.svg')
copyFileSync('docs/editor.png','dist/site/social-card.png')
copyFileSync('packaging/pwa/manifest.webmanifest','dist/site/manifest.webmanifest')
const id = createHash('sha256').update(site).digest('hex').slice(0,16)
writeFileSync('dist/site/sw.js',read('packaging/pwa/sw.js').replace('__VERSION__',id))
writeFileSync('dist/site/robots.txt','User-agent: *\nAllow: /\nSitemap: https://7sinsmonocut.github.io/monoCut/sitemap.xml\n')
writeFileSync('dist/site/sitemap.xml','<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://7sinsmonocut.github.io/monoCut/</loc><changefreq>monthly</changefreq></url></urlset>\n')
copyFileSync('docs/people-1.bin','dist/site/people-1.bin')
writeFileSync('dist/site/.nojekyll','')
// GitHub Pages publishes from /docs on main. Keep that deployed copy in sync
// with the same build output used for desktop and mobile packaging.
mkdirSync('docs',{recursive:true})
for (const name of ['index.html','manifest.webmanifest','sw.js','robots.txt','sitemap.xml','.nojekyll',
  'icon.svg','social-card.png', ...[16,24,32,48,64,128,180,192,256,512].map(n => `icon-${n}.png`)]) {
  copyFileSync(`dist/site/${name}`,`docs/${name}`)
}
