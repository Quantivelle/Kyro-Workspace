const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');

test('existing generation choices automatically use configured study providers',()=>{
  const app=fs.readFileSync('app.html','utf8');
  const bridge=fs.readFileSync('assets/js/legacy-study-bridge.js','utf8');
  assert.match(app,/if \(window\.KyroStudy\?\.shouldHandle\(\)\) return window\.KyroStudy\.generate\(opts\)/);
  assert.match(app,/generateStudyPack[\s\S]{0,180}shouldHandle\(\)/);
  assert.match(app,/window\.KyroStudy\?\.hasDocument\(\) \? window\.KyroStudy\.answer/);
  assert.match(bridge,/shouldHandle:\(\)=>ui\.hasAnyKey\(\)/);
  assert.doesNotMatch(app,/id="studyMode"|id="studyRefine"|id="studyWorkspace"/);
  assert.match(app,/id="studyOnboardingProviders"/);
});

test('provider settings expose live model catalog controls in Settings and onboarding',()=>{
  const controls=fs.readFileSync('assets/js/study/controls.js','utf8');
  const catalog=fs.readFileSync('assets/js/study/catalog.js','utf8');
  assert.match(controls,/Refresh model list/);
  assert.match(controls,/Save key on this device/);
  assert.match(controls,/storage\?\.setItem\(keyName\(id\),value\)/);
  assert.match(controls,/storage\?\.getItem\(keyName\(id\)\)/);
  assert.match(controls,/key\.value=memory\[id\]/);
  assert.match(controls,/removeItem\(keyName\(id\)\)/);
  assert.match(controls,/Get a Google Gemini API key/);
  assert.match(controls,/Get a Requesty API key/);
  assert.match(controls,/studyOnboardingProviders/);
  assert.match(catalog,/pricing\?\.prompt/);
  assert.match(catalog,/supportedGenerationMethods/);
  assert.match(catalog,/api==='chat'/);
  assert.match(catalog,/requestyFree\(item\)/);
  assert.match(catalog,/router\.requesty\.ai\/v1\/models/);
  assert.doesNotMatch(controls,/Get a Groq API key/);
  assert.match(controls,/removeItem\('documind_study_groq_api_key'\)/);
});
