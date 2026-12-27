// Missing hashed assets would otherwise fall through to the SPA index.html with a 200,
// which browsers and the edge then cache as the script and render a blank page.
export const onRequest: PagesFunction = async ({ next }) => {
  const res = await next()
  if (res.headers.get('content-type')?.includes('text/html'))
    return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } })
  return res
}
