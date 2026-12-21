const snippet = `<!-- Cloudflare Web Analytics --><script type='module' src='https://static.cloudflareinsights.com/beacon.min.js' data-cf-beacon='{"token": "2bde2da2dbf447dbac186bc0b1a2a1c3"}'></script><!-- End Cloudflare Web Analytics -->`

export function publicPage(html, production) {
  if (!production) return html
  if (/static\.cloudflareinsights\.com|data-cf-beacon/i.test(html)) throw Error('Duplicate analytics beacon')
  if (!html.includes('</body>')) throw Error('Missing page body')
  return html.replace('</body>', () => snippet + '\n</body>')
}
