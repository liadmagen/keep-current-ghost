import { PostOrPage } from '@tryghost/content-api'

interface ReadingTimeOptions {
  minute?: string
  minutes?: string
}

export const readingTime = (post: PostOrPage, options: ReadingTimeOptions = {}) => {
  const minuteStr = typeof options.minute === 'string' ? options.minute : '1 min read'
  const minutesStr = typeof options.minutes === 'string' ? options.minutes : '% min read'

  if (!post.reading_time) {
    return ''
  }

  const time = Number(post.reading_time)
  let readingTime = ''

  if (time <= 1) {
    readingTime = minuteStr
  } else {
    readingTime = minutesStr.replace('%', `${time}`)
  }

  return readingTime
}
