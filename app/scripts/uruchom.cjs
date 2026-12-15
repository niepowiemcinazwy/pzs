// Buduje front (Vite), uruchamia backend (app/serwer) i aplikację Electron.
// Usuwa ELECTRON_RUN_AS_NODE, które ustawia np. terminal VS Code (inaczej Electron startuje jak zwykły Node).
// TE_BEZ_SERWERA=1 – start bez backendu (tryb demo).
const { spawnSync, spawn } = require('child_process')
const path = require('path')

const katalog = path.join(__dirname, '..')
const budowanie = spawnSync(process.execPath, [path.join(katalog, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'], { cwd: katalog, stdio: 'inherit' })
if (budowanie.status !== 0) process.exit(budowanie.status ?? 1)

// backend działa na zwykłym Node.js (SQLite z node:sqlite), osobno od Electrona
let backend = null
if (!process.env.TE_BEZ_SERWERA) {
  backend = spawn(process.execPath, ['--experimental-sqlite', '--no-warnings', path.join(katalog, 'serwer', 'start.js')], { cwd: katalog, stdio: 'inherit' })
  backend.on('exit', (kod) => { if (kod) console.log(`Backend zakończył się kodem ${kod} (aplikacja działa dalej; jeśli backend już był uruchomiony, to w porządku).`) })
}

const electron = require('electron')
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
spawn(electron, ['.'], { cwd: katalog, stdio: 'inherit', env }).on('exit', (kod) => {
  backend?.kill()
  process.exit(kod ?? 0)
})
