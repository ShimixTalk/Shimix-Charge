// Ouvert par Clara avec #clara : l'import des factures de Clara est déplié et a le focus. Données fictives, aucun réseau.
const assert = require('node:assert/strict');
const {chromium}=require('playwright');
const path=require('node:path');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME,headless:true});
 try {
  const p=await (await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'})).newPage(),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>{const f=new URL(r.request().url());
    if(f.host==='charge.invalid'&&['/index.html','/clara-import.js'].includes(f.pathname))return r.fulfill({path:path.join(__dirname,f.pathname)});return r.abort();});
  await p.goto('https://charge.invalid/index.html');
  assert.equal(await p.evaluate(()=>document.getElementById('file').closest('details').open),false,'sans #clara : fermé');
  await p.goto('https://charge.invalid/index.html#clara');await p.reload();
  assert.equal(await p.evaluate(()=>document.getElementById('file').closest('details').open),true,'#clara : déplié');
  assert.equal(await p.evaluate(()=>document.activeElement?.id),'lotClara','#clara : champ du lot de Clara prêt');
  assert.deepEqual(errors,[]);
  console.log('Ouverture par Clara : OK');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
