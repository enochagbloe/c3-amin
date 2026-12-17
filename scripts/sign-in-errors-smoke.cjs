const assert=require('node:assert/strict'),fs=require('node:fs'),{randomUUID}=require('node:crypto'),bcrypt=require('bcryptjs'),{PrismaClient}=require('../lib/generated/prisma');const db=new PrismaClient(),base=process.argv[2]||'http://localhost:3000';let user;const password='Login-'+randomUUID()+'Aa1!';
(async()=>{
 let actionId;
 if(base.includes('localhost'))actionId=Object.entries(JSON.parse(fs.readFileSync('.next/server/server-reference-manifest.json','utf8')).node).find(([,v])=>v.exportedName==='signInWithCredentials')[0];
 else {const html=await(await fetch(base+'/sign-in')).text();const sources=[...html.matchAll(/<script[^>]+src="([^"]+\.js[^"]*)"/g)].map(m=>m[1].replaceAll('&amp;','&'));for(const source of sources){const js=await(await fetch(new URL(source,base))).text();const match=js.match(/"([a-f0-9]{42})"[^;]{0,200}"signInWithCredentials"/);if(match){actionId=match[1];break;}}}
 assert(actionId,'Sign-in server action must be discoverable from the real sign-in page');
 const email=`login-errors-${randomUUID()}@example.invalid`;user=await db.user.create({data:{name:'Disposable login test',email,username:'login_'+randomUUID(),accounts:{create:{name:'Disposable login test',email,provider:'credentials',providerAccountId:email,password:await bcrypt.hash(password,4)}}}});
 async function login(email,password){const response=await fetch(base+'/sign-in',{method:'POST',headers:{'Next-Action':actionId,'Content-Type':'text/plain;charset=UTF-8',Origin:base},body:JSON.stringify([{email,password}]),redirect:'manual'});const text=await response.text();assert.equal(response.status,200);assert(!/errors\.authjs|CredentialsSignin|CallbackRouteError|https?:\/\//.test(text),'No technical error URLs in sign-in response');return {text,cookies:response.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ')};}
 assert((await login('missing-'+randomUUID()+'@example.invalid',password)).text.includes('Email does not exist.'));
 assert((await login(email,'x')).text.includes('Wrong password.'));
 assert((await login(email,'')).text.includes('Password is required'));
 await db.user.update({where:{id:user.id},data:{status:'inactive'}});assert((await login(email,password)).text.includes('Your account is inactive.'));await db.user.update({where:{id:user.id},data:{status:'active'}});
 const correct=await login('  '+email.toUpperCase()+'  ',password);assert(correct.text.includes('"success":true'));const session=await(await fetch(base+'/api/auth/session',{headers:{Cookie:correct.cookies}})).json();assert.equal(session.user.id,user.id);
 console.log('PASS: actual sign-in action reports missing email, wrong/short password, required fields and inactive account without technical URLs; normalized email signs in and creates a valid session. No email sent.');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{if(user)await db.user.deleteMany({where:{id:user.id}});await db.$disconnect();});
