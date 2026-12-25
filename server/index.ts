import { resolve } from 'node:path'
import { createApp } from './app'

const port = Number(process.env.PORT ?? 3000)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT 应为 1 到 65535 的整数')

process.umask(0o077)
const app = createApp({
  dbPath: resolve(process.env.DATA_DIR || './data', 'relay-rate.sqlite'),
  password: process.env.ADMIN_PASSWORD ?? '',
  secureCookies: process.env.SECURE_COOKIES === '1',
  trustProxy: process.env.TRUST_PROXY === '1',
})

const server = app.listen(port, () => console.log(`Relay Rate 已启动，端口 ${port}`))
function stop() {
  server.close(() => {
    app.locals.close()
    process.exitCode = 0
  })
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
