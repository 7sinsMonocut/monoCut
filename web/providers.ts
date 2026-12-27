// Provider adapters expose their own browse pages. MangaDex's public API does
// not allow this site's origin through CORS, so don't proxy it or fetch reader
// content. Users select a chapter on the provider and paste its public URL.
export interface MangaSeries { id:string; title:string; url:string; provider:string }

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
function providerFrom(value:string) {
  try {
    const url=new URL(value),host=url.hostname.toLowerCase().replace(/^www\./,'')
    if(host==='mangadex.org'||host.endsWith('.mangadex.org')) return 'mangadex'
    if(host==='asurascans.com'||host.endsWith('.asurascans.com')) return 'asura-scans'
    if(host==='comix.li'||host.endsWith('.comix.li')) return 'comix'
  } catch {}
  return null
}
function safeUrl(value:string) {
  const url=new URL(value)
  if(providerFrom(value)==='mangadex') return `https://mangadex.org${url.pathname}${url.search}`
  if(providerFrom(value)==='asura-scans') return `https://asurascans.com${url.pathname}${url.search}`
  if(providerFrom(value)==='comix') return `https://comix.li${url.pathname}${url.search}`
  throw Error('Unsupported provider link.')
}

export function searchMangaProvider(query:string):{provider:string;series:MangaSeries[]} {
  const value=query.trim()
  if(!value) throw Error('Enter a series name or supported provider URL.')
  const provider=providerFrom(value)
  if(!provider) {
    const url=`https://mangadex.org/titles?q=${encodeURIComponent(value)}`
    return {provider:'mangadex',series:[{id:'mangadex-search',title:`Search MangaDex for “${value}”, then paste a chapter link here`,url,provider:'mangadex'}]}
  }
  const url=safeUrl(value)
  let title='Provider link'
  try {
    const parts=new URL(url).pathname.split('/').filter(Boolean)
    const label=parts[0]==='chapter'?'Chapter':parts[0]==='title'?'Series':parts[0]==='comics'?'Series':'Provider'
    const id=parts.find(part=>UUID.test(part))
    title=id?`${provider} ${label} ${id.slice(0,8)}`:`Open ${provider} and browse available chapters`
  } catch {}
  return {provider,series:[{id:`${provider}:${url}`,title,url,provider}]}
}
