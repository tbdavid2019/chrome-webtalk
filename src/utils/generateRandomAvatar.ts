import { createAvatar } from '@dicebear/core'
import { create, meta, schema } from '@dicebear/lorelei-neutral'

const DEFAULT_STYLE = { create, meta, schema }

const svgToBase64 = (svg: string): string => {
  const bytes = new TextEncoder().encode(svg)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary)
}

const generateRandomAvatar = async (_targetSize: number) => {
  const seed = Math.random().toString(36).slice(2, 10)
  const avatar = createAvatar(DEFAULT_STYLE, {
    seed,
    size: 128
  })

  return `data:image/svg+xml;base64,${svgToBase64(avatar.toString())}`
}

export default generateRandomAvatar
