// Uruchomienie backendu: node --experimental-sqlite serwer/start.js
// Ustawienia przez zmienne środowiskowe:
//   PORT  – port HTTP (domyślnie 3001)
//   HOST  – adres nasłuchu (domyślnie 127.0.0.1; na serwerze deweloperskim 0.0.0.0)
//   PRODUKCJA=1 – publiczny serwer: pusta baza nie dostanie kont z hasłem demo z repo
//   HASLO_STARTOWE – hasło kont zakładanych w pustej bazie (na publicznym serwerze wymagane, trzymać poza repo)
//   BAZA  – plik bazy SQLite (domyślnie serwer/dane/team-environment.db)
import { fileURLToPath } from 'node:url'
import { Baza } from './baza.js'
import { utworzSerwer } from './app.js'

const PORT = Number(process.env.PORT ?? 3001)
const HOST = process.env.HOST ?? '127.0.0.1'
const BAZA = process.env.BAZA ?? fileURLToPath(new URL('./dane/team-environment.db', import.meta.url))

const hasloStartowe = process.env.HASLO_STARTOWE || (process.env.PRODUKCJA === '1' ? null : undefined)

let baza
try { baza = new Baza(BAZA, { hasloStartowe }) } catch (e) { console.error(e.message); process.exit(1) }
const serwer = utworzSerwer(baza, { log: (t) => console.log(new Date().toLocaleTimeString('pl-PL'), t) })

serwer.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`Port ${PORT} jest zajęty. Backend już działa albo inny program używa tego portu (zmień PORT=...).`)
  else console.error(e)
  process.exit(1)
})

serwer.listen(PORT, HOST, () => {
  console.log(`Team Environment API: http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}/api/zdrowie`)
  console.log(`Baza danych: ${BAZA}`)
})

function zamknij() {
  serwer.close()
  serwer.closeAllConnections?.()
  baza.zamknij()
  process.exit(0)
}
process.on('SIGINT', zamknij)
process.on('SIGTERM', zamknij)
