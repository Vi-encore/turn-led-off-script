// Writes resources/icon.ico from the tray bulb drawing (see src/main/appIcon.ts).
// Run with `npm run icon`. Vite's module runner loads the TypeScript source
// the same way the build does. `--preview <file.png>` also writes the 256 px
// image, for looking at it.
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runnerImport } from 'vite'

const { module } = await runnerImport(resolve(import.meta.dirname, '../src/main/appIcon.ts'))
const out = resolve(import.meta.dirname, '../resources/icon.ico')
writeFileSync(out, module.appIcon())
console.log(`wrote ${out}`)
const preview = process.argv.indexOf('--preview')
if (preview > 0) {
  const png = resolve(process.argv[preview + 1])
  writeFileSync(png, module.appIconPng(256))
  console.log(`wrote ${png}`)
}
