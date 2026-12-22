import { createHash, timingSafeEqual } from 'crypto'
import { NextApiRequest, NextApiResponse } from 'next'
import { PostOrPage } from '@tryghost/content-api'

import { collections } from '@lib/collections'
import { getAllSettings } from '@lib/ghost'
import { resolveUrl, isValidSlug } from '@utils/routing'

/**
 * On-demand revalidation, to be called by Ghost webhooks
 *
 * POST /api/v1/revalidate?secret=<JAMIFY_REVALIDATE_TOKEN>
 *
 * Regenerates the home page plus everything that shows the changed post or page.
 */

type Change = { current?: Partial<PostOrPage>; previous?: Partial<PostOrPage> }

const hash = (text: string) => createHash('sha256').update(text).digest()

const isAuthorized = (secret: unknown) => {
  const token = process.env.JAMIFY_REVALIDATE_TOKEN
  return !!token && typeof secret === 'string' && timingSafeEqual(hash(secret), hash(token))
}

const affectedPaths = ({ current = {}, previous = {} }: Change, cmsUrl?: string) => {
  const paths: string[] = []

  // `previous` only lists changed fields: it has the old slug, tags and authors
  for (const node of [current, previous]) {
    const { slug, url, tags, authors } = node
    if (slug && isValidSlug(slug)) {
      const collectionPath = collections.getCollectionByNode(node as PostOrPage)
      paths.push(resolveUrl({ cmsUrl, collectionPath, slug, url: node === current ? url : undefined }))
    }
    tags?.forEach((tag) => isValidSlug(tag.slug) && tag.visibility !== 'internal' && paths.push(`/tag/${tag.slug}`))
    authors?.forEach((author) => isValidSlug(author.slug) && paths.push(`/author/${author.slug}`))
  }
  return paths
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (!isAuthorized(req.query.secret)) return res.status(401).json({ message: 'Invalid token' })
  if (req.method !== 'POST') return res.status(405).json({ message: 'Wrong request method' })

  const { post, page } = (req.body || {}) as { post?: Change; page?: Change }
  const { url: cmsUrl } = await getAllSettings()
  const affected = [post, page].flatMap((change) => (change ? affectedPaths(change, cmsUrl) : []))

  // Cached pages are stored without a trailing slash
  const paths = Array.from(new Set(['/', ...affected].map((path) => path.replace(/(.)\/$/, '$1'))))
  const results = await Promise.allSettled(paths.map((path) => res.revalidate(path)))
  const failed = paths.filter((_, i) => results[i].status === 'rejected')
  if (failed.length > 0) console.warn('revalidate: failed for', failed)

  return res.status(failed.length > 0 ? 500 : 200).json({ revalidated: paths.filter((path) => !failed.includes(path)), failed })
}
