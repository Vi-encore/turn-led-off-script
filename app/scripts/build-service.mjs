// Builds the Python service into ../dist/led-service (packaging/build_service.py)
// with the repo's .venv, or the Python in LED_SERVICE_PYTHON.
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'

const repoRoot = resolve(import.meta.dirname, '../..')
const python = process.env.LED_SERVICE_PYTHON || join(repoRoot, '.venv', 'Scripts', 'python.exe')
const r = spawnSync(python, [join(repoRoot, 'packaging', 'build_service.py'), '--log-level=WARN'], { stdio: 'inherit' })
if (r.error) {
  console.error(`could not run ${python}: ${r.error.message}`)
  process.exit(1)
}
process.exit(r.status ?? 1)
