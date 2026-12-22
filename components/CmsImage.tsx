import Image, { ImageProps } from 'next/image'
import { optimizedImages } from '../imageConfig'

const { protocol, hostname, pathPrefix } = optimizedImages
const remotePrefix = `${protocol}://${hostname}${pathPrefix}`

const isOptimizable = (src: ImageProps['src']) => typeof src !== 'string' || src.startsWith(remotePrefix) || /^\/(?!\/)/.test(src)

/**
 * next/image that serves images from unknown hosts as they are.
 */
export const CmsImage = (props: ImageProps) => <Image {...props} unoptimized={!isOptimizable(props.src)} />
