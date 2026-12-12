const test = require('node:test');
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const {resolve} = require('node:path');

const moduleUrl = pathToFileURL(resolve(__dirname, '../assets/js/study/plan.js')).href;
let planApi;
test('load study ES module', async () => { planApi = await import(moduleUrl); });

test('provider-aware plans keep ownership ordered and never exceed 17 parts', () => {
  const providers = [
    {id:'gemini', context:1048576, output:65536, target:50000},
    {id:'requesty', context:131072, output:4096, target:1100},
    {id:'openrouter', context:32768, output:8192, target:12000}
  ];
  const source = Array.from({length:240}, (_,i)=>`## Topic ${i+1}\nDefinition ${i+1}: the value is ${i+1}. This example preserves the original relationship.\n\n`).join('');
  const parts = planApi.plan(source, providers);
  assert.ok(parts.length > 0 && parts.length <= 17);
  assert.equal(parts[0].start, 0);
  assert.equal(parts.at(-1).end, source.length);
  assert.ok(parts.every((part,i)=>part.end>part.start && (!i || part.start===parts[i-1].end)));
  assert.ok(parts.every(p=>['gemini','requesty','openrouter'].includes(p.provider)));
  assert.ok(parts.some(p=>p.provider==='openrouter'),'medium content should use the smallest eligible provider window');
  assert.equal(planApi.plan('A 5 kg example.',providers)[0].provider,'requesty');
});

test('preflight refuses content beyond the enabled provider budget without truncation', () => {
  const providers = [{id:'requesty',context:131072,output:4096,target:1000}];
  const source = 'A detailed chapter. '.repeat(50000);
  assert.throws(()=>planApi.plan(source,providers),/exceeds the available provider budgets/);
});

test('planner preserves markdown table blocks and rejects a block larger than any assigned slot', () => {
  const providers=[{id:'requesty',context:131072,output:4096,target:220}];
  const table='| Item | Value |\n| --- | --- |\n'+Array.from({length:8},(_,i)=>`| row ${i} | value ${i} |`).join('\n')+'\n\n';
  const source='Context paragraph. '.repeat(20)+'\n\n'+table+'After the table. '.repeat(20);
  const parts=planApi.plan(source,providers);
  const a=source.indexOf('| Item'),b=source.indexOf('\n\nAfter the table');
  assert.ok(parts.some(p=>p.start<=a&&p.end>=b));
  const huge='| x | y |\n| --- | --- |\n'+Array.from({length:120},()=>`| ${'a'.repeat(60)} | ${'b'.repeat(60)} |`).join('\n');
  assert.throws(()=>planApi.plan(huge,providers),/table is larger/);
});

test('zero-request assembly uses metadata and retains distinct formulas in order', () => {
  const source = 'Definition of alpha.\n\nDefinition of beta.';
  const parts = [
    {start:0,end:25,provider:'requesty',status:'done',content:'Definition of alpha.',card:{title:'Alpha',introduction:'First topic.',headings:['Definition'],concepts:['alpha'],prerequisites:[],key_formulas:['a = 2'],summary:'Alpha.'}},
    {start:25,end:source.length,provider:'requesty',status:'done',content:'Definition of beta.',card:{title:'Beta',introduction:'Second topic.',headings:['Definition'],concepts:['beta','alpha'],prerequisites:['alpha'],key_formulas:['b = 3'],summary:'Beta.'}}
  ];
  const result=planApi.assemble({source,parts,task:''});
  assert.ok(result.indexOf('Part 1: Alpha') < result.indexOf('Part 2: Beta'));
  assert.match(result,/a = 2[\s\S]*b = 3/);
  assert.match(result,/Concept connections/);
});

test('invalid and pretty-printed responses never replace source or strand a part', () => {
  const source='The charge is 14 coulombs and the formula is Q = 14.';
  const part={start:0,end:source.length,provider:'gemini',status:'pending'};
  const job={source,parts:[part],task:''};
  for(const raw of ['{"part":1}\nshort','not JSON']) {
    const result=planApi.validate(job,part,raw);
    assert.equal(result.status,'done');
    assert.equal(result.quality,'original');
    assert.equal(result.content,source);
    assert.ok(result.warning);
  }
  const card={part:1,title:'Charge',introduction:'Charge section.',headings:['Charge'],concepts:['charge'],prerequisites:[],key_formulas:['Q = 14'],summary:'Charge.'};
  const pretty=JSON.stringify(card,null,2)+'\n\nThe charge is 14 coulombs and the formula is $Q = 14$. The formula relates charge Q to the measured amount.';
  const accepted=planApi.validate(job,part,pretty);
  assert.equal(accepted.quality,'refined');
  assert.match(accepted.content,/Q = 14/);
});

test('AI study additions are matched locally and cannot replace original passages', () => {
  const source='Keep this exact line.\nThe force equals mass times acceleration.';
  const part={start:0,end:source.length,provider:'gemini',annotate:true,status:'pending'};
  const job={source,parts:[part],task:''};
  const reply=JSON.stringify({part:1,title:'Force',introduction:'A section.',headings:[],concepts:[],prerequisites:[],key_formulas:[],summary:'Force.'})+
    '\n'+JSON.stringify([{after:'The force equals mass times acceleration.',note:'This is Newton’s second law.'}]);
  const result=planApi.validate(job,part,reply);
  assert.ok(result.content.startsWith(source));
  assert.match(result.content,/Newton’s second law/);
});

test('single partial source stays as original and seam assembly does not remove ambiguous content', () => {
  const parts=[{status:'done',content:'## A\n\nRepeated phrase.' ,card:{title:'A',introduction:'A.',headings:[],concepts:[],prerequisites:[],key_formulas:[],summary:'A.'}},
    {status:'done',content:'Repeated phrase.\n\n## B',card:{title:'B',introduction:'B.',headings:[],concepts:[],prerequisites:[],key_formulas:[],summary:'B.'}}];
  const output=planApi.assemble({source:'Repeated phrase.\n\nOther.',parts,task:''});
  assert.match(output,/Repeated phrase\./);
});

