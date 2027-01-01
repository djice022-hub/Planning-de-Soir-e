'use strict';
(()=>{
 const C=window.PlanningCore,$=id=>document.getElementById(id);
 const CLIENT_KEY='djice-planning-client-v1',OLD_KEY='dj_ice_client_planning',VAULT_KEY='djice-planning-vault-v1';
 const fields=['names','email','date','location','type','guests','music','avoid','notes'];
 const configured=!!(window.DJICE_PLANNING_FIREBASE?.apiKey&&window.DJICE_PLANNING_FIREBASE?.projectId&&window.DJICE_PLANNING_FIREBASE?.appId);
 let drafts=[],activeId='',editing=null,view='client',vault=null,vaultKey=null,vaultSalt=null,vaultEpoch=0,saveQueue=Promise.resolve(),selectedId='',cloud=null,cloudConnected=false,cloudLoading=false,liveId='',liveTimer=null,lockTimer=null,toastTimer=null,printTimer=null;
 let localError=false,lastEnvelope=null,syncBusy=false,integratedCloud=false,cloudLoaded=false,pendingQuote=null,quoteWorking=false,connecting=false;
 const canManage=()=>!!vault&&(!integratedCloud||(cloudConnected&&cloudLoaded&&!syncBusy));
 const deletedIds=new Set();
 const wasDeleted=r=>[r.plan?.id,r.remoteId].some(id=>deletedIds.has(id));
 const activeDraft=()=>drafts.find(x=>x.plan.id===activeId);
 const current=()=>editing?.plan||activeDraft()?.plan;
 const record=()=>vault?.records.find(r=>r.id===selectedId);
 const getStored=k=>{try{return localStorage.getItem(k);}catch{localError=true;return null;}};
 const putStored=(k,v)=>{localStorage.setItem(k,v);};
 function el(tag,cls='',value=''){const e=document.createElement(tag);if(cls)e.className=cls;if(value!==undefined&&value!==null)e.textContent=value;return e;}
 function button(name,fn,cls='btn secondary'){const b=el('button',cls,name);b.type='button';b.onclick=fn;return b;}
 function toast(message){$('toast').textContent=message;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,4200);}
 function download(value,name,mime='application/json'){const blob=new Blob([typeof value==='string'?value:JSON.stringify(value,null,2)],{type:mime}),url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
 function readLocal(){
  let data;try{data=JSON.parse(getStored(CLIENT_KEY)||'null');}catch{}
  if(data?.format==='djice-client-v1'&&Array.isArray(data.drafts))drafts=data.drafts.slice(0,40).map(x=>({plan:C.plan(x?.plan),receipt:C.validId(x?.receipt?.id)?{id:x.receipt.id,status:C.STATUS[x.receipt.status]?x.receipt.status:'received',time:Number(x.receipt.time)||0}:null}));
  if(!drafts.length){let old;try{old=JSON.parse(getStored(OLD_KEY)||'null');}catch{}drafts=[{plan:old?C.migrate(old):C.create(),receipt:null}];}
  const seen=new Set();drafts=drafts.filter(d=>{if(seen.has(d.plan.id))return false;seen.add(d.plan.id);return true;});
  activeId=drafts.some(d=>d.plan.id===data?.activeId)?data.activeId:drafts[0].plan.id;
  persistClient();
 }
 function persistClient(){
  try{putStored(CLIENT_KEY,JSON.stringify({format:'djice-client-v1',activeId,drafts}));localError=false;}
  catch{localError=true;}
  if(view==='client'&&!editing)$('save-status').textContent=localError?'Brouillon non sauvegardé · exportez-le':'Brouillon sauvegardé sur cet appareil';
 }
 function markEdited(p=current()){
  p.updatedAt=Date.now();p.approvedAt=null;
  if(editing){$('save-status').textContent='Modification du dossier DJ';}else persistClient();
  renderSummary();
 }
 function updateField(key,value){
  const p=current();if(!p)return;
  p[key]=key==='type'&&Object.hasOwn(C.TYPES,value)?value:key==='guests'?String(value).replace(/[^0-9]/g,'').slice(0,8):C.text(value,['music','avoid','notes'].includes(key)?3000:160);
  if(key==='names')p.names=C.text(value,120);
  markEdited();if(key==='type')renderTemplateState();if(!editing&&key==='names')renderDrafts(false);
 }
 function renderDrafts(reset=true){
  const sel=$('draft-select'),old=sel.value;sel.replaceChildren();
  drafts.forEach(d=>sel.append(new Option((d.plan.names||C.TYPES[d.plan.type]||'Préparation')+(d.plan.date?' · '+C.dateLabel(d.plan.date):''),d.plan.id)));
  sel.value=activeId||old;if(reset)$('delete-draft').disabled=false;
 }
 function renderTemplateState(){document.querySelectorAll('[data-template]').forEach(b=>b.classList.toggle('selected',b.dataset.template===current()?.type));}
 function renderEditor(){
  const p=current();if(!p)return;
  $('admin-view').hidden=true;$('editor-view').hidden=false;$('client-tab').classList.toggle('active',!editing);$('admin-tab').classList.toggle('active',!!editing);
  $('drafts-panel').hidden=!!editing;$('back-admin').hidden=!editing;
  $('editor-eyebrow').textContent=editing?'MODIFICATION DJ':'VOTRE ÉVÉNEMENT';
  $('editor-heading').replaceChildren();$('editor-heading').append(document.createTextNode(editing?'Préparer ':'Une soirée '),el('em','',editing?'le dossier.':'à votre image.'));
  $('editor-desc').textContent=editing?'Les modifications de ce dossier sont enregistrées dans votre espace DJ, jamais dans le brouillon client.':'Personnalisez les temps forts, les musiques et les animations. Préparez votre programme avec DJ ICE.';
  $('validate-plan').hidden=!!editing;$('send-plan').hidden=!!editing;$('save-admin-plan').hidden=!editing;$('import-client').parentElement.hidden=!!editing;
  for(const k of fields)$(k).value=p[k]||'';
  if(!editing){renderDrafts();persistClient();}else $('save-status').textContent='Modification du dossier DJ';
  renderTimeline();renderSummary();renderTemplateState();
 }
 function stepInput(label,control){const l=el('label','',label);l.append(control);return l;}
 function makeInput(type,value,placeholder,max,fn){const i=el('input');i.type=type;i.value=value??'';if(placeholder)i.placeholder=placeholder;if(max)i.maxLength=max;i.addEventListener('input',()=>fn(i.value));return i;}
 function renderTimeline(){
  const p=current();if(!p)return;const box=$('timeline');box.replaceChildren();
  if(!p.steps.length){box.append(el('div','empty','Aucun moment. Ajoutez une première étape.'));return;}
  p.steps.forEach((s,index)=>{
   const card=el('article','step'),top=el('div','step-top'),bottom=el('div','step-bottom'),actions=el('div','step-actions');
   const change=(k,v)=>{s[k]=v;markEdited();};
   const time=makeInput('time',s.time,'',0,v=>change('time',v)),day=el('select');for(const [v,t] of [[0,'Jour J'],[1,'J + 1'],[2,'J + 2']])day.append(new Option(t,v));day.value=s.day;day.onchange=()=>change('day',Number(day.value));
   const duration=makeInput('number',s.duration,'',0,v=>change('duration',Math.min(720,Math.max(0,Number(v)||0))));duration.min=0;duration.max=720;duration.step=5;
   const title=stepInput('Moment',makeInput('text',s.title,'Nom du moment',120,v=>change('title',v)));title.className='step-title';
   const move=delta=>{const to=index+delta;if(to<0||to>=p.steps.length)return;[p.steps[index],p.steps[to]]=[p.steps[to],p.steps[index]];markEdited();renderTimeline();};
   const up=button('↑',()=>move(-1),''),down=button('↓',()=>move(1),'');up.title=up.ariaLabel='Monter le moment';down.title=down.ariaLabel='Descendre le moment';up.disabled=index===0;down.disabled=index===p.steps.length-1;
   const duplicate=button('⧉',()=>{if(p.steps.length>=60){toast('Maximum de 60 moments.');return;}p.steps.splice(index+1,0,C.step({...s,id:C.id()}));markEdited();renderTimeline();},'');duplicate.title=duplicate.ariaLabel='Dupliquer';
   const del=button('×',()=>{if(!confirm('Supprimer ce moment ?'))return;p.steps.splice(index,1);markEdited();renderTimeline();},'remove');del.title=del.ariaLabel='Supprimer';
   actions.append(up,down,duplicate,del);top.append(el('span','step-num',String(index+1).padStart(2,'0')),stepInput('Heure',time),stepInput('Jour',day),stepInput('Durée (min)',duration),title,actions);
   bottom.append(stepInput('Musique',makeInput('text',s.song,'Titre / ambiance',200,v=>change('song',v))),stepInput('Consigne',makeInput('text',s.note,'Remarque pour DJ ICE',500,v=>change('note',v))));
   card.append(top,bottom);box.append(card);
  });
 }
 function renderSummary(){
  const p=current();if(!p)return;
  $('summary-name').textContent=p.names.trim()||'Votre événement';$('summary-date').textContent=C.dateLabel(p.date)+(p.location?' · '+p.location:'');$('summary-count').textContent=p.steps.length;$('summary-time').textContent=C.range(p);
  const checks=C.checks(p),percent=Math.round(checks.filter(x=>x[1]).length/checks.length*100);$('progress-value').textContent=percent+' %';$('progress-bar').style.width=percent+'%';$('checklist').replaceChildren(...checks.map(([name,ok])=>el('li',ok?'ok':'',name)));
  $('timeline-warning').textContent=C.warnings(p).join('\n');
  const status=$('approval-state');status.classList.toggle('valid',!!p.approvedAt);status.textContent=p.approvedAt?'✓ Programme validé le '+new Date(p.approvedAt).toLocaleDateString('fr-FR'):'Planning en préparation';
  if(!editing){const d=activeDraft();if(d?.receipt){const synced=d.receipt.time>=p.updatedAt;status.textContent+=(synced?' · Dernier envoi : '+(C.STATUS[d.receipt.status]||'Reçu'):' · Modifications non retransmises');}}
 }
 function addStep(){const p=current();if(p.steps.length>=60){toast('Maximum de 60 moments.');return;}p.steps.push(C.nextStep(p.steps));markEdited();renderTimeline();const last=$('timeline').lastElementChild;last?.querySelector('.step-title input')?.focus();}
 function applyTemplate(type){
  const p=current();if(p.steps.length&&!confirm('Remplacer les moments actuels par le modèle '+C.TYPES[type]+' ? Les informations de l’événement seront conservées.'))return;
  p.type=type;p.steps=C.template(type);$('type').value=type;markEdited();renderTimeline();renderTemplateState();toast('Modèle chargé.');
 }
 function newDraft(p=C.create()){
  if(drafts.length>=40){toast('Maximum de 40 préparations sur cet appareil.');return;}
  drafts.push({plan:{...C.plan(p),id:C.id()},receipt:null});activeId=drafts.at(-1).plan.id;persistClient();renderEditor();
 }
 function validatePlan(){
  const p=current(),missing=C.validate(p);if(missing.length){toast('À compléter : '+missing.join(', ')+'.');return false;}
  const warnings=C.warnings(p);if(warnings.length&&!confirm(warnings.join('\n')+'\nValider malgré ces avertissements ?'))return false;
  if(!confirm('Confirmez-vous que ce programme correspond à votre soirée ?'))return false;
  p.approvedAt=Date.now();p.updatedAt=Date.now();if(!editing)persistClient();renderSummary();toast('Programme validé. Vous pouvez le transmettre au DJ.');return true;
 }
 function planFile(p){return {format:'djice-planning-v1',plan:C.plan(p)};}
 function parseImport(data){
  if(data?.format==='djice-planning-v1'&&data.plan)return C.plan(data.plan);
  if(Array.isArray(data?.steps)&&('names'in data||'location'in data))return C.migrate(data);
  throw Error('Ce fichier ne contient pas un planning DJ ICE.');
 }
 async function fileJSON(file){if(!file||file.size>8*1024*1024)throw Error('Fichier JSON de moins de 8 Mo requis.');try{return JSON.parse(await file.text());}catch{throw Error('Fichier JSON invalide.');}}
 function exportPlan(p){download(planFile(p),'DJ_ICE_planning_'+(p.date||'brouillon')+'.json');toast('Fichier planning téléchargé.');}
 function printPlan(p){
  const box=$('print-view');box.replaceChildren();box.hidden=false;
  box.append(el('div','print-brand','DJ ICE · PLANNING DE SOIRÉE'),el('h1','print-title',p.names||'Votre événement'));
  const meta=el('div','print-meta');for(const [k,v] of [['Date',C.dateLabel(p.date)],['Lieu',p.location||'À préciser'],['Type',C.TYPES[p.type]],['Contact',p.email||'—'],['Invités',p.guests||'—'],['Validation',p.approvedAt?'Validé par le client':'Brouillon']])meta.append(el('div','',k+' : '+v));box.append(meta);
  for(const [i,s] of p.steps.entries()){const item=el('div','print-step');item.append(el('h3','',(i+1)+'. '+C.timeLabel(s)+' · '+s.title+' — '+s.duration+' min'));if(s.song)item.append(el('p','','Musique : '+s.song));if(s.note)item.append(el('p','','Consigne : '+s.note));box.append(item);}
  for(const [k,v] of [['Musiques souhaitées',p.music],['Musiques à éviter',p.avoid],['Consignes générales',p.notes]])if(v){const item=el('div','print-section');item.append(el('h3','',k),el('p','',v));box.append(item);}
  clearTimeout(printTimer);printTimer=setTimeout(()=>{box.hidden=true;},180000);window.print();
 }
 function sendDialog(){
  if(!current())return;if(configured&&!cloud&&!cloudLoading)prepareCloud();$('send-preview').textContent=C.emailText(current());updateCloudUI();$('send-dialog').showModal();
 }
 function renderLock(){
  const existing=!!getStored(VAULT_KEY);$('lock-title').textContent=existing?'Accéder à mes dossiers':'Créer mon espace DJ';$('lock-description').textContent=existing?'Déverrouillez votre coffre local.':'Choisissez un mot de passe d’au moins 8 caractères pour chiffrer vos dossiers DJ.';$('confirm-wrap').hidden=existing;$('admin-confirm').required=!existing;$('unlock-button').textContent=existing?'Déverrouiller':'Créer mon espace DJ';$('admin-password').autocomplete=existing?'current-password':'new-password';$('lock-msg').textContent='';
 }
 function persistVault(changedRecords=[]){
  if(!vault)return Promise.resolve(false);
  if(integratedCloud){
   // Integrated mode is online-only. Never decrypt, reset or overwrite the local vault.
   if(!changedRecords.length)return Promise.resolve(true);
   if(!cloud||!cloudConnected||!cloudLoaded){toast('La synchronisation des dossiers n’est pas encore prête.');return Promise.resolve(false);}
   const epoch=vaultEpoch,snapshot=JSON.parse(JSON.stringify(changedRecords));
   saveQueue=saveQueue.catch(()=>false).then(async()=>{
    if(!vault||epoch!==vaultEpoch||!cloudConnected)return false;
    try{const n=await cloud.push(snapshot);if(n!==snapshot.length)throw Error('Dossier supprimé');return true;}
    catch{toast('Sauvegarde en ligne non confirmée. Réessayez avec « Sauvegarder les dossiers ».');return false;}
   });return saveQueue;
  }
  if(!vaultKey)return Promise.resolve(false);
  const snapshot=JSON.parse(JSON.stringify(vault)),key=vaultKey,salt=vaultSalt,epoch=vaultEpoch;
  saveQueue=saveQueue.catch(()=>{}).then(async()=>{try{const envelope=await C.encryptVault(snapshot,key,salt);if(epoch!==vaultEpoch)return false;if(getStored(VAULT_KEY)!==lastEnvelope){toast('Le coffre a changé dans un autre onglet. Exportez vos dossiers avant de quitter.');return false;}const value=JSON.stringify(envelope);putStored(VAULT_KEY,value);lastEnvelope=value;return true;}catch{toast('Sauvegarde du coffre impossible. Exportez vos dossiers avant de fermer.');return false;}});
  return saveQueue;
 }
 async function unlock(){
  if(integratedCloud)return;
  const p=$('admin-password').value,b=$('unlock-button');if(p.length<8){$('lock-msg').textContent='8 caractères au minimum.';return;}
  b.disabled=true;$('lock-msg').textContent='Déverrouillage sécurisé…';
  try{
   const stored=getStored(VAULT_KEY);lastEnvelope=stored;
   if(stored){const result=await C.decryptVault(JSON.parse(stored),p);vault={records:C.records(result.value?.records),selectedId:result.value?.selectedId||''};vaultKey=result.key;vaultSalt=result.saltBytes;}
   else{if(p!==$('admin-confirm').value)throw Error('Les mots de passe ne correspondent pas.');if(!window.crypto?.subtle)throw Error('Chiffrement indisponible sur ce navigateur.');vaultSalt=C.salt();vaultKey=await C.derive(p,vaultSalt);vault={records:[],selectedId:''};}
   if(view!=='admin'){vault=null;vaultKey=null;vaultSalt=null;return;}
   vaultEpoch++;selectedId=vault.records.find(r=>r.id===vault.selectedId)?.id||vault.records[0]?.id||'';
   if(!stored&&!await persistVault())throw Error('Impossible d’enregistrer le coffre local.');
   if(view!=='admin'){vault=null;vaultKey=null;vaultSalt=null;return;}
   $('unlock-form').reset();$('lock-msg').textContent='';renderAdmin();armAutoLock();toast('Espace DJ déverrouillé.');
  }catch(e){vault=null;vaultKey=null;vaultSalt=null;$('lock-msg').textContent=e?.message==='Les mots de passe ne correspondent pas.'?e.message:'Impossible de déverrouiller. Vérifiez le mot de passe ou le stockage.';}
  finally{b.disabled=false;}
 }
 function armAutoLock(){clearTimeout(lockTimer);if(integratedCloud)return;if(vault)lockTimer=setTimeout(()=>lockAdmin(true),15*60*1000);}
 async function clearVault(force=false){
  if(editing){
   if(force){const p=C.plan(editing.plan),old=vault?.records.find(x=>x.id===editing.id);if(old){old.plan=p;old.updatedAt=Date.now();old.done=old.done.filter(id=>p.steps.some(s=>s.id===id));}else if(vault&&vault.records.length<200)vault.records.push(C.record({id:editing.id,plan:p,status:'draft'}));if(vault)await persistVault(vault.records.filter(x=>x.id===editing.id));}
   else if(!confirm('Quitter la modification en cours sans l’enregistrer ?')){armAutoLock();return false;}
   editing=null;
  }
  if(vault){const saved=await saveQueue.catch(()=>false);if(saved===false&&!force&&!confirm('La dernière sauvegarde n’a pas abouti. Verrouiller quand même ? Exportez vos dossiers si nécessaire.'))return false;}
  if($('live-dialog').open)$('live-dialog').close();
  clearTimeout(lockTimer);pendingQuote=null;quoteNotice('');vaultEpoch++;deletedIds.clear();cloudLoaded=false;vault=null;vaultKey=null;vaultSalt=null;lastEnvelope=null;selectedId='';cloudConnected=false;const disconnection=cloud?.disconnectAdmin().catch(()=>{});if(integratedCloud)await disconnection;
  $('admin-list').replaceChildren();$('admin-detail').replaceChildren();$('live-steps').replaceChildren();$('live-next').replaceChildren();
  $('live-title').textContent='Programme';$('summary-name').textContent='Votre événement';$('summary-date').textContent='';$('timeline').replaceChildren();for(const k of fields)$(k).value='';
  return true;
 }
 async function lockAdmin(force=false){if(await clearVault(force))showAdmin();}
 async function showClient(){
  if(integratedCloud)return;
  if(vault){if(!await clearVault())return;}
  else if(editing){editing=null;}
  view='client';renderEditor();
 }
 function showAdmin(){
  if(editing){if(!confirm('Quitter la modification sans l’enregistrer ?'))return;editing=null;}
  view='admin';if(configured&&!cloud&&!cloudLoading)prepareCloud();$('editor-view').hidden=true;$('admin-view').hidden=false;$('client-tab').classList.remove('active');$('admin-tab').classList.add('active');
  if(integratedCloud&&!vault){vault={records:[],selectedId:''};vaultEpoch++;selectedId='';cloudLoaded=false;saveQueue=Promise.resolve(true);}
  $('admin-lock').hidden=!!vault;$('admin-content').hidden=!vault;$('lock-admin').hidden=!vault;if(vault){renderAdmin();armAutoLock();}else renderLock();updateCloudUI();if(integratedCloud&&cloud&&!cloudConnected&&!connecting)connectDJ();
 }
 function touchRecord(r){r.updatedAt=Date.now();vault.selectedId=selectedId;persistVault([r]);renderAdminMetrics();}
 function renderAdminMetrics(){
  const list=vault?.records||[];$('metric-total').textContent=list.length;$('metric-pending').textContent=list.filter(r=>r.status==='draft'||r.status==='received').length;$('metric-confirmed').textContent=list.filter(r=>r.status==='confirmed').length;$('metric-done').textContent=list.filter(r=>r.status==='done').length;
 }
 function renderAdmin(){
  if(!vault)return;view='admin';$('editor-view').hidden=true;$('admin-view').hidden=false;$('admin-lock').hidden=true;$('admin-content').hidden=false;$('lock-admin').hidden=false;$('client-tab').classList.remove('active');$('admin-tab').classList.add('active');renderAdminMetrics();renderAdminList();renderDetail();updateCloudUI();if(pendingQuote&&!quoteWorking)processQuote();
 }
 function renderAdminList(){
  if(!vault)return;const search=$('admin-search').value.trim().toLowerCase(),filter=$('admin-filter').value,cat=$('admin-category').value,list=$('admin-list');list.replaceChildren();
  const category=p=>['mariage','anniversaire','prive'].includes(p.type)?p.type:'autre';
  for(const o of $('admin-category').options){const title=({mariage:'Mariages',anniversaire:'Anniversaires',prive:'Soirées privées',autre:'Autres'})[o.value]||'Tous les événements';o.textContent=title+' ('+vault.records.filter(r=>!o.value||category(r.plan)===o.value).length+')';}
  const items=vault.records.filter(r=>(!filter||r.status===filter)&&(!cat||category(r.plan)===cat)&&(!search||[r.plan.names,r.plan.location,r.plan.date,r.plan.email,C.TYPES[r.plan.type]].join(' ').toLowerCase().includes(search))).sort((a,b)=>(a.plan.date||'9999').localeCompare(b.plan.date||'9999')||b.updatedAt-a.updatedAt);
  for(const r of items){const row=button('',()=>{selectedId=r.id;vault.selectedId=r.id;persistVault();renderAdminList();renderDetail();},'admin-row'+(selectedId===r.id?' active':''));const copy=el('div');copy.append(el('strong','',r.plan.names||'Nouveau dossier'),el('small','',C.dateLabel(r.plan.date)+' · '+(C.TYPES[r.plan.type]||'Autre')+(r.plan.location?' · '+r.plan.location:'')));row.append(copy,el('span','pill '+r.status,C.STATUS[r.status]));list.append(row);}
  if(!items.length)list.append(el('div','empty',integratedCloud&&!cloudLoaded?'Chargement des dossiers de votre administration…':vault.records.length?'Aucun dossier correspondant.':'Aucun dossier. Créez un événement ou importez un planning client.'));
 }
 function renderDetail(){
  const box=$('admin-detail'),r=record();box.replaceChildren();
  if(!r){box.append(el('h2','','Détail du dossier'),el('p','','Sélectionnez un événement pour voir son programme.'));return;}
  const p=r.plan;box.append(el('h2','',p.names||'Nouveau dossier'),el('p','',C.dateLabel(p.date)+' · '+(C.TYPES[p.type]||'Autre')+' · '+(p.location||'Lieu à préciser')));
  const pill=el('span','pill '+r.status,C.STATUS[r.status]);box.append(pill);
  const actions=el('div','toolbar wrap');actions.append(button('Modifier',()=>editRecord(r)),button('▶ Mode DJ',()=>openLive(r),'btn primary'),button('PDF',()=>printPlan(p)),button('Exporter',()=>exportPlan(p)));
  if(r.remoteId&&cloudConnected)actions.append(button('Envoyer le statut',()=>sendStatus(r)));
  box.append(actions);
  const status=el('select');for(const [k,v] of Object.entries(C.STATUS))status.append(new Option(v,k));status.value=r.status;status.onchange=()=>{r.status=status.value;touchRecord(r);renderAdminList();pill.className='pill '+r.status;pill.textContent=C.STATUS[r.status];};
  const notes=el('textarea');notes.rows=4;notes.maxLength=3000;notes.value=r.djNotes;notes.placeholder='Notes privées DJ, préparation technique…';notes.oninput=()=>{r.djNotes=notes.value;if(!integratedCloud)touchRecord(r);};if(integratedCloud)notes.onchange=()=>touchRecord(r);
  const info=el('div','fields one');info.append(stepInput('État du dossier',status),stepInput('Notes privées DJ',notes));box.append(info,el('h3','','Programme'));
  if(!p.steps.length)box.append(el('p','','Aucun moment enregistré.'));
  for(const s of p.steps){const line=el('div','detail-line');line.append(el('strong','',C.timeLabel(s)+' · '+s.title),el('small','',s.duration+' min'+(s.song?' · '+s.song:'')+(r.done.includes(s.id)?' · Terminé':'')));box.append(line);}
  const remove=button('Supprimer définitivement ce planning',()=>deletePlanning(r,remove),'btn danger full');remove.disabled=syncBusy;
  box.append(remove,el('p','small','Supprime ce dossier et ses copies sauvegardées en ligne. La suppression est synchronisée automatiquement.'));
  if(integratedCloud&&!canManage()){for(const control of box.querySelectorAll('button,select,textarea,input'))control.disabled=true;}
 }
 async function deletePlanning(r,b){
  if(!vault||syncBusy||!vault.records.some(x=>x.id===r.id))return;
  if(configured&&(!cloud||!cloudConnected)){toast('La synchronisation doit être prête avant de supprimer définitivement.');$('cloud-admin-status').scrollIntoView({block:'center',behavior:'smooth'});return;}
  if(!confirm('Supprimer définitivement « '+(r.plan.names||'Nouveau dossier')+' » ? Son programme, ses notes et toutes ses copies Firebase seront effacés. Cette action est irréversible.'))return;
  const epoch=vaultEpoch,ids=new Set([r.plan.id,r.remoteId].filter(C.validId)),matches=x=>x.id===r.id||ids.has(x.plan.id)||ids.has(x.remoteId);
  const related=vault.records.filter(matches);syncBusy=true;b.disabled=true;updateCloudUI();
  try{
   if(configured){if(integratedCloud)await saveQueue.catch(()=>false);const result=await cloud.deletePlanning(related);for(const id of result.ids)ids.add(id);}
   if(!vault||epoch!==vaultEpoch)return;
   for(const id of ids)deletedIds.add(id);
   vault.records=vault.records.filter(x=>!matches(x));selectedId=vault.records.some(x=>x.id===selectedId)?selectedId:vault.records[0]?.id||'';vault.selectedId=selectedId;
   if(await persistVault()){toast(integratedCloud?'Suppression demandée. Elle sera répercutée lors de la prochaine synchronisation.':'Planning supprimé définitivement.');}else toast('Suppression en ligne effectuée, mais sauvegarde locale non confirmée. Reconnectez-vous et synchronisez.');
  }catch{toast('Suppression non confirmée. Vérifiez la connexion et réessayez ; le dossier local est conservé.');}
  finally{syncBusy=false;if(vault&&epoch===vaultEpoch)renderAdmin();}
 }
 function editRecord(r){if(!canManage())return;editing={id:r.id,plan:C.plan(r.plan)};view='editor';renderEditor();window.scrollTo({top:0});}
 function quoteNotice(message){
  const box=$('quote-bridge-status');if(!box)return;box.hidden=!message;box.textContent=message||'';
 }
 function queueQuote(payload){
  if(!integratedCloud||!payload||typeof payload.id!=='string'||!C.validId('quote_'+payload.id)||typeof payload.name!=='string')return false;
  pendingQuote={id:payload.id,name:String(payload.name).slice(0,120),email:String(payload.email||'').slice(0,254),phone:String(payload.phone||'').slice(0,35),eventType:String(payload.eventType||'').slice(0,100),date:String(payload.date||'').slice(0,10),place:String(payload.place||'').slice(0,240),billingAddress:String(payload.billingAddress||'').slice(0,600),formula:String(payload.formula||'').slice(0,160),start:String(payload.start||'').slice(0,5),end:String(payload.end||'').slice(0,5),guests:String(payload.guests||'').slice(0,6),message:String(payload.message||'').slice(0,2500),confirmed:payload.confirmed===true};
  quoteNotice(canManage()?'Recherche du planning lié au devis…':'Synchronisation du planning lié au devis…');
  if(editing){
    if(!confirm('Une modification de planning est en cours. Quitter sans l’enregistrer ?')){pendingQuote=null;quoteNotice('');return true;}
    editing=null;showAdmin();
  }
  processQuote();
  return true;
 }
 async function processQuote(){
  if(!integratedCloud||!pendingQuote||!canManage()||quoteWorking)return;
  quoteWorking=true;const q=pendingQuote,epoch=vaultEpoch,id='quote_'+q.id;pendingQuote=null;
  try{
    if(deletedIds.has(id)){quoteNotice('Ce planning a été supprimé définitivement et ne peut pas être recréé avec le même identifiant.');return;}
    let existing=vault.records.find(r=>r.id===id||r.plan.id===id);
    if(!existing&&q.email&&q.date){const matches=vault.records.filter(r=>r.plan.date===q.date&&r.plan.email.toLowerCase()===q.email.slice(0,160).toLowerCase());if(matches.length===1&&confirm('Un planning existe déjà pour ce client et cette date. Ouvrir ce dossier sans créer de doublon ?'))existing=matches[0];}
    if(existing){selectedId=existing.id;vault.selectedId=selectedId;if(q.confirmed&&existing.id===id&&['draft','received'].includes(existing.status)){existing.status='confirmed';existing.updatedAt=Date.now();if(!await persistVault([existing])){quoteNotice('Planning ouvert, mais la synchronisation du statut n’a pas été confirmée.');renderAdmin();return;}}renderAdmin();quoteNotice('Planning existant ouvert.');$('admin-detail').scrollIntoView?.({block:'start'});return;}
    if(vault.records.length>=200){quoteNotice('Maximum de 200 dossiers atteint.');return;}
    const kind=q.eventType.toLowerCase(),type=kind.includes('mariage')?'mariage':kind.includes('anniversaire')?'anniversaire':kind.includes('priv')?'prive':'autre';
    const p=C.plan({id,names:q.name,email:q.email,date:q.date,location:q.place,type,guests:q.guests,notes:q.message,steps:[]});
    const note=['Demande de devis DJ ICE','Téléphone : '+(q.phone||'Non renseigné'),'Formule : '+(q.formula||'Non renseignée'),'Horaires : '+(q.start||'—')+' à '+(q.end||'—'),'Facturation : '+(q.billingAddress||'Non renseignée')].join('\n');
    const r=C.record({id,plan:p,status:q.confirmed?'confirmed':'draft',djNotes:note});vault.records.push(r);selectedId=id;vault.selectedId=id;
    const ok=await persistVault([r]);if(!vault||epoch!==vaultEpoch)return;
    renderAdmin();
    if(ok){quoteNotice('Planning créé et enregistré en ligne.');toast('Planning lié au devis créé.');$('admin-detail').scrollIntoView?.({block:'start'});}
    else quoteNotice('Le planning est prêt, mais sa sauvegarde en ligne n’est pas confirmée. Réessayez « Sauvegarder les dossiers ».');
  }catch{quoteNotice('Impossible d’ouvrir le planning lié au devis. Réessayez depuis votre administration.');}
  finally{quoteWorking=false;if(pendingQuote)processQuote();}
 }
 async function bridgeBackup(){
  if(!integratedCloud||!canManage()||await saveQueue.catch(()=>false)===false)throw Error('Synchronisez les dossiers depuis votre administration.');
  const epoch=vaultEpoch,data=await cloud.pull();
  if(epoch!==vaultEpoch||!canManage())throw Error('Session DJ interrompue.');
  return {format:'djice-planning-backup-v1',createdAt:new Date().toISOString(),records:JSON.parse(JSON.stringify(vault.records)),cloud:data};
 }
 function newAdminPlan(){if(!canManage()){toast('Attendez que les plannings soient synchronisés.');return;}if(vault.records.length>=200){toast('Maximum de 200 dossiers.');return;}editing={id:C.id(),plan:C.create('mariage',false)};view='editor';renderEditor();window.scrollTo({top:0});}
 async function saveAdminPlan(){
  if(!canManage()||!editing)return;const p=C.plan(editing.plan),old=vault.records.find(x=>x.id===editing.id);
  if(!old&&vault.records.length>=200){toast('Maximum de 200 dossiers.');return;}
  if(old){old.plan=p;old.done=old.done.filter(id=>p.steps.some(s=>s.id===id));old.updatedAt=Date.now();}
  else vault.records.push(C.record({id:editing.id,plan:p,status:'draft'}));
  selectedId=editing.id;vault.selectedId=selectedId;const ok=await persistVault(vault.records.filter(x=>x.id===selectedId));if(!ok)return;editing=null;renderAdmin();toast(integratedCloud?'Dossier enregistré dans la file de synchronisation.':'Dossier enregistré.');
 }
 function importPlanIntoVault(p){
  if(!vault)return false;if(deletedIds.has(p.id)){toast('Ce planning a été supprimé définitivement.');return false;}const existing=vault.records.find(r=>r.plan.id===p.id);
  if(existing){if(!confirm('Ce planning existe déjà. Remplacer son programme ? Les notes DJ seront conservées.'))return false;existing.plan=p;existing.done=existing.done.filter(id=>p.steps.some(s=>s.id===id));existing.status=p.approvedAt?'received':'draft';existing.updatedAt=Date.now();selectedId=existing.id;}
  else{if(vault.records.length>=200){toast('Maximum de 200 dossiers.');return false;}const r=C.record({id:C.id(),plan:p,status:p.approvedAt?'received':'draft'});vault.records.push(r);selectedId=r.id;}
  return true;
 }
 async function importAdmin(file){
  if(!canManage())return;const epoch=vaultEpoch,data=await fileJSON(file);if(!canManage()||epoch!==vaultEpoch)return;let changed=[];
  if(data?.format==='djice-dossiers-v1'&&Array.isArray(data.records)){
   const imports=C.records(data.records).filter(r=>!wasDeleted(r));if(!confirm('Importer '+imports.length+' dossier(s) ? Les dossiers existants de même identifiant seront remplacés.'))return;
   const map=new Map(vault.records.map(r=>[r.id,r]));for(const r of imports)map.set(r.id,r);if(map.size>200)throw Error('Maximum de 200 dossiers.');vault.records=[...map.values()];selectedId=imports[0]?.id||selectedId;changed=imports;
  }else{if(!importPlanIntoVault(parseImport(data)))return;changed=vault.records.filter(x=>x.id===selectedId);}
  vault.selectedId=selectedId;if(await persistVault(changed)){renderAdmin();toast('Import terminé.');}else if(integratedCloud)renderAdmin();
 }
 function openLive(r){if(!vault)return;liveId=r.id;$('live-dialog').showModal();renderLive();clearInterval(liveTimer);liveTimer=setInterval(()=>{$('live-clock').textContent=new Date().toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit',second:'2-digit'});},1000);}
 function renderLive(){
  const r=vault?.records.find(x=>x.id===liveId);if(!r)return;
  const steps=r.plan.steps,next=steps.find(s=>!r.done.includes(s.id));$('live-title').textContent=r.plan.names||'Programme';$('live-clock').textContent=new Date().toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit',second:'2-digit'});$('live-progress').textContent=r.done.filter(x=>steps.some(s=>s.id===x)).length+' / '+steps.length+' moments';
  const n=$('live-next');n.replaceChildren(el('small','',next?'PROCHAIN MOMENT':'PROGRAMME TERMINÉ'),el('strong','',next?C.timeLabel(next)+' · '+next.title:'Tous les moments sont cochés.'));
  if(next?.song)n.append(el('p','','Musique : '+next.song));if(next?.note)n.append(el('p','','Consigne : '+next.note));
  $('live-complete').disabled=!next;
  const list=$('live-steps');list.replaceChildren();for(const s of steps){const line=el('label','live-step'+(r.done.includes(s.id)?' done':'')),check=el('input');check.type='checkbox';check.checked=r.done.includes(s.id);check.onchange=()=>{if(check.checked){if(!r.done.includes(s.id))r.done.push(s.id);}else r.done=r.done.filter(x=>x!==s.id);touchRecord(r);renderLive();};const t=el('span');t.append(el('strong','',C.timeLabel(s)+' · '+s.title),el('small','',s.song||s.note||s.duration+' min'));line.append(check,t);list.append(line);}
 }
 async function prepareCloud(){
  if(!configured||cloud||cloudLoading)return;cloudLoading=true;updateCloudUI();
  try{cloud=integratedCloud?window.parent.DJICE_PLANNING_SERVICE:await import('./planning-cloud.js?v=3');if(!cloud)throw Error('Administration indisponible');await cloud.ready();}catch{cloud=null;}finally{cloudLoading=false;updateCloudUI();if(integratedCloud&&cloud&&vault&&!cloudConnected&&!connecting)connectDJ();}
 }
 function updateCloudUI(){
  const ready=!!cloud,enabled=configured&&ready,admin=!!vault&&cloudConnected;
  $('send-cloud').hidden=!enabled;$('check-cloud').hidden=!enabled||!activeDraft()?.receipt;$('copy-resend').hidden=true;
  $('send-cloud-note').textContent=!configured?'Envoi en ligne indisponible. Contactez DJ ICE. Votre brouillon est conservé.':cloudLoading?'Préparation de la connexion…':ready?'Envoi sécurisé vers l’espace DJ, après validation du programme.':'Connexion en ligne indisponible. Réessayez ou contactez DJ ICE. Votre brouillon est conservé.';
  $('cloud-admin-status').textContent=!configured?'Configuration Firebase requise.':cloudLoading?'Chargement de Firebase…':admin?(integratedCloud?(cloudLoaded?'Compte DJ connecté. Les dossiers sont gérés en ligne.':'Compte DJ connecté. Récupérez les plannings pour commencer.'):'Compte DJ connecté. Vous pouvez récupérer et sauvegarder les dossiers.'):ready?'Connectez le compte Google administrateur.':'Firebase indisponible.';
  if(integratedCloud){$('cloud-admin-status').textContent=cloudLoaded?'Compte Administration DJ ICE connecté. Les actions sont synchronisées toutes les cinq minutes.':connecting||cloudLoading?'Connexion et récupération sécurisées…':'Synchronisation en préparation. Actualisez pour réessayer.';$('cloud-admin-login').textContent='Réessayer la synchronisation';}
  $('cloud-admin-login').hidden=integratedCloud?admin||connecting||cloudLoading:!enabled||admin;$('cloud-admin-pull').hidden=!admin;$('cloud-admin-push').hidden=!admin;$('cloud-admin-logout').hidden=integratedCloud||!admin;
  $('cloud-admin-pull').disabled=syncBusy;$('cloud-admin-push').disabled=syncBusy||(integratedCloud&&!cloudLoaded);$('cloud-admin-logout').disabled=syncBusy;
  if(integratedCloud){const can=canManage();for(const id of ['new-admin-plan','export-admin','import-admin'])$(id).disabled=!can;$('lock-admin').hidden=true;$('lock-admin').disabled=true;}
 }
 function cloudFailure(e,checking=false){
  const code=e?.code||'',refused=['permission-denied','planning/not-found','planning/owner-mismatch'].includes(code);
  $('copy-resend').hidden=!refused;
  if(refused)return 'Ce dossier est introuvable ou son accès est refusé. Il a peut-être été supprimé par DJ ICE. Si DJ ICE confirme sa suppression, créez une nouvelle copie pour le transmettre à nouveau.';
  if(code==='auth/operation-not-allowed')return 'Connexion client refusée par le serveur. Contactez DJ ICE.';
  if(code==='planning/too-large')return 'Planning trop volumineux. Réduisez les notes avant de réessayer.';
  if(['unavailable','deadline-exceeded','auth/network-request-failed'].includes(code))return 'Serveur momentanément indisponible. Réessayez le même planning, sans créer de doublon.';
  return checking?'État non disponible pour cette session. Votre brouillon est conservé.':'Envoi non confirmé. Réessayez le même planning ou contactez DJ ICE. Le planning local est conservé.';
 }
 function copyForResend(){
  const p=current();if(!p||editing||$('copy-resend').hidden)return;
  if(!confirm('Créer une nouvelle préparation indépendante avec toutes les informations ? Faites-le uniquement si DJ ICE a confirmé que le dossier précédent a été supprimé ou n’a pas été reçu.'))return;
  const previous=activeId;newDraft({...C.plan(p),approvedAt:null,updatedAt:Date.now()});
  if(activeId===previous)return;
  $('copy-resend').hidden=true;$('send-dialog').close();toast('Nouvelle copie créée. Validez puis transmettez-la.');
 }
 async function submitCloud(){
  const p=current();if(!cloud||editing||!p)return;
  if(!p.approvedAt){toast('Validez d’abord votre programme.');return;}
  const invalid=C.validate(p,{cloud:true});if(invalid.length){toast('À compléter : '+invalid.join(', ')+'.');return;}
  if(!confirm('Transmettre les informations de ce planning à DJ ICE ?'))return;
  const b=$('send-cloud'),draft=activeDraft(),snapshot=C.plan(p);b.disabled=true;$('copy-resend').hidden=true;$('send-cloud-note').textContent='Transmission en cours…';
  try{const res=await cloud.submit(snapshot);draft.receipt={id:res.id,status:res.status,time:snapshot.updatedAt};persistClient();renderSummary();updateCloudUI();$('send-cloud-note').textContent='Planning enregistré par le serveur. Il apparaîtra dans DJ ICE Manager après synchronisation (environ 5 minutes). Référence : '+res.id;toast('Planning transmis en ligne.');}catch(e){$('send-cloud-note').textContent=cloudFailure(e);}finally{b.disabled=false;}
 }
 async function checkCloud(){if(!cloud||!activeDraft()?.receipt)return;const d=activeDraft();try{const r=await cloud.clientStatus(d.receipt.id);d.receipt.status=r.status;persistClient();renderSummary();$('send-cloud-note').textContent='État de votre dossier : '+(C.STATUS[r.status]||r.status);}catch(e){$('send-cloud-note').textContent=cloudFailure(e,true);}}
 async function connectDJ(){
  if(!vault||!cloud||connecting)return;connecting=true;const epoch=vaultEpoch,b=$('cloud-admin-login');b.disabled=true;updateCloudUI();
  try{await cloud.connectAdmin();if(!vault||epoch!==vaultEpoch){await cloud.disconnectAdmin();return;}cloudConnected=true;toast('Compte DJ connecté.');renderDetail();updateCloudUI();await pullCloud();}
  catch{cloudConnected=false;toast(integratedCloud?'Synchronisation de l’administration indisponible. Réessayez.':'Connexion Google refusée ou règles Firebase non activées.');}finally{connecting=false;b.disabled=false;updateCloudUI();}
 }
 async function pullCloud(){
  if(!vault||!cloudConnected||syncBusy)return;const epoch=vaultEpoch,b=$('cloud-admin-pull');syncBusy=true;b.disabled=true;updateCloudUI();renderDetail();
  try{
   if(integratedCloud&&await saveQueue.catch(()=>false)===false){toast('Enregistrez d’abord les modifications en cours avec « Sauvegarder les dossiers ».');return;}
   const data=await cloud.pull();if(!vault||epoch!==vaultEpoch)return;
   for(const id of data.deletedIds)deletedIds.add(id);
   let added=0,updated=0;const map=new Map(vault.records.filter(r=>!wasDeleted(r)).map(r=>[r.id,r]));
   for(const v of data.backups){const r=C.record(v.payload),local=map.get(r.id);if(wasDeleted(r))continue;if(!local&&map.size<200){map.set(r.id,r);added++;}else if(local&&r.updatedAt>local.updatedAt){map.set(r.id,r);updated++;}}
   const list=[...map.values()];
   for(const v of data.submissions){
    const p=C.plan(v.payload);if(deletedIds.has(v.id)||deletedIds.has(p.id))continue;let r=list.find(r=>r.remoteId===v.id);
    if(!r){if(list.length>=200)continue;r=C.record({id:integratedCloud?v.id:C.id(),plan:p,status:v.status,remoteId:v.id,cloudTime:v.cloudTime});list.push(r);added++;}
    else if(v.cloudTime>r.cloudTime){const changed=p.updatedAt!==r.plan.updatedAt;if(changed){if(!confirm('Un nouveau programme est disponible pour « '+(p.names||'Client')+' ». Remplacer la version locale ?'))continue;r.plan=p;r.done=r.done.filter(x=>p.steps.some(s=>s.id===x));}r.status=C.STATUS[v.status]?v.status:r.status;r.cloudTime=v.cloudTime;r.updatedAt=Date.now();updated++;}
   }
   vault.records=list;selectedId=list.some(r=>r.id===selectedId)?selectedId:list[0]?.id||'';vault.selectedId=selectedId;if(integratedCloud)cloudLoaded=true;
   if(await persistVault()){renderAdmin();toast(added+' nouveau(x) dossier(s), '+updated+' mise(s) à jour.');}
  }catch{toast('Récupération non confirmée. Les dossiers locaux sont conservés.');}finally{syncBusy=false;b.disabled=false;if(vault&&epoch===vaultEpoch){updateCloudUI();renderDetail();if(pendingQuote)processQuote();}}
 }
 async function pushCloud(){
  if(!vault||!cloudConnected||syncBusy||!confirm('Sauvegarder les dossiers DJ dans Firebase ? Leur accès est réservé à votre compte administrateur.'))return;
  const b=$('cloud-admin-push'),epoch=vaultEpoch;syncBusy=true;b.disabled=true;updateCloudUI();renderDetail();const snapshot=JSON.parse(JSON.stringify(vault.records.filter(r=>!wasDeleted(r))));try{if(integratedCloud)await saveQueue.catch(()=>false);const n=await cloud.push(snapshot);if(integratedCloud&&n===snapshot.length)saveQueue=Promise.resolve(true);toast(n+' dossier(s) '+(integratedCloud?'en attente de synchronisation.':'sauvegardé(s) en ligne.'));}catch{toast('Sauvegarde non confirmée ou partielle. Vérifiez Internet.');}finally{syncBusy=false;b.disabled=false;if(vault&&epoch===vaultEpoch){updateCloudUI();renderDetail();}}
 }
 async function sendStatus(r){
  if(syncBusy||!cloudConnected||!r.remoteId||!vault||r.status==='draft'){toast('Choisissez Reçu, Confirmé ou Terminé.');return;}
  if(!confirm('Transmettre le statut « '+C.STATUS[r.status]+' » au client ?'))return;
  try{await cloud.updateStatus(r.remoteId,r.status);toast(integratedCloud?'Statut enregistré pour transmission.':'Statut transmis.');}catch{toast('Statut non transmis.');}
 }
 function bind(){
  fields.forEach(k=>$(k).addEventListener('input',()=>updateField(k,$(k).value)));
  $('client-tab').onclick=showClient;$('admin-tab').onclick=showAdmin;$('back-admin').onclick=showAdmin;
  document.querySelectorAll('[data-template]').forEach(b=>b.onclick=()=>applyTemplate(b.dataset.template));
  $('add-step').onclick=addStep;$('add-step-bottom').onclick=addStep;$('sort-steps').onclick=()=>{current().steps=C.ordered(current().steps);markEdited();renderTimeline();toast('Moments triés.');};
  $('draft-select').onchange=()=>{activeId=$('draft-select').value;persistClient();renderEditor();};
  $('new-draft').onclick=()=>newDraft();$('delete-draft').onclick=()=>{if(!confirm('Supprimer ce brouillon sur cet appareil ? Une copie déjà transmise ne sera pas effacée.'))return;drafts=drafts.filter(x=>x.plan.id!==activeId);if(!drafts.length)drafts=[{plan:C.create(),receipt:null}];activeId=drafts[0].plan.id;persistClient();renderEditor();};
  $('validate-plan').onclick=validatePlan;$('print-plan').onclick=()=>printPlan(current());$('send-plan').onclick=sendDialog;$('export-client').onclick=()=>exportPlan(current());
  $('import-client').onchange=async()=>{const f=$('import-client').files[0];try{newDraft(parseImport(await fileJSON(f)));toast('Planning importé.');}catch(e){toast(e.message);}finally{$('import-client').value='';}};
  $('close-send').onclick=()=>$('send-dialog').close();
  $('send-cloud').onclick=submitCloud;$('check-cloud').onclick=checkCloud;$('copy-resend').onclick=copyForResend;
  $('unlock-form').onsubmit=e=>{e.preventDefault();unlock();};$('lock-admin').onclick=()=>lockAdmin(false);
  $('admin-search').oninput=renderAdminList;$('admin-filter').onchange=renderAdminList;$('admin-category').onchange=()=>{selectedId='';if(vault)vault.selectedId='';renderAdminList();renderDetail();};$('new-admin-plan').onclick=newAdminPlan;$('save-admin-plan').onclick=saveAdminPlan;
  $('import-admin').onchange=async()=>{try{await importAdmin($('import-admin').files[0]);}catch(e){toast(e.message);}finally{$('import-admin').value='';}};
  $('export-admin').onclick=()=>{if(vault&&confirm('Télécharger les dossiers en JSON ? Ce fichier contient des données clients en clair. Conservez-le en sécurité.')){download({format:'djice-dossiers-v1',records:vault.records},'DJ_ICE_dossiers_'+new Date().toISOString().slice(0,10)+'.json');toast('Sauvegarde téléchargée.');}};
  $('live-close').onclick=()=>$('live-dialog').close();$('live-dialog').addEventListener('close',()=>{clearInterval(liveTimer);liveId='';$('live-steps').replaceChildren();if(vault)renderDetail();});
  $('live-complete').onclick=()=>{const r=vault?.records.find(x=>x.id===liveId),s=r?.plan.steps.find(x=>!r.done.includes(x.id));if(s){r.done.push(s.id);touchRecord(r);renderLive();}};
  $('cloud-admin-login').onclick=()=>{if(integratedCloud&&!cloud)prepareCloud();else connectDJ();};$('cloud-admin-pull').onclick=pullCloud;$('cloud-admin-push').onclick=pushCloud;$('cloud-admin-logout').onclick=async()=>{if(integratedCloud){await lockAdmin(false);return;}if(cloud){await cloud.disconnectAdmin().catch(()=>{});cloudConnected=false;updateCloudUI();renderDetail();}};
  window.addEventListener('afterprint',()=>{clearTimeout(printTimer);$('print-view').hidden=true;$('print-view').replaceChildren();});
  for(const event of ['pointerdown','keydown','input'])document.addEventListener(event,()=>{if(vault)armAutoLock();},{passive:true});
 }
 function start(){
  const params=new URLSearchParams(location.search),djMode=params.get('mode')==='dj';
  const embedded=djMode&&params.get('embed')==='1'&&window.parent!==window;
  if(embedded){try{integratedCloud=window.parent.location.origin===location.origin&&window.parent.location.pathname==='/dj-ice/admin.html';}catch{integratedCloud=false;}}
  document.body.classList.toggle('embedded-dj',embedded);
  document.body.classList.toggle('integrated-cloud',integratedCloud);
  if(integratedCloud)window.DJICE_PLANNING_BRIDGE=Object.freeze({queueQuote,ready:()=>canManage()&&cloudConnected,backup:bridgeBackup});
  if(integratedCloud){$('cloud-help').textContent='Votre connexion Administration DJ ICE suffit. Les opérations sont enregistrées dans la file privée puis transmises au service toutes les cinq minutes. Les dossiers conservés uniquement dans le coffre local restent accessibles dans le site Planning d’origine.';}else readLocal();
  bind();if(djMode)showAdmin();else renderEditor();
  if(configured)prepareCloud();else updateCloudUI();
 }
 start();
})();
