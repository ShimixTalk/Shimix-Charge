// Essai : « Restaurer JSON » réunit deux historiques sans rien effacer ni doubler. node controle-fusion.cjs (CHROME = chemin de Chrome)
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {chromium}=require('playwright');
const key='shimix-charge-records-v1';
const c=(id,date,kwh,cost)=>({id,date,station:'Electra Gonesse',kwh,cost,duration:30,odometer:null});
const ici={charges:[c('a','2026-11-03',20,5),c('b','2026-11-10',30,7.5)],readings:[{date:'2026-11-30',km:1000}],trash:[c('t','2026-10-01',5,1)],teslaMonthly:{'2026-11':150}};
const sauvegarde={charges:[c('a','2026-11-03',20,5),c('b2','2026-11-10',30,7.5),c('n','2026-12-01',40,9.9),c('t','2026-10-01',5,1)],readings:[{date:'2026-11-29',km:999},{date:'2026-12-31',km:1500}],trash:[],teslaMonthly:{'2026-11':999,'2026-12':160}};
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME,headless:true});
  try{
    const p=await (await browser.newContext({serviceWorkers:'block'})).newPage(),errors=[],dialogues=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('dialog',d=>{dialogues.push(d.message());d.accept()});
    await p.route('**/*',r=>{const f=new URL(r.request().url());return f.host==='charge.invalid'&&['/index.html','/clara-import.js'].includes(f.pathname)?r.fulfill({path:path.join(__dirname,f.pathname)}):r.abort()});
    await p.goto('https://charge.invalid/index.html');
    await p.evaluate(([k,d])=>localStorage.setItem(k,JSON.stringify(d)),[key,ici]);await p.reload();
    const f=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'fusion-')),'sauvegarde.json');fs.writeFileSync(f,JSON.stringify(sauvegarde));
    await p.setInputFiles('#backupFile',f);
    await p.waitForFunction(()=>document.readyState==='complete');await p.waitForTimeout(300);
    const db=JSON.parse(await p.evaluate(k=>localStorage.getItem(k),key));
    assert.deepEqual(db.charges.map(x=>x.id).sort(),['a','b','n'],'b2 = même recharge que b, t = jetée ici : non ajoutées');
    assert.deepEqual(db.readings.map(r=>r.km).sort(),[1000,1500],'relevé du mois déjà présent gardé');
    assert.deepEqual(db.teslaMonthly,{'2026-11':150,'2026-12':160});
    assert.equal(db.trash.length,1);
    assert.match(dialogues[0],/1 recharge\(s\) et 1 relevé\(s\).*Rien de ce qui est déjà ici ne sera effacé/);
    assert.deepEqual(errors,[]);
    console.log('Fusion vérifiée : rien effacé, aucun doublon, corbeille respectée.');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
