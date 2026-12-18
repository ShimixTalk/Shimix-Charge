// Essai dans Chrome des écarts signalés le 18/12 (données fictives, profil vide) : PDF récupéré, casse de la station, appareil neuf.
// node controle-fusion-cas.cjs (CHROME = chemin de Chrome)
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {chromium}=require('playwright');
const key='shimix-charge-records-v1',dir=fs.mkdtempSync(path.join(os.tmpdir(),'fusion-cas-'));
const pdf='data:application/pdf;base64,'+Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF').toString('base64');
const c=(id,station,o={})=>({id,date:'2026-11-03',station,kwh:20,cost:5,duration:30,odometer:null,...o});
async function restaurer(p,ici,sauvegarde){
  await p.evaluate(([k,d])=>d?localStorage.setItem(k,JSON.stringify(d)):localStorage.removeItem(k),[key,ici]);await p.reload();
  const f=path.join(dir,Math.random()+'.json');fs.writeFileSync(f,JSON.stringify(sauvegarde));
  await p.setInputFiles('#backupFile',f);await p.waitForTimeout(400);
  return JSON.parse(await p.evaluate(k=>localStorage.getItem(k),key));
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME,headless:true});
  try{
    const p=await (await browser.newContext({serviceWorkers:'block'})).newPage(),errors=[],dialogues=[];
    p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>{dialogues.push(d.message());d.accept()});
    await p.route('**/*',r=>{const f=new URL(r.request().url());return f.host==='charge.invalid'&&['/index.html','/clara-import.js'].includes(f.pathname)?r.fulfill({path:path.join(__dirname,f.pathname)}):r.abort()});
    await p.goto('https://charge.invalid/index.html');
    // 1. Même id, PDF seulement dans la sauvegarde ; 2. autre id, casse et accents différents : une ligne, PDF repris.
    let db=await restaurer(p,{charges:[c('a','Electra Gonesse'),c('x','Électra  SARCELLES')],readings:[],trash:[]},
      {charges:[c('a','Electra Gonesse',{attachment:{name:'a.pdf',type:'application/pdf',data:pdf}}),c('y','electra sarcelles',{attachment:{name:'y.pdf',type:'application/pdf',data:pdf}})],readings:[],trash:[]});
    assert.deepEqual(db.charges.map(x=>[x.id,x.attachment?.name]),[['a','a.pdf'],['x','y.pdf']]);
    assert.match(dialogues.at(-2)??dialogues.at(-1),/0 recharge\(s\).*2 justificatif\(s\) PDF/);
    // Le PDF récupéré s'ouvre : l'historique affiche son bouton.
    await p.reload();await p.selectOption('#month','2026-11');await p.waitForTimeout(300);
    // Le tableau est replié : les boutons existent sans être visibles, on les déclenche directement.
    const recus=p.locator('button',{hasText:'Voir reçu'});
    assert.equal(await recus.count(),2,'un bouton « Voir reçu » par recharge');
    await recus.first().evaluate(b=>b.click());await p.waitForTimeout(300);
    assert.ok(await p.evaluate(()=>/[ay]\.pdf/.test(document.body.innerText)),'le reçu récupéré s’ouvre');
    await p.locator('button',{hasText:'Fermer ×'}).first().evaluate(b=>b.click());
    // 3. Appareil neuf (seule la recharge d'exemple) : la sauvegarde est chargée telle quelle.
    dialogues.length=0;
    db=await restaurer(p,null,{charges:[{...c('n','Tesla Supercharger – Paris'),date:'2026-11-20',kwh:20,cost:4,odometer:2000}],readings:[{date:'2026-11-30',km:2000}],trash:[]});
    assert.match(dialogues[0],/Charger cette sauvegarde/);
    assert.deepEqual([db.charges.length,db.charges[0].cost,db.charges[0].kwh,db.readings.map(r=>r.km)],[1,4,20,[2000]]);
    assert.deepEqual(errors,[]);
    console.log('Chrome : PDF récupéré et visible, casse ignorée, appareil neuf sans recharge d’exemple.');
  }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
