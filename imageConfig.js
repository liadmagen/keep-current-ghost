// The only remote images that are optimized (and counted by Vercel). Images from
// other hosts are linked directly: it saves transformations, and nobody can use
// this site's /_next/image endpoint to resize images from large public hosts.
const optimizedImages = {
  protocol: 'https',
  hostname: 'digitalpress.fra1.cdn.digitaloceanspaces.com',
  pathPrefix: '/iyuft7l/',
}

module.exports = { optimizedImages }
