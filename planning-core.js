'use strict';
(()=>{
 const TYPES={mariage:'Mariage',anniversaire:'Anniversaire',prive:'Soirée privée',entreprise:'Événement professionnel',autre:'Autre'};
 const STATUS={draft:'Brouillon',received:'Reçu',confirmed:'Confirmé',done:'Terminé'};
 const text=(x,max=200)=>typeof x==='string'?x.slice(0,max):'';
 const id=()=>crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
 const validId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{16,80}$/.test(x);
 const dateOK=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&!isNaN(Date.parse(x+'T12:00:00'));
 const timeOK=x=>typeof x==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(x);
 const emailOK=x=>typeof x==='string'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x);
 const templateData={
  mariage:[['18:00',0,90,"Cocktail / vin d’honneur","Ambiance lounge et soft pop","Musique douce pendant l'accueil"],['20:00',0,30,'Entrée des mariés','Titre à choisir','Annonce et accueil'],['20:30',0,120,'Repas et discours','Fond musical','Préparer les micros'],['22:30',0,30,'Ouverture de bal','Titre à choisir','Éclairage chaleureux'],['23:00',0,15,'Gâteau des mariés','Titre à choisir','Prévenir le DJ'],['23:15',0,180,'Dancefloor','Hits et styles préférés','']],
  anniversaire:[['19:30',0,90,'Accueil et apéritif','Funk / pop',''],['21:00',0,90,'Buffet ou dîner','Fond musical','Volume modéré'],['22:30',0,15,'Bougies et gâteau','Titre à choisir','Annonce micro'],['22:45',0,180,'Dancefloor','Hits actuels et préférences','']],
  prive:[['20:00',0,90,'Accueil cocktail','Deep house / lounge',''],['21:30',0,240,'DJ set','House, disco, hits',''],['02:00',1,15,'Clôture','Dernier titre','Fin progressive']],
  entreprise:[['18:30',0,60,'Accueil des invités','Ambiance lounge',''],['19:30',0,30,'Discours','Fond musical discret','Micros'],['20:00',0,90,'Repas','Ambiance musicale',''],['21:30',0,180,'Soirée dansante','Sélection à personnaliser','']]
 };
 function step(s){
  const n=Number(s?.duration),day=Number(s?.day);
  return {id:validId(s?.id)?s.id:id(),time:timeOK(s?.time)?s.time:'',day:[0,1,2].includes(day)?day:0,duration:Number.isFinite(n)&&n>=0?Math.min(720,Math.round(n)):30,title:text(s?.title,120),song:text(s?.song,200),note:text(s?.note,500)};
 }
 function template(type){return (templateData[type]||[]).map(([time,day,duration,title,song,note])=>step({time,day,duration,title,song,note}));}
 function plan(p={}){
  const input=Array.isArray(p?.steps)?p.steps.slice(0,60):[];
  const steps=input.map(step),seen=new Set();for(const s of steps){if(seen.has(s.id))s.id=id();seen.add(s.id);}
  return {id:validId(p?.id)?p.id:id(),names:text(p?.names,120),email:text(p?.email,160),date:dateOK(p?.date)?p.date:'',location:text(p?.location,160),type:Object.hasOwn(TYPES,p?.type)?p.type:'mariage',guests:typeof p?.guests==='number'&&Number.isFinite(p.guests)?String(Math.max(0,Math.min(5000,Math.round(p.guests)))):text(p?.guests,8).replace(/[^0-9]/g,''),steps,music:text(p?.music,3000),avoid:text(p?.avoid,3000),notes:text(p?.notes,3000),approvedAt:Number.isFinite(p?.approvedAt)&&p.approvedAt>0?p.approvedAt:null,updatedAt:Number.isFinite(p?.updatedAt)?p.updatedAt:Date.now()};
 }
 function create(type='mariage',withTemplate=true){return plan({type,steps:withTemplate?template(type):[]});}
 function migrate(old){
  if(!old||typeof old!=='object')return create();
  let day=0,last=-1;const steps=(Array.isArray(old.steps)?old.steps:[]).slice(0,60).map(s=>{const t=minutes(s?.time);if(t>=0&&last>=0&&last-t>720)day=Math.min(day+1,2);if(t>=0)last=t;return step({...s,day,duration:30});});
  return plan({...old,steps});
 }
 function minutes(time){return timeOK(time)?Number(time.slice(0,2))*60+Number(time.slice(3)):-1;}
 function start(s){const m=minutes(s.time);return m<0?Infinity:m+s.day*1440;}
 function ordered(steps){return [...steps].sort((a,b)=>start(a)-start(b));}
 function timeLabel(s){return (s.time||'—')+(s.day?' (+ '+s.day+' j)':'');}
 function nextStep(steps){const s=steps.at(-1),v=s&&Number.isFinite(start(s))?start(s)+Math.max(s.duration,15):21*60;const m=Math.min(3*1440-1,v),hh=String(Math.floor(m%1440/60)).padStart(2,'0'),mm=String(m%60).padStart(2,'0');return step({time:hh+':'+mm,day:Math.floor(m/1440),duration:30,title:'Nouveau moment'});}
 function warnings(p){
  const items=ordered(p.steps).filter(x=>Number.isFinite(start(x)));let overlap=0,lastEnd=-1;
  for(const s of items){if(start(s)<lastEnd)overlap++;lastEnd=Math.max(lastEnd,start(s)+s.duration);}
  const inOrder=p.steps.every((s,i)=>i===0||start(s)>=start(p.steps[i-1]));
  const result=[];if(overlap)result.push(overlap+' moment(s) se chevauchent. Vérifiez les horaires ou les durées.');if(!inOrder)result.push('Les moments ne sont pas dans l’ordre chronologique.');return result;
 }
 function checks(p){return [['Nom renseigné',!!p.names.trim()],['Date renseignée',dateOK(p.date)],['Lieu renseigné',!!p.location.trim()],['Programme complet',p.steps.length>0&&p.steps.every(s=>timeOK(s.time)&&!!s.title.trim())]];}
 function validate(p,{cloud=false}={}){const invalid=checks(p).filter(x=>!x[1]).map(x=>x[0]);if(p.email&&!emailOK(p.email))invalid.push('Adresse e-mail valide');if(cloud&&!emailOK(p.email)&&!invalid.includes('Adresse e-mail valide'))invalid.push('Adresse e-mail valide');if(p.guests&&(Number(p.guests)<1||Number(p.guests)>5000))invalid.push('Nombre d’invités entre 1 et 5000');return invalid;}
 function dateLabel(d){if(!dateOK(d))return 'Date à préciser';return new Date(d+'T12:00:00').toLocaleDateString('fr-FR',{day:'numeric',month:'long',year:'numeric'});}
 function range(p){const a=ordered(p.steps).filter(x=>Number.isFinite(start(x)));if(!a.length)return '—';const first=a[0],last=a.at(-1);const finish=Math.min(3*1440-1,start(last)+last.duration),hh=String(Math.floor(finish%1440/60)).padStart(2,'0'),mm=String(finish%60).padStart(2,'0');return timeLabel(first)+' – '+hh+':'+mm+(finish>=1440?' (+ '+Math.floor(finish/1440)+' j)':'');}
 function emailText(p){let t='Bonjour DJ ICE,\n\nVoici notre planning de soirée :\n\n'+p.names+'\n'+dateLabel(p.date)+' · '+p.location+'\n'+(TYPES[p.type]||'Événement')+(p.guests?' · '+p.guests+' invités':'')+'\n'+(p.email?'Contact : '+p.email+'\n':'')+'\nPROGRAMME\n\n';for(const s of p.steps){t+=timeLabel(s)+' · '+s.title+' ('+s.duration+' min)\n';if(s.song)t+='Musique : '+s.song+'\n';if(s.note)t+='Consigne : '+s.note+'\n';t+='\n';}for(const [title,v] of [['Musiques souhaitées',p.music],['Musiques à éviter',p.avoid],['Consignes générales',p.notes]])if(v)t+=title+' :\n'+v+'\n\n';return t+(p.approvedAt?'Programme validé par le client.\n\n':'')+'Merci, à très vite !';}
 const enc=new TextEncoder(),dec=new TextDecoder();
 function bytes64(a){let s='';for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));return btoa(s);}
 function from64(s){return Uint8Array.from(atob(s),x=>x.charCodeAt(0));}
 async function derive(password,salt){const key=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:250000,hash:'SHA-256'},key,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);}
 const salt=()=>crypto.getRandomValues(new Uint8Array(16));
 async function encryptVault(value,key,saltBytes){const iv=crypto.getRandomValues(new Uint8Array(12));const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode('djice-planning-v1')},key,enc.encode(JSON.stringify(value)));return {format:'djice-vault-v1',salt:bytes64(saltBytes),iv:bytes64(iv),ciphertext:bytes64(new Uint8Array(data))};}
 async function decryptVault(envelope,password){if(envelope?.format!=='djice-vault-v1'||typeof envelope.ciphertext!=='string'||envelope.ciphertext.length>10e6)throw Error('Coffre invalide');const saltBytes=from64(envelope.salt),iv=from64(envelope.iv);if(saltBytes.length!==16||iv.length!==12)throw Error('Coffre invalide');const key=await derive(password,saltBytes);const data=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:enc.encode('djice-planning-v1')},key,from64(envelope.ciphertext));return {value:JSON.parse(dec.decode(data)),key,saltBytes};}
 function record(r){const p=plan(r?.plan||r);return {id:validId(r?.id)?r.id:p.id,plan:p,status:Object.hasOwn(STATUS,r?.status)?r.status:'draft',done:Array.isArray(r?.done)?r.done.filter(x=>p.steps.some(s=>s.id===x)).slice(0,60):[],djNotes:text(r?.djNotes,3000),remoteId:validId(r?.remoteId)?r.remoteId:'',cloudTime:Number.isFinite(r?.cloudTime)?r.cloudTime:0,updatedAt:Number.isFinite(r?.updatedAt)?r.updatedAt:Date.now()};}
 function records(value){if(!Array.isArray(value))return [];const seen=new Set();return value.slice(0,200).map(record).filter(r=>{if(seen.has(r.id))return false;seen.add(r.id);return true;});}
 window.PlanningCore={TYPES,STATUS,text,id,validId,dateOK,timeOK,emailOK,step,template,plan,create,migrate,minutes,start,ordered,timeLabel,nextStep,warnings,checks,validate,dateLabel,range,emailText,derive,salt,encryptVault,decryptVault,record,records};
})();
