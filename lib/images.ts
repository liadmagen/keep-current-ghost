import probe from 'probe-image-size'
import { getCache, setCache } from '@lib/cache'

import { createReadStream, createWriteStream, existsSync, mkdirSync } from 'fs'
import { join } from 'path'
import { processEnv } from '@lib/processEnv'
import { promisify } from 'util'

const streamPipeline = promisify(require('stream').pipeline)

/**
 * Determine image dimensions
 *
 * probe-image-size reacts sensitivily on bad network connections
 * See: https://github.com/nodeca/probe-image-size/issues/46
 * Frequent fails signify bad network connections
 *
 * Current measures:
 *
 * 1. Caching results to fs
 * 2. Retries on fail
 * 3. Reduced network timeouts to speed up retries
 *
 */

const maxAttempts = 3
const read_timeout = 3000 // ms
const response_timeout = 3000 // ms

export interface Dimensions {
  width: number
  height: number
}

export const imageDimensions = async (url: string | undefined | null, noCache?: boolean): Promise<Dimensions | null> => {
  if (!url) return null
  if (url.startsWith('//')) url = `https:${url}`

  const cacheKey = (!noCache && encodeURIComponent(url)) || null
  const cached = getCache<Dimensions>(cacheKey)
  if (cached) return cached

  let dimensions: Dimensions | null = null
  for (let attempt = 1; attempt <= maxAttempts && !dimensions; attempt++) {
    try {
      const { width, height } = await probe(url, { read_timeout, response_timeout })
      dimensions = { width, height }
    } catch (error: any) {
      // Dead or unsupported images won't get better by retrying. One broken
      // image in an article must never fail the page or the whole build.
      const permanent = error?.code === 'ECONTENT' || (error?.status >= 400 && error?.status < 500)
      if (permanent || attempt === maxAttempts) {
        console.warn(`images.ts: Could not determine image dimensions (${error?.message}) for url: ${url}`)
        return null
      }
    }
  }
  if (!dimensions || 0 === dimensions.width + dimensions.height) return null

  setCache(cacheKey, dimensions)
  return dimensions
}

export const imageDimensionsFromFile = async (file: string, noCache?: boolean) => {
  if (!file) return null

  const cacheKey = (!noCache && encodeURIComponent(file)) || null
  const cached = getCache<Dimensions>(cacheKey)
  if (cached) return cached

  const { width, height } = await probe(createReadStream(file))
  if (0 === width + height) return null

  setCache(cacheKey, { width, height })
  return { width, height }
}

/**
 * If the sourceImage flag is set, stream images
 * from localhost to the public image folder
 */

const imageRoot = join(process.cwd(), 'public/images')

export const normalizedImageUrl = async (url: string) => {
  const localhostRegExp = /^http:\/\/\w+(\.\w+)*(:[0-9]+)?\/?(\/.*)*\/(.*)$/
  const filename = url.match(localhostRegExp)?.reverse()[0]

  if (processEnv.nextImages.source && filename) {
    const filePath = join(imageRoot, filename)

    if (!existsSync(filePath)) {
      const response = await fetch(url)
      if (!response.ok) throw new Error(`images.ts: unexpected response ${response.statusText}`)
      await streamPipeline(response.body, createWriteStream(filePath))
    }
    return `${processEnv.siteUrl}/images/${filename}`
  }
  return url.startsWith('//') ? `https:${url}` : url
}
