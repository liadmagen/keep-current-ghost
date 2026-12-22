import { parse as urlParse, UrlWithStringQuery } from 'url'
import GhostContentAPI, { Params, PostOrPage, SettingsResponse, Pagination, PostsOrPages, Tag, Author } from '@tryghost/content-api'
import { normalizePost } from '@lib/ghost-normalize'
import { Node } from 'unist'
import { collections as config } from '@routesConfig'
import { Collections } from '@lib/collections'

import { ghostAPIUrl, ghostAPIKey, processEnv, ProcessEnvProps } from '@lib/processEnv'
import { imageDimensions, normalizedImageUrl, Dimensions } from '@lib/images'
import { IToC } from '@lib/toc'

import { contactPage } from '@appConfig'

export interface NextImage {
  url: string
  dimensions: Dimensions
}

export interface NavItem {
  url: string
  label: string
}

interface BrowseResults<T> extends Array<T> {
  meta: { pagination: Pagination }
}

export interface GhostSettings extends SettingsResponse {
  processEnv: ProcessEnvProps
  secondary_navigation?: NavItem[]
  iconImage?: NextImage
  logoImage?: NextImage
  coverImage?: NextImage
}

export interface GhostTag extends Tag {
  featureImage?: NextImage
}

export interface GhostAuthor extends Author {
  profileImage?: NextImage
}

export interface GhostPostOrPage extends PostOrPage {
  featureImage?: NextImage | null
  htmlAst?: Node | null
  toc?: IToC[] | null
}

export interface GhostPostsOrPages extends BrowseResults<GhostPostOrPage> {}

export interface GhostTags extends BrowseResults<GhostTag> {}

export interface GhostAuthors extends BrowseResults<GhostAuthor> {}

const api = ghostAPIUrl ? new GhostContentAPI({
  url: ghostAPIUrl,
  key: ghostAPIKey,
  version: 'v6.0',
}) : null
const hasApi = !!api

const postAndPageFetchOptions: Params = {
  limit: 'all',
  include: ['tags', 'authors', 'count.posts'],
  order: ['featured DESC', 'published_at DESC'],
}

const tagAndAuthorFetchOptions: Params = {
  limit: 'all',
  include: 'count.posts',
}

const postAndPageSlugOptions: Params = {
  limit: 'all',
  fields: 'slug',
}

const excludePostOrPageBySlug = () => {
  if (!contactPage) return ''
  return 'slug:-contact'
}

// helpers

/**
 * Failed CMS requests must throw in production: a failed regeneration makes
 * Next.js keep serving the last good page, whereas returning empty data would
 * get an empty page cached until the next revalidation.
 * In development the site can still be started without a reachable CMS.
 */
const fallbackInDev = <T>(name: string, err: unknown, fallback: T): T => {
  if (process.env.NODE_ENV === 'production') throw err
  console.warn(`${name}: failed to fetch from Ghost API, using defaults.`, err)
  return fallback
}

const emptyList = <T>() => Object.assign([], { meta: { pagination: { page: 1, limit: 0, pages: 0, total: 0 } } }) as unknown as T

const isNotFound = (err: any) => err?.response?.status === 404

/**
 * Ghost 6 caps `limit` at 100 (also for `limit: 'all'`), so follow the pagination.
 */
async function browseAll<T>(browse: (options: Params) => Promise<BrowseResults<T>>, options: Params): Promise<BrowseResults<T>> {
  const first = await browse(options)
  if (options.limit !== 'all') return first

  const results: T[] = [...first]
  for (let next = first.meta.pagination.next; next; ) {
    const page = await browse({ ...options, page: next })
    results.push(...page)
    next = page.meta.pagination.next
  }
  return Object.assign(results, { meta: first.meta })
}

/**
 * Post cards never show the article body. Dropping it keeps list pages (and
 * therefore the data written to the ISR cache) small.
 */
const withoutContent = <T extends PostOrPage>(posts: BrowseResults<T>): BrowseResults<T> => {
  const results = posts.map((post) => {
    const { html, ...card } = post
    return card as T
  })
  return Object.assign(results, { meta: posts.meta })
}

export const createNextImage = async (url?: string | null): Promise<NextImage | undefined> => {
  if (!url) return undefined
  const normalizedUrl = await normalizedImageUrl(url)
  const dimensions = await imageDimensions(normalizedUrl)
  return (dimensions && { url: normalizedUrl, dimensions }) || undefined
}

async function createNextFeatureImages(nodes: BrowseResults<Tag | PostOrPage>): Promise<GhostTags | PostsOrPages> {
  const { meta } = nodes
  const images = await Promise.all(nodes.map((node) => createNextImage(node.feature_image)))
  const results = nodes.map((node, i) => ({ ...node, ...(images[i] && { featureImage: images[i] }) }))
  return Object.assign(results, { meta })
}

async function createNextProfileImages(nodes: BrowseResults<Author>): Promise<GhostAuthors> {
  const { meta } = nodes
  const images = await Promise.all(nodes.map((node) => createNextImage(node.profile_image)))
  const results = nodes.map((node, i) => ({ ...node, ...(images[i] && { profileImage: images[i] }) }))
  return Object.assign(results, { meta })
}

export async function createNextProfileImagesFromAuthors(nodes: Author[] | undefined): Promise<Author[] | undefined> {
  if (!nodes) return undefined
  const images = await Promise.all(nodes.map((node) => createNextImage(node.profile_image)))
  return nodes.map((node, i) => ({ ...node, ...(images[i] && { profileImage: images[i] }) }))
}

async function createNextProfileImagesFromPosts(nodes: BrowseResults<PostOrPage>): Promise<PostsOrPages> {
  const { meta } = nodes
  const authors = await Promise.all(nodes.map((node) => createNextProfileImagesFromAuthors(node.authors)))
  const results = nodes.map((node, i) => ({ ...node, ...(authors[i] && { authors: authors[i] }) }))
  return Object.assign(results, { meta })
}

export async function getAllSettings(): Promise<GhostSettings> {
  try {
    if (!hasApi) throw new Error('Ghost API not configured')
    const settings = await api!.settings.browse()
    settings.url = settings?.url?.replace(/\/$/, ``)

    const iconImage = await createNextImage(settings.icon)
    const logoImage = await createNextImage(settings.logo)
    const coverImage = await createNextImage(settings.cover_image)

    const result = {
      processEnv,
      ...settings,
      ...(iconImage && { iconImage }),
      ...(logoImage && { logoImage }),
      ...(coverImage && { coverImage }),
    }
    return result
  } catch (err) {
    return fallbackInDev('getAllSettings', err, {
      processEnv,
      title: 'Site',
      description: '',
      url: processEnv.siteUrl || '',
    } as unknown as GhostSettings)
  }
}

export async function getAllTags(): Promise<GhostTags> {
  try {
    if (!hasApi) throw new Error('Ghost API not configured')
    const tags = await browseAll<Tag>((o) => api!.tags.browse(o), tagAndAuthorFetchOptions)
    return await createNextFeatureImages(tags)
  } catch (err) {
    return fallbackInDev('getAllTags', err, emptyList<GhostTags>())
  }
}

export async function getAllAuthors() {
  try {
    if (!hasApi) throw new Error('Ghost API not configured')
    const authors = await browseAll<Author>((o) => api!.authors.browse(o), tagAndAuthorFetchOptions)
    return await createNextProfileImages(authors)
  } catch (err) {
    return fallbackInDev('getAllAuthors', err, emptyList<GhostAuthors>())
  }
}

export async function getAllPosts(props?: { limit?: number; includeContent?: boolean }): Promise<GhostPostsOrPages> {
  const { limit, includeContent } = props || {}
  try {
    if (!hasApi) throw new Error('Ghost API not configured')
    const posts = await browseAll<PostOrPage>((o) => api!.posts.browse(o), {
      ...postAndPageFetchOptions,
      filter: excludePostOrPageBySlug(),
      ...(limit && { limit }),
    })
    const results = await createNextProfileImagesFromPosts(includeContent ? posts : withoutContent(posts))
    return await createNextFeatureImages(results)
  } catch (err) {
    return fallbackInDev('getAllPosts', err, emptyList<GhostPostsOrPages>())
  }
}

export async function getAllPostSlugs(): Promise<string[]> {
  try {
    if (!hasApi) throw new Error('Ghost API not configured')
    const posts = await browseAll<PostOrPage>((o) => api!.posts.browse(o), postAndPageSlugOptions)
    return posts.map((p) => p.slug)
  } catch (err) {
    return fallbackInDev('getAllPostSlugs', err, [])
  }
}

export async function getAllPages(props?: { limit: number }): Promise<GhostPostsOrPages> {
  try {
    if (!hasApi) throw new Error('Ghost API not configured')
    const pages = await browseAll<PostOrPage>((o) => api!.pages.browse(o), {
      ...postAndPageFetchOptions,
      filter: excludePostOrPageBySlug(),
      ...(props && { ...props }),
    })
    return await createNextFeatureImages(pages)
  } catch (err) {
    return fallbackInDev('getAllPages', err, emptyList<GhostPostsOrPages>())
  }
}

// specific data by slug
export async function getTagBySlug(slug: string): Promise<Tag | null> {
  try {
    if (!hasApi) throw new Error('Ghost API not configured')
    return await api!.tags.read({
      ...tagAndAuthorFetchOptions,
      slug,
    })
  } catch (err) {
    if (isNotFound(err)) return null
    return fallbackInDev('getTagBySlug', err, null)
  }
}
export async function getAuthorBySlug(slug: string): Promise<GhostAuthor | null> {
  try {
    if (!hasApi) throw new Error('Ghost API not configured')
    const author = await api!.authors.read({
      ...tagAndAuthorFetchOptions,
      slug,
    })
    const profileImage = await createNextImage(author.profile_image)
    const result = {
      ...author,
      ...(profileImage && { profileImage }),
    }
    return result
  } catch (err) {
    if (isNotFound(err)) return null
    return fallbackInDev('getAuthorBySlug', err, null)
  }
}

export async function getPostBySlug(slug: string): Promise<GhostPostOrPage | null> {
  let result: GhostPostOrPage
  try {
    if (!hasApi) return fallbackInDev('getPostOrPage', new Error('Ghost API not configured'), null)
    const post = await api.posts.read({
      ...postAndPageFetchOptions,
      slug,
    })
    // older Ghost versions do not throw error on 404
    if (!post) return null

    const { url } = await getAllSettings()
    result = await normalizePost(post, (url && urlParse(url)) || undefined)
  } catch (error: any) {
    if (!isNotFound(error)) throw error
    return null
  }
  return result
}

/**
 * Everything a post card needs, without the article body
 */
export async function getPostCardBySlug(slug: string): Promise<GhostPostOrPage | null> {
  try {
    if (!hasApi) throw new Error('Ghost API not configured')
    const { html, ...post } = await api!.posts.read({ ...postAndPageFetchOptions, slug })
    const featureImage = await createNextImage(post.feature_image)
    const authors = await createNextProfileImagesFromAuthors(post.authors)
    return { ...post, ...(authors && { authors }), ...(featureImage && { featureImage }) }
  } catch (err) {
    if (isNotFound(err)) return null
    return fallbackInDev('getPostCardBySlug', err, null)
  }
}

export async function getPageBySlug(slug: string): Promise<GhostPostOrPage | null> {
  let result: GhostPostOrPage
  try {
    if (!hasApi) return fallbackInDev('getPostOrPage', new Error('Ghost API not configured'), null)
    const page = await api.pages.read({
      ...postAndPageFetchOptions,
      slug,
    })

    // older Ghost versions do not throw error on 404
    if (!page) return null

    const { url } = await getAllSettings()
    result = await normalizePost(page, (url && urlParse(url)) || undefined)
  } catch (error: any) {
    if (!isNotFound(error)) throw error
    return null
  }
  return result
}

// specific data by author/tag slug
export async function getPostsByAuthor(slug: string): Promise<GhostPostsOrPages> {
  try {
    if (!hasApi) throw new Error('Ghost API not configured')
    const posts = await browseAll<PostOrPage>((o) => api!.posts.browse(o), {
      ...postAndPageFetchOptions,
      filter: `authors.slug:${slug}`,
    })
    return await createNextFeatureImages(withoutContent(posts))
  } catch (err) {
    return fallbackInDev('getPostsByAuthor', err, emptyList<GhostPostsOrPages>())
  }
}

export async function getPostsByTag(slug: string, limit?: number, excludeId?: string): Promise<GhostPostsOrPages> {
  const exclude = (excludeId && `+id:-${excludeId}`) || ``
  try {
    if (!hasApi) throw new Error('Ghost API not configured')
    const posts = await browseAll<PostOrPage>((o) => api!.posts.browse(o), {
      ...postAndPageFetchOptions,
      ...(limit && { limit: `${limit}` }),
      filter: `tags.slug:${slug}${exclude}`,
    })
    return await createNextFeatureImages(withoutContent(posts))
  } catch (err) {
    return fallbackInDev('getPostsByTag', err, emptyList<GhostPostsOrPages>())
  }
}

// Collections
export const collections = new Collections<PostOrPage>(config)
