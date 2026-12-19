// Transfert direct Clara → Charge : lot lu une fois sur le serveur privé (simulé), aperçu vérifié, confirmation, doublon refusé, faux serveur refusé. Données fictives.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright');
const lot=fs.readFileSync(process.argv[2],'utf8'),key='shimix-charge-records-v1';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME,headless:true});
 try{
  const p=await (await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'})).newPage(),errors=[],lus=new Set(),demandes=[];
  p.setDefaultTimeout(8000);p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>{const u=new URL(r.request().url());
    if(u.host==='charge.invalid'&&['/index.html','/clara-import.js'].includes(u.pathname))return r.fulfill({path:path.join(__dirname,u.pathname)});
    if(u.host==='maison.tail1234.ts.net'){demandes.push(u.pathname);const j=u.pathname.split('/').pop();
      if(lus.has(j))return r.fulfill({status:404,body:'{}'});lus.add(j);
      return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'https://charge.invalid'},body:lot});}
    if(u.host==='mechant.example')demandes.push('MECHANT');
    return r.abort();});
  await p.goto('https://charge.invalid/index.html');
  await p.evaluate(k=>localStorage.setItem(k,JSON.stringify({charges:[],readings:[],trash:[],teslaMonthly:{}})),key);await p.reload();
  const j1='a'.repeat(64);
  await p.goto(`https://charge.invalid/index.html#clara&serveur=${encodeURIComponent('https://maison.tail1234.ts.net')}&jeton=${j1}`);
  await p.waitForFunction(()=>/À vérifier · 1/.test(document.querySelector('#lotClara')?.parentElement?.textContent||''));
  assert.equal(await p.evaluate(()=>location.hash),'#clara','le jeton disparaît de l’adresse');
  const texte=await p.evaluate(()=>document.getElementById('apercuClara').textContent);
  assert.match(texte,/Ajouter · Electra · TEST-A/);assert.match(texte,/20,5 kWh/);assert.match(texte,/8,20/);assert.match(texte,/Borne fictive 3/);
  assert.equal(JSON.parse(await p.evaluate(k=>localStorage.getItem(k),key)).charges.length,0,'rien sans confirmation');
  await p.evaluate(()=>{document.querySelector('#apercuClara input[type=checkbox]').click();[...document.querySelectorAll('button')].find(b=>b.textContent==='Confirmer les lignes cochées').click();});
  const apres=JSON.parse(await p.evaluate(k=>localStorage.getItem(k),key));
  assert.equal(apres.charges.length,1);assert.equal(apres.charges[0].invoice.number,'TEST-A');assert.equal(apres.charges[0].cost,8.2);assert.ok(apres.charges[0].attachment.data.startsWith('data:application/pdf;base64,'));
  // Même lien rouvert : déjà lu.
  await p.goto(`https://charge.invalid/index.html#clara&serveur=${encodeURIComponent('https://maison.tail1234.ts.net')}&jeton=${j1}`);
  await p.waitForFunction(()=>/déjà lu/.test(document.querySelector('#lotClara')?.parentElement?.textContent||''));
  // Nouveau lot avec la même facture : doublon écarté.
  await p.goto(`https://charge.invalid/index.html#clara&serveur=${encodeURIComponent('https://maison.tail1234.ts.net')}&jeton=${'b'.repeat(64)}`);
  await p.waitForFunction(()=>/Doublon/.test(document.getElementById('apercuClara')?.textContent||''));
  assert.equal(JSON.parse(await p.evaluate(k=>localStorage.getItem(k),key)).charges.length,1,'toujours une seule recharge');
  // Faux serveur : refusé, aucune demande envoyée.
  await p.goto(`https://charge.invalid/index.html#clara&serveur=${encodeURIComponent('https://mechant.example')}&jeton=${'c'.repeat(64)}`);
  await p.waitForFunction(()=>/Lien de Clara refusé/.test(document.querySelector('#lotClara')?.parentElement?.textContent||''));
  assert.ok(!demandes.includes('MECHANT'));
  // Lot remis par l'app Clara dans le fragment (Safari sans accès au serveur privé) : aucune demande réseau, import confirmé, doublon refusé.
  const frag='#clara&lot='+require('node:zlib').deflateRawSync(lot).toString('base64url'),n0=demandes.length;
  await p.evaluate(k=>localStorage.setItem(k,JSON.stringify({charges:[],readings:[],trash:[],teslaMonthly:{}})),key);await p.goto('https://charge.invalid/index.html?clara=x');
  await p.goto('https://charge.invalid/index.html?clara=y'+frag);
  await p.waitForFunction(()=>/À vérifier · 1/.test(document.querySelector('#lotClara')?.parentElement?.textContent||''));
  assert.equal(await p.evaluate(()=>location.hash),'#clara','le lot disparaît de l’adresse');
  await p.evaluate(()=>{document.querySelector('#apercuClara input[type=checkbox]').click();[...document.querySelectorAll('button')].find(b=>b.textContent==='Confirmer les lignes cochées').click();});
  assert.equal(JSON.parse(await p.evaluate(k=>localStorage.getItem(k),key)).charges.length,1,'importée par le fragment');
  await p.goto('https://charge.invalid/index.html?clara=z'+frag);
  await p.waitForFunction(()=>/Doublon/.test(document.getElementById('apercuClara')?.textContent||''));
  assert.equal(JSON.parse(await p.evaluate(k=>localStorage.getItem(k),key)).charges.length,1,'doublon : toujours une');
  assert.equal(demandes.length,n0,'aucune demande réseau');
  await p.goto('https://charge.invalid/index.html?clara=w#clara&lot=%%%');
  await p.waitForFunction(()=>/illisible/.test(document.querySelector('#lotClara')?.parentElement?.textContent||''));
  assert.deepEqual(errors,[]);
  console.log('Transfert direct Clara → Charge : OK (aperçu, confirmation, lecture unique, doublon, faux serveur)');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
