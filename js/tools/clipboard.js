export const name='clipboard';
export const description='Read or write plain text using the browser clipboard after user permission.';
export const parameters={type:'object',properties:{operation:{type:'string',enum:['read','write']},text:{type:'string'}},required:['operation'],additionalProperties:false};
export async function execute({operation,text}={}) {
  if(!globalThis.navigator?.clipboard) throw new Error('Clipboard API is unavailable; use a secure context and grant permission.');
  if(operation==='read') return {text:await navigator.clipboard.readText()};
  if(operation==='write' && typeof text==='string') { await navigator.clipboard.writeText(text); return {written:true,characters:text.length}; }
  throw new TypeError('Use read, or write with text.');
}
