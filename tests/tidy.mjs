// Runs voice.py with any Python that has numpy. Without one there is nothing to check here.
import { spawnSync } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
const found = [process.env.PYTHON, 'python3', join(homedir(), '.monocut/voice/env/bin/python'), join(homedir(), '.monocut/upscale/env/bin/python')]
  .find((p) => p && spawnSync(p, ['-c', 'import numpy']).status === 0)
if (!found) console.log('SKIPPED: no Python with numpy')
else {
  const r = spawnSync(found, ['tests/voice.py'], { encoding: 'utf8' })
  console.log(r.stdout + r.stderr)
  process.exitCode = r.status
}
