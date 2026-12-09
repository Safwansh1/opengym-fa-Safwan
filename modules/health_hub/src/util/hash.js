import { createHash } from 'node:crypto'

export const sha256 = buf => createHash('sha256').update(buf).digest('hex')
export const sha1 = text => createHash('sha1').update(text).digest('hex')
