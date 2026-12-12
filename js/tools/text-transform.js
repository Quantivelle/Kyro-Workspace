export const name = 'text_transform';
export const description = 'Transform text by changing case, trimming, or replacing literal/regular-expression matches.';
export const parameters = { type:'object', properties:{ text:{type:'string'}, operation:{type:'string',enum:['upper','lower','trim','replace']}, search:{type:'string'}, replacement:{type:'string'}, regex:{type:'boolean'}, flags:{type:'string'} }, required:['text','operation'], additionalProperties:false };
export async function execute({ text, operation, search='', replacement='', regex=false, flags='' } = {}) {
  if (typeof text !== 'string') throw new TypeError('text must be a string.');
  switch(operation) {
    case 'upper': return { result:text.toUpperCase() };
    case 'lower': return { result:text.toLowerCase() };
    case 'trim': return { result:text.trim() };
    case 'replace': {
      if (typeof search !== 'string' || typeof replacement !== 'string') throw new TypeError('search and replacement must be strings.');
      if (!regex) return { result:text.split(search).join(replacement) };
      if (!/^(?!.*(.).*\1)[gimsuy]*$/.test(flags)) throw new TypeError('Regex flags must be unique valid flags.');
      return { result:text.replace(new RegExp(search, flags), replacement) };
    }
    default: throw new TypeError('Unsupported text operation.');
  }
}
