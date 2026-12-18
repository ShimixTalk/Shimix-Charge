// Essai sans navigateur de fusionner() (Restaurer JSON), sur données fictives. node controle-fusion-node.cjs
const assert=require('node:assert/strict'),fs=require('node:fs');
const html=fs.readFileSync(__dirname+'/index.html','utf8'),i=html.indexOf('function fusionner(a,b){');
const fusionner=new Function(html.slice(i,html.indexOf('}}}',i)+3)+';return fusionner')();
const c=(id,station,pdf)=>({id,date:'2026-11-03',station,kwh:20,cost:5,duration:30,odometer:null,...(pdf?{attachment:{name:'recu.pdf',type:'application/pdf',data:'JVBERi0='}}:{})});
const vide={readings:[],trash:[]};
// 1. Même identifiant, PDF seulement dans la sauvegarde : une seule ligne, PDF récupéré.
let f=fusionner({...vide,charges:[c('a','Electra Gonesse')]},{...vide,charges:[c('a','Electra Gonesse',1)]});
assert.equal(f.charges.length,1);assert.equal(f.charges[0].attachment.name,'recu.pdf');
// 2. Autre identifiant, casse et accents différents dans la station : une seule ligne, PDF récupéré.
f=fusionner({...vide,charges:[c('a','Électra  gonesse')]},{...vide,charges:[c('b','electra Gonesse',1)]});
assert.equal(f.charges.length,1);assert.ok(f.charges[0].attachment);
// 3. Un PDF déjà présent ici n'est jamais remplacé.
const ici=c('a','Electra Gonesse',1);ici.attachment.name='mien.pdf';
f=fusionner({...vide,charges:[ici]},{...vide,charges:[c('a','Electra Gonesse',1)]});
assert.equal(f.charges[0].attachment.name,'mien.pdf');
// 4. Même station, montant différent : deux recharges distinctes (pas de dédoublonnage sur le nom seul).
f=fusionner({...vide,charges:[c('a','Electra Gonesse')]},{...vide,charges:[{...c('b','Electra Gonesse'),cost:9}]});
assert.equal(f.charges.length,2);
// 5. Jetée ici (corbeille) : pas ressuscitée.
f=fusionner({readings:[],trash:[c('t','X')],charges:[]},{...vide,charges:[c('t','X')]});
assert.equal(f.charges.length,0);
console.log('Fusion vérifiée sans navigateur : 5 cas réussis.');
