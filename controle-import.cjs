const assert = require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require('playwright');
const path=require('node:path');
const lot=JSON.parse(fs.readFileSync(process.argv[2]));
const key='shimix-charge-records-v1';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME,headless:true});
 try {
 const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
 const p=await context.newPage(),errors=[];
 p.setDefaultTimeout(5000);
 p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/*',r=>{
   const f=new URL(r.request().url());
   if(f.host==='charge.invalid'&&['/index.html','/clara-import.js'].includes(f.pathname))
     return r.fulfill({path:path.join(__dirname,f.pathname)});
   return r.abort();
 });
 await p.goto('https://charge.invalid/index.html');
 const raw=()=>p.evaluate(k=>localStorage.getItem(k),key);
 const seed={charges:[],readings:[],trash:[],teslaMonthly:{}};
 async function reset(db=seed){
   await p.evaluate(([k,d])=>localStorage.setItem(k,JSON.stringify(d)),[key,db]);
   await p.reload(); await p.click('#receiptsTab');
 }
 async function proposer(data=lot){
   await p.setInputFiles('#lotClara',{name:'essai.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
   await p.waitForFunction(()=>!document.getElementById('lotClara').disabled);
 }
 const choix=p.locator('#apercuClara input');
 const cliquer=texte=>p.getByRole('button',{name:texte,exact:true}).click();
 async function importer(){
   for(const c of await choix.all())await c.check();
   await cliquer('Confirmer les lignes cochées');
 }
 if(process.argv[3]==='mail'){
   await reset();const initial=await raw();await proposer();
   assert.equal(await choix.count(),1);assert.equal(await raw(),initial);
   await importer();await p.reload();
   const lignes=JSON.parse(await raw()).charges,f=lot.invoices[0];
   assert.equal(lignes.length,1);const x=lignes[0];
   assert.equal(x.date,f.date);assert.equal(x.cost,f.cost);assert.equal(x.kwh,f.kwh);
   assert.equal(x.attachment.data.split(',')[1],f.pdf);
   assert.equal(await p.locator('#history tr').count(),1);
   await p.click('#receiptsTab');await proposer();assert.equal(await choix.count(),0);
   assert.deepEqual(errors,[]);console.log('Mail de test, PDF et métadonnées relus dans Charge. Doublon bloqué.');return
 }
 if(process.argv[3]){
   const credit=JSON.parse(fs.readFileSync(process.argv[3]));
   const g=credit.invoices[0];
   await reset();await proposer(credit);assert.equal(await choix.count(),1);
   await importer();await p.reload();
   const lignes=JSON.parse(await raw()).charges;
   assert.equal(lignes.length,1);assert.equal(lignes[0].cost,0);
   assert.equal(lignes[0].kwh,g.kwh);assert.equal(lignes[0].attachment.data.split(',')[1],g.pdf);
   await p.click('#receiptsTab');await proposer(credit);assert.equal(await choix.count(),0);
   await reset({...seed,charges:[{id:'brut',date:g.date,station:g.station,kwh:g.kwh,cost:8.20}]});
   const brut=await raw();await proposer(credit);assert.equal(await choix.count(),0);
   assert.match(await p.locator('#apercuClara').innerText(),/brut et le net/);assert.equal(await raw(),brut);
   await reset();await proposer({...credit,invoices:[{...g,creditConfirme:false}]});assert.equal(await choix.count(),0);
   console.log('Crédit, parking, PDF, réouverture et conflit brut/net contrôlés.');
   assert.deepEqual(errors,[]);return;
 }
 await reset();const avant=await raw();await proposer();
 assert.equal(await choix.count(),2);assert.equal(await raw(),avant);
 if(process.env.PREUVE)await p.locator('#lotClara').evaluate(el=>el.parentElement.scrollIntoView());
 if(process.env.PREUVE)await p.screenshot({path:'apercu.png'});
 await importer();
 const apres=await raw(),lignes=JSON.parse(apres).charges;
 assert.equal(lignes.length,2);
 for(const [i,x] of lignes.entries()){
   assert.equal(x.attachment.data.split(',')[1],lot.invoices[i].pdf);
   assert.equal(x.invoice.number,lot.invoices[i].number);
   assert.equal(x.attachment.pdfHash,lot.invoices[i].hash);
 }
 assert.equal(await p.locator('#history tr').count(),2);
 const ouverture=p.waitForEvent('popup');
 await p.getByRole('button',{name:'Ouvrir',exact:true}).first().click();
 const pdf=await ouverture;
 const url=pdf.url();
 assert.ok(url.startsWith('blob:'));
 const empreinte=await p.evaluate(async url=>{
   const d=await (await fetch(url)).arrayBuffer();
   return [...new Uint8Array(await crypto.subtle.digest('SHA-256',d))].map(x=>x.toString(16).padStart(2,'0')).join('');
 },url);
 assert.equal(empreinte,lot.invoices[0].hash);
 await pdf.close();
 await cliquer('Annuler le dernier import');assert.equal(await raw(),avant);
 await proposer();await importer();const attendu=await raw();
 await p.reload();assert.equal(await raw(),attendu);
 assert.equal(await p.locator('#history tr').count(),2);
 assert.equal(await p.locator('#history button').filter({hasText:'Voir reçu'}).count(),2);
 if(process.env.PREUVE){
   await p.locator('#history').evaluate(el=>{el.closest('details').open=true;el.scrollIntoView({block:'center'})});
   await p.screenshot({path:'historique.png'});
 }
 await p.locator('#history').evaluate(el=>el.closest('details').open=true);
 const recus=p.locator('#history button').filter({hasText:'Voir reçu'});
 const controles=new Set();
 await p.evaluate(()=>Object.defineProperty(navigator,"share",{value:undefined}));
 for(const bouton of await recus.all()){
   await bouton.click();
   const attente=p.waitForEvent('download');
   await cliquer('Enregistrer le PDF');
   const fichier=await attente;
   const contenu=fs.readFileSync(await fichier.path());
   controles.add(require('node:crypto').createHash('sha256').update(contenu).digest('hex'));
   await cliquer('Fermer ×');
 }
 assert.deepEqual(controles,new Set(lot.invoices.slice(0,2).map(i=>i.hash)));
 console.log('Deux reçus récupérés dans l’historique après rechargement, empreintes identiques.');
 await p.click('#receiptsTab');await proposer();assert.equal(await choix.count(),0);
 const a=lot.invoices[0],x={id:'preexistant',station:a.station,cost:a.cost,date:a.date,kwh:a.kwh,odometer:280};
 await reset({...seed,charges:[x]});await proposer();await importer();
 const attaches=JSON.parse(await raw()).charges;
 assert.equal(attaches.length,2);assert.equal(attaches[0].id,x.id);assert.equal(attaches[0].odometer,280);
 assert.equal(attaches[0].attachment.pdfHash,a.hash);
 await reset();await proposer();
 await p.evaluate(()=>{Storage.prototype.setItem=()=>{throw new DOMException('quota','QuotaExceededError')}});
 await importer();assert.equal(await raw(),avant);
 assert.match(await p.locator('body').innerText(),/Import non confirmé/);
 await p.reload();
 await reset();await proposer();await p.evaluate(k=>localStorage.setItem(k,'{}'),key);await importer();assert.equal(await raw(),'{}');
 await reset();await proposer({format:lot.format,invoices:[{...a,hash:'0'.repeat(64)},{...a,kind:'payment'}]});
 assert.equal(await choix.count(),0);
 await reset();await proposer();await importer();await p.evaluate(k=>localStorage.setItem(k,'{}'),key);
 await cliquer('Annuler le dernier import');assert.equal(await raw(),'{}');
 assert.deepEqual(errors,[]);
 console.log('Charge : aperçu, confirmation, 2/4, PDF et métadonnées relus, historique après réouverture, rattachement, doublons, refus, quota, divergence et annulation vérifiés.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
