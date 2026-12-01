/** A directions URL describes two places, never a single selected pin. */
export function importedMapLink(url:string|null|undefined,side:'start'|'end'):string {
 if(!url)return '';
 try {
  const parsed=new URL(url);
  if(!parsed.pathname.includes('/maps/dir')) return side==='start'?url:'';
  if(parsed.protocol!=='https:'||!/^www\.google\.(com|ru|co\.uk|de|fr|co\.jp)$/i.test(parsed.hostname)) return side==='start'?url:'';
  const query=parsed.searchParams.get(side==='start'?'origin':'destination');
  return query?`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`:'';
 } catch {return side==='start'?url:'';}
}
