/* Pont local v1. Aucun envoi réseau. Les documents restent dans le navigateur. */
function importerDepuisClara({zone, lire, ecrire, afficher, identifiant, cle}) {
  const champ = document.createElement('input');
  champ.type='file'; champ.accept='.json,application/json'; champ.id='lotClara';
  const titre=document.createElement('h3');
  titre.textContent='Factures de Clara';
  const info=document.createElement('p');
  info.textContent='Choisis le fichier JSON de Clara. Vérifie les justificatifs et coche les lignes à importer sur cet appareil.';
  const bilan=document.createElement('p'), liste=document.createElement('div');
  bilan.role='status'; liste.id='apercuClara';
  const bouton=(texte,action)=>{
    const b=document.createElement('button'); b.type='button'; b.textContent=texte; b.onclick=action; return b;
  };
  const valider=bouton('Confirmer les lignes cochées',confirmer);
  const annuler=bouton('Annuler le dernier import',retour);
  valider.hidden=annuler.hidden=true;valider.style.marginTop='14px';
  zone.prepend(titre,info,champ,liste,valider,bilan,annuler);
  const json=JSON.stringify;
  let plan=[], avant, instant, chargee=localStorage.getItem(cle), dernier;
  const jour=t=>new Date(t+'T12:00:00Z').toLocaleDateString('fr-FR',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
  const moneyLocal=v=>v.toLocaleString('fr-FR',{style:'currency',currency:'EUR'});
  const nombre=v=>v.toLocaleString('fr-FR',{maximumFractionDigits:4});
  const normal=t=>t.trim().normalize('NFC').toLowerCase();
  const texte=(t,n)=>typeof t==='string' && t.trim().length>0 && t.length<=n && !/[\x00-\x1f<>]/.test(t);
  const date=t=>typeof t==='string' && /^20\d\d-\d\d-\d\d$/.test(t) &&
    Number.isFinite(Date.parse(t)) && new Date(t).toISOString().slice(0,10)===t;
  const euros=t=>Number.isFinite(t) && t>0 && t<=100000 && Math.abs(t*100-Math.round(t*100))<1e-6;
  const empreinte=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');
  const octets=t=>Uint8Array.from(atob(t),c=>c.charCodeAt(0));
  const cleFacture=x=>normal(x.supplier)+'/'+normal(x.number);
  const meme=(a,b)=>a.date===b.date && Math.abs(a.kwh-b.kwh)<.005 && Math.abs(a.cost-b.cost)<.015;
  function ouvrir(data){
    const u=URL.createObjectURL(new Blob([octets(data)],{type:'application/pdf'}));
    const a=document.createElement('a');a.href=u;a.target='_blank';a.rel='noopener noreferrer';a.click();
    setTimeout(()=>URL.revokeObjectURL(u),120000);
  }
  async function verifier(f,connus,hashes){
    if(!f || f.kind!=='invoice' || !texte(f.supplier,80) || !texte(f.number,90) ||
      !date(f.invoiceDate) || !date(f.date) || !texte(f.station,140) || !(euros(f.cost) || (f.cost===0 && f.creditConfirme===true && normal(f.supplier)==="electra")) ||
      f.currency!=='EUR' || !Number.isFinite(f.kwh) || f.kwh<=0 || f.kwh>1000 ||
      !['attachment','body','document'].includes(f.origin) ||
      !Array.isArray(f.uncertain) || f.uncertain.length ||
      (f.rate!=null && (!Number.isFinite(f.rate)||f.rate<0||f.rate>100)) ||
      typeof f.sourceHash!=='string' || !/^[a-f0-9]{64}$/.test(f.sourceHash) || typeof f.pdf!=='string' || f.pdf.length>940000)
      throw Error('Champs absents ou incertains, devise ou document non pris en charge.');
    const bytes=octets(f.pdf);
    if(bytes.length>700000 || !atob(f.pdf.slice(0,8)).startsWith('%PDF-') ||
       !new TextDecoder().decode(bytes.slice(-1024)).includes('%%EOF') ||
       await empreinte(bytes)!==f.hash)throw Error('PDF invalide ou altéré.');
    if(hashes.has(f.hash) || connus.some(x=>x.invoice && cleFacture(x.invoice)===cleFacture(f)))
      throw Error('Doublon de document ou de numéro.');
    if(connus.some(x=>x.date===f.date && Math.abs(x.kwh-f.kwh)<.005 && !meme(x,f)))
      throw Error("Même jour et même énergie avec un autre montant. Vérifie le brut et le net.");
    const candidats=connus.filter(x=>meme(x,f));
    const cible=candidats[0];
    if(candidats.length && (candidats.length!==1 || !lire().charges.includes(cible) ||
       cible.attachment || cible.invoice || normal(cible.station)!==normal(f.station)))
      throw Error('Recharge ambiguë, déjà justifiée ou dans la corbeille.');
    const {supplier,number,invoiceDate,currency,origin,sourceHash,rate}=f;
    const invoice={creditConfirme:f.creditConfirme===true,supplier,number,invoiceDate,currency,origin,sourceHash,rate};
    const attachment={type:'application/pdf',name:(origin==='body'?'Copie-mail-':'Facture-')+
      number.replace(/[^\w.-]/g,'_')+'.pdf',data:'data:application/pdf;base64,'+f.pdf,pdfHash:f.hash};
    const ligne={...(cible||{id:identifiant(),date:f.date,station:f.station,kwh:f.kwh,cost:f.cost,
      duration:null,odometer:null,source:'Clara'}),invoice,attachment};
    connus.push(ligne);hashes.add(f.hash);
    return {ligne,cible};
  }
  champ.onchange=()=>{
    const fichier=champ.files[0];if(!fichier)return;
    examiner(async()=>{if(fichier.size>5500000)throw Error('Lot trop volumineux.');return fichier.text();});
  };
  // Envoyé par Clara : #clara&serveur=https://….ts.net&jeton=… (après #, rien ne part vers GitHub). Lu une seule fois sur le serveur privé de Shim.
  async function depuisServeur(){
    const p=new URLSearchParams(location.hash.slice(1));
    if(!p.has('clara')||!(p.get('jeton')||p.get('lot')))return;
    history.replaceState(null,'',location.pathname+'#clara');
    // Lot remis par l'app Clara dans le fragment (jamais envoyé sur le réseau) : Safari n'a pas à joindre le serveur privé.
    if(p.get('lot')){
      info.textContent='Factures remises par Clara. Vérifie chaque ligne, puis confirme.';
      return examiner(async()=>{
        const b64=p.get('lot').replace(/-/g,'+').replace(/_/g,'/');
        if(b64.length>4100000||!/^[A-Za-z0-9+/]+$/.test(b64))throw Error('Lot de Clara illisible. Redemande-le.');
        const octets=Uint8Array.from(atob(b64+'='.repeat((4-b64.length%4)%4)),c=>c.charCodeAt(0));
        const t=await new Response(new Blob([octets]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
        if(t.length>5500000)throw Error('Lot trop volumineux.');return t;
      });
    }
    let serveur;
    try{serveur=new URL(p.get('serveur')||'');}catch{}
    if(!serveur||serveur.protocol!=='https:'||!/\.ts\.net$/.test(serveur.hostname)||serveur.pathname!=='/'||!/^[0-9a-f]{64}$/.test(p.get('jeton'))){
      bilan.textContent='Lien de Clara refusé : seul ton serveur privé peut envoyer des factures.';return;
    }
    info.textContent='Factures envoyées par Clara depuis ton serveur privé. Vérifie chaque ligne, puis confirme.';
    await examiner(async()=>{
      let r;
      try{r=await fetch(serveur.origin+'/api/charge/lot/'+p.get('jeton'),{credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'});}
      catch{throw Error('Ton serveur privé ne répond pas. Vérifie que Tailscale est actif sur cet appareil, puis redemande à Clara.');}
      if(!r.ok)throw Error('Lot introuvable, expiré ou déjà lu. Redemande-le à Clara.');
      const t=await r.text();if(t.length>5500000)throw Error('Lot trop volumineux.');return t;
    });
  }
  async function examiner(lireTexte){
    champ.disabled=true;plan=[];liste.replaceChildren();valider.hidden=true;bilan.textContent='Contrôle…';
    try{
      const lot=JSON.parse(await lireTexte());
      if(lot.format!=='shimix-charge/1'||!Array.isArray(lot.invoices)||!lot.invoices.length||lot.invoices.length>20)
        throw Error('Lot non reconnu ou vide.');
      instant=localStorage.getItem(cle);avant=json(lire());
      if(instant!==chargee && instant!==avant)throw Error('Données modifiées ailleurs. Recharge la page.');
      if(instant!==null){
        const original=JSON.parse(instant);
        if(!Array.isArray(original.charges)||!Array.isArray(original.readings)||
          json(original.charges)!==json(lire().charges) || json(original.readings)!==json(lire().readings) || json(original.trash||[])!==json(lire().trash||[]))throw Error('Stockage divergent. Import bloqué.');
      }
      const connus=[...lire().charges,...(lire().trash||[])], hashes=new Set();
      for(const x of connus){
        if(x.attachment?.pdfHash)hashes.add(x.attachment.pdfHash);
        if(x.attachment?.data?.startsWith('data:application/pdf;base64,'))
          hashes.add(await empreinte(octets(x.attachment.data.split(',')[1])));
      }
      for(const [i,f] of lot.invoices.entries()){
        const p=document.createElement('div');liste.append(p);
        p.style.cssText='padding:14px 0;border-bottom:1px solid #7698ac55;overflow-wrap:anywhere;line-height:1.4';
        try{
          const {ligne,cible}=await verifier(f,connus,hashes);
          const choix=document.createElement('input');choix.type='checkbox';choix.style.width='auto';
          const label=document.createElement('label');
          choix.style.cssText='width:21px;height:21px;margin:0;accent-color:#21a9cf;flex:none';
          label.style.cssText='display:flex;align-items:center;gap:10px;font-size:15px;font-weight:650;margin-bottom:8px';
          label.append(choix, (cible?'Rattacher':'Ajouter')+' · '+f.supplier+' · '+f.number);
          const details=document.createElement('div');
          details.style.cssText='font-size:14px;white-space:pre-line;margin-bottom:10px';
          details.textContent='Facture du '+jour(f.invoiceDate)+' · '+(f.origin==='body'?'copie du mail':'PDF original')+
            '\nRecharge du '+jour(ligne.date)+'\n'+ligne.station+'\n'+nombre(ligne.kwh)+' kWh · '+moneyLocal(ligne.cost)+(f.cost===0?' net après crédit, vérifier le PDF':'')+(f.rate==null?'':' · '+nombre(f.rate)+' €/kWh');
          p.append(label,details,bouton('Vérifier le PDF',()=>ouvrir(f.pdf)));
          plan.push({choix,ligne,cible});
        }catch(e){p.textContent='Ligne '+(i+1)+' ignorée — '+e.message;}
      }
      valider.hidden=!plan.length;
      bilan.textContent='À vérifier · '+plan.length+'   /   Écartées · '+(lot.invoices.length-plan.length)+'. Aucun changement.';
    }catch(e){bilan.textContent='Import bloqué. '+e.message;}
    finally{champ.value='';champ.disabled=false;}
  }
  function persister(obj,attendu){
    const valeur=json(obj);
    if(localStorage.getItem(cle)!==attendu)throw Error('Stockage modifié. Recharge la page.');
    localStorage.setItem(cle,valeur);
    if(localStorage.getItem(cle)!==valeur)throw Error('Relecture impossible. Vérifie le stockage avant de réessayer.');
    chargee=valeur;ecrire(obj);afficher();
  }
  function confirmer(){
    const lignes=plan.filter(p=>p.choix.checked);
    if(!lignes.length){bilan.textContent='Coche au moins une ligne.';return;}
    if(json(lire())!==avant){bilan.textContent='Données modifiées. Recommence le contrôle.';return;}
    try{
      const suivant=JSON.parse(avant);
      for(const {ligne,cible} of lignes){
        if(cible)suivant.charges[lire().charges.indexOf(cible)]=ligne;
        else suivant.charges.push(ligne);
      }
      persister(suivant,instant);
      dernier={avant,apres:chargee};
      liste.replaceChildren();valider.hidden=true;annuler.hidden=false;
      bilan.textContent=lignes.length+' import(s) vérifié(s). Sur cet appareil dans SHIMIX Charge › Recharges › Historique.';
      for(const {ligne} of lignes){
        const p=document.createElement('p');p.textContent=jour(ligne.date)+' · '+ligne.station+' · '+ligne.invoice.number+' · '+ligne.attachment.name;
        p.append(bouton('Ouvrir',()=>{
          let x;try{x=JSON.parse(localStorage.getItem(cle)).charges.find(c=>c.id===ligne.id);}catch{}
          if(json(x)!==json(ligne)){bilan.textContent='Ce résultat a changé.';return;}
          ouvrir(x.attachment.data.split(',')[1]);
        }));liste.append(p);
      }
      plan=[];
    }catch(e){bilan.textContent='Import non confirmé. '+e.message;}
  }
  function retour(){
    if(!dernier||json(lire())!==dernier.apres){bilan.textContent='Données modifiées. Annulation bloquée.';return;}
    try{
      persister(JSON.parse(dernier.avant),dernier.apres);
      dernier=null;annuler.hidden=valider.hidden=true;liste.replaceChildren();plan=[];
      bilan.textContent='État précédent rétabli et vérifié.';
    }catch(e){bilan.textContent='Annulation non confirmée. '+e.message;}
  }
  depuisServeur();
  addEventListener('hashchange',depuisServeur);
}
