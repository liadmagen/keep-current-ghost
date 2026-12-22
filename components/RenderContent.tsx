import { Fragment, jsx, jsxs } from 'react/jsx-runtime'
import { toJsxRuntime } from 'hast-util-to-jsx-runtime'
import { Node } from 'unist'

import { NextLink } from '@components/NextLink'
import { NextImage } from '@components/NextImage'

interface RenderContentProps {
  htmlAst: Node | null
}

export interface ComponentPropsWithNode {
  node?: Node
}

// `Link` and `Image` are custom tag names set in lib/ghost-normalize.ts
const components = { Link: NextLink, Image: NextImage } as {}

export const RenderContent = ({ htmlAst }: RenderContentProps) => {
  if (!htmlAst) return null
  return toJsxRuntime(htmlAst as any, { Fragment, jsx, jsxs, components, passNode: true, ignoreInvalidStyle: true })
}
