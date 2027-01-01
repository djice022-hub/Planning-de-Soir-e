import {initializeApp} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {initializeAuth,browserLocalPersistence,inMemoryPersistence,browserPopupRedirectResolver,signInAnonymously,GoogleAuthProvider,signInWithPopup,signOut} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {getFirestore,collection,doc,getDocFromServer,getDocsFromServer,query,orderBy,limit,runTransaction,updateDoc,serverTimestamp,writeBatch} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
const config=window.DJICE_PLANNING_FIREBASE;
const clientApp=initializeApp(config,'planning-client'),adminApp=initializeApp(config,'planning-admin');
const clientAuth=initializeAuth(clientApp,{persistence:browserLocalPersistence}),adminAuth=initializeAuth(adminApp,{persistence:inMemoryPersistence,popupRedirectResolver:browserPopupRedirectResolver});
const clientDb=getFirestore(clientApp),adminDb=getFirestore(adminApp),adminEmail='djice022@gmail.com';
const provider=new GoogleAuthProvider();provider.setCustomParameters({prompt:'select_account'});
const millis=t=>t?.toMillis?.()||0;
const validId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{16,80}$/.test(id);
const deletionRef=id=>doc(adminDb,'planningDeletions',id);
function adminOnly(){const u=adminAuth.currentUser;if(!u||u.email?.toLowerCase()!==adminEmail||!u.emailVerified)throw Error('Compte Google administrateur requis.');}
async function clientUser(){await clientAuth.authStateReady();let user=clientAuth.currentUser;if(!user)user=(await signInAnonymously(clientAuth)).user;if(!user.isAnonymous)throw Error('Session client invalide.');return user;}
export async function ready(){await Promise.all([clientAuth.authStateReady(),adminAuth.authStateReady()]);}
export async function connectAdmin(){try{await signInWithPopup(adminAuth,provider,browserPopupRedirectResolver);adminOnly();await getDocsFromServer(query(collection(adminDb,'planningSubmissions'),limit(1)));}catch(e){await signOut(adminAuth).catch(()=>{});throw e;}}
export async function disconnectAdmin(){await signOut(adminAuth);}
export async function submit(plan){
 const user=await clientUser(),ref=doc(clientDb,'planningSubmissions',plan.id),payload=JSON.stringify(plan);
 if(payload.length>85000)throw Object.assign(Error('Planning trop volumineux.'),{code:'planning/too-large'});
 await runTransaction(clientDb,async transaction=>{
   const snap=await transaction.get(ref);
   if(snap.exists()){const d=snap.data();if(d.ownerUid!==user.uid)throw Object.assign(Error('Ce dossier appartient à une autre session. Créez une nouvelle préparation.'),{code:'planning/owner-mismatch'});transaction.update(ref,{payload,status:'received',updatedAt:serverTimestamp()});}
   else transaction.set(ref,{ownerUid:user.uid,payload,status:'received',createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
 });
 return {id:plan.id,status:'received'};
}
export async function clientStatus(id){const user=await clientUser();const snap=await getDocFromServer(doc(clientDb,'planningSubmissions',id));if(!snap.exists())throw Object.assign(Error('Aucun envoi trouvé pour cette session.'),{code:'planning/not-found'});if(snap.data().ownerUid!==user.uid)throw Object.assign(Error('Session différente.'),{code:'planning/owner-mismatch'});return {id,status:snap.data().status};}
export async function pull(){
 adminOnly();
 const [submissions,backups,deletions]=await Promise.all([getDocsFromServer(query(collection(adminDb,'planningSubmissions'),orderBy('updatedAt','desc'),limit(200))),getDocsFromServer(query(collection(adminDb,'planningDjRecords'),orderBy('updatedAt','desc'),limit(200))),getDocsFromServer(collection(adminDb,'planningDeletions'))]);
 const parse=snap=>snap.docs.flatMap(d=>{try{const v=d.data();return [{id:d.id,payload:JSON.parse(v.payload),status:v.status,cloudTime:millis(v.updatedAt)}];}catch{return [];}});
 return {submissions:parse(submissions),backups:parse(backups),deletedIds:deletions.docs.map(d=>d.id)};
}
export async function push(records){
 adminOnly();let count=0;
 for(const r of records){
  adminOnly();const payload=JSON.stringify(r),planId=r.plan?.id,remoteId=r.remoteId||'';
  if(payload.length>95000||!validId(planId)||(remoteId&&!validId(remoteId)))throw Error('Dossier invalide.');
  const saved=await runTransaction(adminDb,async transaction=>{
   const markers=await Promise.all([...new Set([planId,remoteId].filter(Boolean))].map(id=>transaction.get(deletionRef(id))));
   if(markers.some(d=>d.exists()))return false;
   transaction.set(doc(adminDb,'planningDjRecords',r.id),{payload,planId,remoteId,updatedAt:serverTimestamp()});return true;
  });if(saved)count++;
 }
 return count;
}
export async function updateStatus(id,status){adminOnly();await updateDoc(doc(adminDb,'planningSubmissions',id),{status,updatedAt:serverTimestamp()});}

// Irreversible erasure of the submitted plan and every matching DJ backup.
// A private, opaque ID marker prevents stale copies from being saved again.
export async function deletePlanning(records){
 adminOnly();
 const ids=new Set(records.flatMap(r=>[r.plan?.id,r.remoteId]).filter(validId)), recordIds=new Set(records.map(r=>r.id).filter(validId));
 if(!ids.size)throw Error('Identifiant de planning invalide.');
 const backups=await getDocsFromServer(collection(adminDb,'planningDjRecords'));
 const candidates=backups.docs.map(d=>{const data=d.data();let p;try{p=JSON.parse(data.payload);}catch{}return {id:d.id,keys:[data.planId,data.remoteId,p?.plan?.id,p?.remoteId].filter(validId)};});
 let changed=true;
 while(changed){changed=false;for(const b of candidates){if(recordIds.has(b.id)||b.keys.some(id=>ids.has(id))){if(!recordIds.has(b.id)){recordIds.add(b.id);changed=true;}for(const id of b.keys)if(!ids.has(id)){ids.add(id);changed=true;}}}}
 if(ids.size*2+recordIds.size>450)throw Error('Trop de copies à supprimer en une seule fois.');
 adminOnly();const batch=writeBatch(adminDb);
 for(const id of ids){batch.set(deletionRef(id),{deletedAt:serverTimestamp()});batch.delete(doc(adminDb,'planningSubmissions',id));}
 for(const id of recordIds)batch.delete(doc(adminDb,'planningDjRecords',id));
 await batch.commit();return {ids:[...ids]};
}
