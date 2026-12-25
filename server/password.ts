import { randomBytes, scrypt, scryptSync, timingSafeEqual } from 'node:crypto'

// Each derivation needs about 32 MiB. Only startup runs synchronously.
const options = { N: 32768, r: 8, p: 3, maxmem: 48 * 1024 * 1024 }
const newSalt = () => randomBytes(16).toString('hex')
const encode = (salt: string, key: Buffer) => `${salt}:${key.toString('hex')}`

export function bootstrapCredential(password: string, previous?: string) {
  const salt = previous?.split(':')[0] ?? newSalt()
  return encode(salt, scryptSync(password, salt, 32, options))
}

export function deriveCredential(password: string, salt = newSalt()) {
  return new Promise<string>((resolve, reject) => {
    scrypt(password, salt, 32, options, (error, key) => {
      if (error) reject(error)
      else resolve(encode(salt, key))
    })
  })
}

export async function matchesPassword(password: string, credential: string) {
  const candidate = await deriveCredential(password, credential.split(':')[0])
  return timingSafeEqual(Buffer.from(candidate), Buffer.from(credential))
}
