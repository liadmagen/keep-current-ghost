import Rehype from 'rehype'
import { Node, Parent } from 'unist'
import visit from 'unist-util-visit'
import { cloneDeep } from 'lodash'
import refractor from 'refractor'
import nodeToString from 'hast-util-to-string'
import { PostOrPage } from '@tryghost/content-api'
import { Dimensions, imageDimensions } from '@lib/images'
import { generateTableOfContents } from '@lib/toc'
import { GhostPostOrPage, createNextProfileImagesFromAuthors } from './ghost'
import { URL, UrlWithStringQuery } from 'url'

import { processEnv } from '@lib/processEnv'
const { prism, toc, nextImages } = processEnv

const rehype = Rehype().use({ settings: { fragment: true, space: `html`, emitParseErrors: false, verbose: false } })

export const normalizePost = async (post: PostOrPage, cmsUrl: UrlWithStringQuery | undefined, basePath?: string): Promise<GhostPostOrPage> => {
  if (!cmsUrl) throw Error('ghost-normalize.ts: cmsUrl expected.')
  const rewriteGhostLinks = withRewriteGhostLinks(cmsUrl, basePath)

  const processors = [rewriteGhostLinks, rewriteRelativeLinks, syntaxHighlightWithPrismJS, rewriteInlineImages]

  let htmlAst = rehype.parse(post.html || '')
  for (const process of processors) {
    htmlAst = await process(htmlAst)
  }

  const toc = tableOfContents(htmlAst)

  // image meta
  const url = post.feature_image
  const dimensions = await imageDimensions(url)

  // author images
  const authors = await createNextProfileImagesFromAuthors(post.authors)

  return {
    ...post,
    authors,
    htmlAst,
    featureImage: (url && dimensions && { url, dimensions }) || null,
    toc,
  }
}

/**
 * Rewrite absolute Ghost CMS links to relative
 */

const withRewriteGhostLinks = (cmsUrl: UrlWithStringQuery, basePath = '/') => (htmlAst: Node) => {
  visit(htmlAst, (node: any) => {
    if (!node || node.tagName !== 'a') return
    const rawHref = ((node.properties as any) || {}).href
    if (!rawHref || !URL.canParse(rawHref)) return // relative links and anchors
    const href = new URL(rawHref)
    if (href.protocol === cmsUrl.protocol && href.host === cmsUrl.host) {
      ;(node.properties as any).href = basePath + href.pathname?.substring(1)
    }
  })

  return htmlAst
}

/**
 * Rewrite relative links to be used with next/link
 */

const rewriteRelativeLinks = (htmlAst: Node) => {
  visit(htmlAst, (node: any) => {
    if (!node || node.tagName !== 'a') return
    const href = ((node.properties as any) || {}).href
    if (href && !href.startsWith(`http`)) {
      const copyOfNode = cloneDeep(node)
      delete copyOfNode.properties
      delete copyOfNode.position
      copyOfNode.tagName = `span`
      node.tagName = `Link`
      node.children = [copyOfNode]
    }
  })

  return htmlAst
}

/**
 * Syntax Highlighting with PrismJS using refactor
 */

interface NodeProperties {
  className?: string[]
  style?: string | string[]
}

const syntaxHighlightWithPrismJS = (htmlAst: Node) => {
  if (!prism.enable) return htmlAst

  const getLanguage = (node: Node) => {
    const className = (((node as any).properties as NodeProperties) || {}).className || []

    for (const classListItem of className) {
      if (classListItem.slice(0, 9) === 'language-') {
        return classListItem.slice(9).toLowerCase()
      }
    }
    return null
  }

    visit(htmlAst, 'element', (node: any, _index: number, parent: Parent | undefined) => {
    if (!parent || (parent as any).tagName !== 'pre' || node.tagName !== 'code') {
      return
    }

    const lang = getLanguage(node)
    if (lang === null) return

    let className = (((node as any).properties as NodeProperties) || {}).className

    let result
    try {
      className = (className || []).concat('language-' + lang)
      result = refractor.highlight(nodeToString(node), lang)
    } catch (err: any) {
      if (prism.ignoreMissing && /Unknown language/.test(err?.message)) {
        return
      }
      throw err
    }
    node.children = result
  })

  return htmlAst
}

/**
 * Table of Contents
 */

const tableOfContents = (htmlAst: Node) => {
  if (!toc.enable) return null
  return generateTableOfContents(htmlAst)
}

/**
 * Rewrite img tags to be used with next/image
 * Always attach aspectRatio for image cards
 */

const rewriteInlineImages = async (htmlAst: Node) => {
  let nodes: { node: Node; parent: Parent | undefined }[] = []

  visit(htmlAst, (node: any, _index: number, parent: Parent | undefined) => {
    if (!node || node.tagName !== 'img') return
    const { src } = (node.properties as any) || {}
    node.imageDimensions = imageDimensions(src)
    nodes.push({ node, parent })
  })

  const dimensions = await Promise.all(nodes.map(({ node }) => (node as any).imageDimensions))

  nodes.forEach(({ node, parent }, i) => {
    ;(node as any).imageDimensions = dimensions[i]
    if (dimensions[i] === null) return // next/image needs dimensions, keep a plain img tag
    if (nextImages.inline) (node as any).tagName = `Image`
    const { width, height } = dimensions[i] as Dimensions
    const aspectRatio = width / height
    const flex = `flex: ${aspectRatio} 1 0`
    if ((parent as any)?.properties) {
      const properties = (parent as any).properties as NodeProperties
      const parentStyle = properties.style ? [properties.style].flat() : []
      properties.style = [...parentStyle, flex].join('; ')
    }
  })

  return htmlAst
}
