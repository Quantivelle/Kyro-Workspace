export const name='datetime';
export const description='Get the current date/time or format a supplied date for a locale and time zone.';
export const parameters={type:'object',properties:{date:{type:'string'},locale:{type:'string'},timeZone:{type:'string'},style:{type:'string',enum:['full','long','medium','short']}},additionalProperties:false};
export async function execute({date,locale,timeZone,style='medium'}={}) {
  const value=date ? new Date(date) : new Date(); if (Number.isNaN(value.getTime())) throw new TypeError('Invalid date.');
  const options={dateStyle:style,timeStyle:style}; if(timeZone) options.timeZone=timeZone;
  return { iso:value.toISOString(), formatted:new Intl.DateTimeFormat(locale || undefined,options).format(value) };
}
