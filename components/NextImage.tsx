import { CmsImage as Image } from '@components/CmsImage'
import { ComponentPropsWithNode } from '@components/RenderContent'
import { Dimensions } from '@lib/images'

interface PropertyProps {
  src: string
  className?: string[]
}

export const NextImage = (props: ComponentPropsWithNode) => {
  const { node } = props
  if (!node) return null
  const imageDimensions = (node as any).imageDimensions as Dimensions
  const { src, className: classArray } = (node as any).properties as PropertyProps
  const className = classArray?.join(' ')

  return (
    <div className="next-image-wrapper">
      <div {...{ className }}>
        <Image src={src} alt={""} {...imageDimensions} className={className} />
      </div>
    </div>
  )
}
