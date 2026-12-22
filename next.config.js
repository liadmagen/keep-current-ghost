const { optimizedImages } = require('./imageConfig')
const withBundleAnalyzer = require('@next/bundle-analyzer')({
  enabled: process.env.ANALYZE === 'true',
})

module.exports = withBundleAnalyzer({
  ...(process.env.NETLIFY === 'true' && { target: 'serverless' }),
  images: {
    // Every width of every image is a separate, metered transformation on Vercel
    deviceSizes: [500, 680, 1040, 2080],
    imageSizes: [64, 128, 320],
    qualities: [75],
    // Ghost gives changed images a new url, so optimized images can be kept for 31 days
    minimumCacheTTL: 60 * 60 * 24 * 31,
    remotePatterns: [
      {
        protocol: optimizedImages.protocol,
        hostname: optimizedImages.hostname,
        pathname: `${optimizedImages.pathPrefix}**`,
        search: '',
      },
    ],
  },
  reactStrictMode: true,
  // Provide an explicit (empty) turbopack config so Next 16 doesn't error
  turbopack: {},
})
