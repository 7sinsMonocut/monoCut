import { readFileSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'

const read = name => readFileSync(name,'utf8')
const meta = JSON.parse(execFileSync('cargo',['metadata','--format-version','1','--locked','--offline','--filter-platform','wasm32-unknown-unknown']))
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
notices.add(packages.join('\n'))
const licenses = [...notices].join('\n\n').replaceAll('&','&amp;').replaceAll('<','&lt;')
const offline = read('dist/index.html').replace('</body>', () => '<template id="licenses">'+licenses+'</template></body>')
for (const name of ['index.html','monoCut.html']) writeFileSync('dist/'+name,offline)
execFileSync(process.platform === 'win32' ? 'python' : 'python3',['scripts/icons.py'])
mkdirSync('dist/site',{recursive:true})
const site = offline.replace('</head>',`
<link rel="manifest" href="./manifest.webmanifest">
<link rel="apple-touch-icon" href="./icon-192.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<script>if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js')</script>
</head>`)
writeFileSync('dist/site/index.html',site)
for (const n of [192,512]) copyFileSync('dist/icon-'+n+'.png','dist/site/icon-'+n+'.png')
copyFileSync('packaging/pwa/manifest.webmanifest','dist/site/manifest.webmanifest')
const id = createHash('sha256').update(site).digest('hex').slice(0,16)
writeFileSync('dist/site/sw.js',read('packaging/pwa/sw.js').replace('__VERSION__',id))
writeFileSync('dist/site/.nojekyll','')
