import {initializeApp} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {initializeAuth,browserLocalPersistence,inMemoryPersistence,browserPopupRedirectResolver,signInAnonymously,GoogleAuthProvider,signInWithPopup,signOut} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {getFirestore,collection,doc,getDocFromServer,getDocsFromServer,query,orderBy,limit,runTransaction,setDoc,updateDoc,serverTimestamp} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
const config=window.DJICE_PLANNING_FIREBASE;
const clientApp=initializeApp(config,'planning-client'),adminApp=initializeApp(config,'planning-admin');
const clientAuth=initializeAuth(clientApp,{persistence:browserLocalPersistence}),adminAuth=initializeAuth(adminApp,{persistence:inMemoryPersistence,popupRedirectResolver:browserPopupRedirectResolver});
const clientDb=getFirestore(clientApp),adminDb=getFirestore(adminApp),adminEmail='djice022@gmail.com';
const provider=new GoogleAuthProvider();provider.setCustomParameters({prompt:'select_account'});
const millis=t=>t?.toMillis?.()||0;
function adminOnly(){const u=adminAuth.currentUser;if(!u||u.email?.toLowerCase()!==adminEmail||!u.emailVerified)throw Error('Compte Google administrateur requis.');}
async function clientUser(){await clientAuth.authStateReady();let user=clientAuth.currentUser;if(!user)user=(await signInAnonymously(clientAuth)).user;if(!user.isAnonymous)throw Error('Session client invalide.');return user;}
export async function ready(){await Promise.all([clientAuth.authStateReady(),adminAuth.authStateReady()]);}
export async function connectAdmin(){try{await signInWithPopup(adminAuth,provider,browserPopupRedirectResolver);adminOnly();await getDocsFromServer(query(collection(adminDb,'planningSubmissions'),limit(1)));}catch(e){await signOut(adminAuth).catch(()=>{});throw e;}}
export async function disconnectAdmin(){await signOut(adminAuth);}
export async function submit(plan){
 const user=await clientUser(),ref=doc(clientDb,'planningSubmissions',plan.id),payload=JSON.stringify(plan);
 if(payload.length>85000)throw Error('Planning trop volumineux.');
 await runTransaction(clientDb,async transaction=>{
   const snap=await transaction.get(ref);
   if(snap.exists()){const d=snap.data();if(d.ownerUid!==user.uid)throw Error('Ce dossier appartient à une autre session. Créez une nouvelle préparation.');transaction.update(ref,{payload,status:'received',updatedAt:serverTimestamp()});}
   else transaction.set(ref,{ownerUid:user.uid,payload,status:'received',createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
 });
 return {id:plan.id,status:'received'};
}
export async function clientStatus(id){const user=await clientUser();const snap=await getDocFromServer(doc(clientDb,'planningSubmissions',id));if(!snap.exists()||snap.data().ownerUid!==user.uid)throw Error('Aucun envoi trouvé pour cette session.');return {id,status:snap.data().status};}
export async function pull(){
 adminOnly();
 const [submissions,backups]=await Promise.all([getDocsFromServer(query(collection(adminDb,'planningSubmissions'),orderBy('updatedAt','desc'),limit(200))),getDocsFromServer(query(collection(adminDb,'planningDjRecords'),orderBy('updatedAt','desc'),limit(200)))]);
 const parse=snap=>snap.docs.flatMap(d=>{try{const v=d.data();return [{id:d.id,payload:JSON.parse(v.payload),status:v.status,cloudTime:millis(v.updatedAt)}];}catch{return [];}});
 return {submissions:parse(submissions),backups:parse(backups)};
}
export async function push(records){
 adminOnly();let count=0;
 for(const r of records){adminOnly();const payload=JSON.stringify(r);if(payload.length>95000)throw Error('Dossier trop volumineux.');await setDoc(doc(adminDb,'planningDjRecords',r.id),{payload,updatedAt:serverTimestamp()});count++;}
 return count;
}
export async function updateStatus(id,status){adminOnly();await updateDoc(doc(adminDb,'planningSubmissions',id),{status,updatedAt:serverTimestamp()});}
