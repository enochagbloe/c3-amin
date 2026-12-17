const assert=require('node:assert/strict');const {randomUUID}=require('node:crypto');const bcrypt=require('bcryptjs');const {PrismaClient}=require('../lib/generated/prisma');const db=new PrismaClient();const users=[],orgs=[];const password=randomUUID()+'Aa1!';const base=process.argv[2]||'http://localhost:3000';
async function actor(user) {
  const jar = new Map();
  function capture(response) { for (const cookie of response.headers.getSetCookie()) { const pair = cookie.split(';')[0], split = pair.indexOf('='); jar.set(pair.slice(0, split), pair.slice(split + 1)); } }
  const cookies = () => [...jar].map(([key, value]) => key + '=' + value).join('; ');
  async function request(path, method = 'GET', body) {
    const response = await fetch(base + path, { method, redirect: 'manual', headers: { Cookie: cookies(), 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); capture(response);
    const text = await response.text(); let data; try { data = JSON.parse(text); } catch { data = { html: text }; }
    return { code: response.status, location: response.headers.get('location'), ...data };
  }
  const csrf = await request('/api/auth/csrf');
  const login = await fetch(base + '/api/auth/callback/credentials', { method: 'POST', redirect: 'manual', headers: { Cookie: cookies(), 'Content-Type': 'application/x-www-form-urlencoded', 'X-Auth-Return-Redirect': '1' }, body: new URLSearchParams({ csrfToken: csrf.csrfToken, email: user.email, password, callbackUrl: base }) }); capture(login);
  assert.equal((await request('/api/auth/session')).user.id, user.id);
  return request;
}

async function publicCall(token,method='GET',body,origin=base){const response=await fetch(base+'/api/external-budgets/'+token,{method,headers:{'Content-Type':'application/json',Origin:origin},...(body?{body:JSON.stringify(body)}:{})});return {code:response.status,...await response.json()};}
(async()=>{
 const hashed=await bcrypt.hash(password,4);for(const name of ['External Owner','External Reviewer','External Head','Unrelated Member','Replacement Reviewer']){const email=`external-test-${randomUUID()}@example.invalid`;users.push(await db.user.create({data:{name,email,username:'ext_'+randomUUID().slice(0,9),accounts:{create:{name,email,provider:'credentials',providerAccountId:email,password:hashed}}}}));}
 const org=await db.organization.create({data:{name:'Disposable external budget organization',approvalStages:2,industry:'CHURCH',members:{create:users.map((user,i)=>({userId:user.id,role:i===0?'OWNER':'MEMBER'}))},budgetReviewerId:users[1].id,budgetPastorId:users[2].id}});orgs.push(org.id);
 const org2=await db.organization.create({data:{name:'Different external workspace',industry:'CHURCH',members:{create:{userId:users[0].id,role:'OWNER'}}}});orgs.push(org2.id);
 const [owner,reviewer,head,other,replacement]=await Promise.all(users.map(actor));const root=`/api/organizations/${org.id}`,endpoint=root+'/external-budgets';
 for(const user of [owner,head,other])assert.equal((await user(endpoint,'POST',{currency:'GHS'})).code,403,'Only first reviewer creates links');
 const created=await reviewer(endpoint,'POST',{currency:'GHS'});assert.equal(created.code,201);const token=new URL(created.data.url).pathname.split('/').pop();assert.equal(token.length,43);assert(Math.abs(new Date(created.data.expiresAt)-Date.now()-7*86400000)<20000);
 const stored=await db.externalBudgetLink.findUniqueOrThrow({where:{id:created.data.id}});assert.notEqual(stored.tokenHash,token);assert.equal(stored.tokenHash.length,64);
 const portal=await publicCall(token);assert.equal(portal.code,200);assert.equal(portal.data.organizationName,org.name);assert.deepEqual(Object.keys(portal.data).sort(),['currency','expiresAt','organizationName','today'].sort());
 const application={submissionKey:randomUUID(),name:'Outside Applicant',email:`outside-${randomUUID()}@example.invalid`,department:'Community outreach',neededBy:new Date(Date.now()+2*86400000).toISOString().slice(0,10),items:[{title:'Transport',amount:'12.34',reason:'Transport costs for the community outreach.'},{title:'Refreshments',amount:'25.00',reason:'Water for volunteers at the outreach activity.'}],confirmed:true,website:''};
 const beforeUsers=await db.user.count();const submitted=await publicCall(token,'POST',application);assert.equal(submitted.code,201);assert.deepEqual(submitted.data,{submitted:true});assert.equal((await publicCall(token,'POST',application)).code,201);
 assert.equal(await db.user.count(),beforeUsers,'No applicant account is created');assert.equal(await db.externalBudgetApplication.count({where:{linkId:stored.id}}),1,'Retry is idempotent');
 const app=await db.externalBudgetApplication.findFirstOrThrow({where:{linkId:stored.id}});assert.equal(app.amount.toString(),'37.34');assert.equal(app.items.length,2);assert.equal(app.reviewerId,users[1].id);assert.equal(app.finalApproverId,users[2].id);
 assert.equal((await other(endpoint)).data.applications.length,0);assert.equal((await other(endpoint+'/'+app.id)).code,404);assert.equal((await owner(`/api/organizations/${org2.id}/external-budgets/${app.id}`)).code,404);
 const ownerNote=(await owner(root+'/notifications')).data.items.find(item=>item.title==='External budget request submitted');assert(ownerNote);assert(ownerNote.actorName.includes('Outside Applicant'));assert(ownerNote.actorName.includes('unverified'));assert.equal(ownerNote.actorId,null);assert((await reviewer(root+'/notifications')).data.items.some(item=>item.href.endsWith(app.id)));assert.equal((await other(root+'/notifications')).data.items.length,0);
 assert.equal((await reviewer(root+'/budget-requests/summary')).data.externalApprovalCount,1);assert.equal((await head(root+'/budget-requests/summary')).data.externalApprovalCount,0);
 for(const bad of [{...application,submissionKey:randomUUID(),reviewerId:users[3].id},{...application,submissionKey:randomUUID(),website:'spam'},{...application,submissionKey:randomUUID(),neededBy:'2020-01-01'},{...application,submissionKey:randomUUID(),items:[{title:'Bad amount',amount:'0.00',reason:'This amount should not be accepted.'}]},{...application,submissionKey:randomUUID(),items:[{title:'Bad decimals',amount:'1.001',reason:'This amount should not be accepted.'}]},{...application,submissionKey:randomUUID(),items:Array(21).fill(application.items[0])}])assert.equal((await publicCall(token,'POST',bad)).code,400);
 assert.equal((await publicCall(token,'POST',{...application,submissionKey:randomUUID()},'https://wrong.example')).code,403);
 assert.equal((await head(endpoint+'/'+app.id,'POST',{decision:'APPROVED'})).code,403);
 // Owner reroutes pending external requests, and the former reviewer loses request and notification access.
 assert.equal((await owner(root+'/budget-approval-settings','PUT',{reviewerId:users[4].id,pastorId:users[2].id})).code,200);
 assert.equal((await publicCall(token)).code,410,'Old portal closes when reviewer changes');assert.equal((await reviewer(endpoint+'/'+app.id)).code,404);assert(!(await reviewer(root+'/notifications')).data.items.some(item=>item.href.endsWith(app.id)));
 assert.equal((await replacement(endpoint+'/'+app.id,'POST',{decision:'APPROVED'})).data.status,'PENDING_SECOND');assert.equal((await replacement(root+'/budget-requests/summary')).data.externalApprovalCount,0);assert.equal((await head(root+'/budget-requests/summary')).data.externalApprovalCount,1);
 assert.equal((await replacement(endpoint+'/'+app.id,'POST',{decision:'APPROVED'})).code,403);assert.equal((await head(endpoint+'/'+app.id,'POST',{decision:'APPROVED'})).data.status,'APPROVED');assert.equal((await head(endpoint+'/'+app.id,'POST',{decision:'APPROVED'})).code,409);
 const decisionEvents=(await owner(endpoint+'/'+app.id)).data.events;assert.equal(decisionEvents.filter(e=>e.action==='APPROVED').length,2);assert.equal(await db.expenseTracker.count({where:{organizationId:org.id}}),0,'Approval alone never creates an expense');
 const fresh=await replacement(endpoint,'POST',{currency:'USD'});assert.equal(fresh.code,201);const freshToken=new URL(fresh.data.url).pathname.split('/').pop();
 for(let i=0;i<3;i++)assert.equal((await publicCall(freshToken,'POST',{...application,submissionKey:randomUUID()})).code,201);
 assert.equal((await publicCall(freshToken,'POST',{...application,submissionKey:randomUUID()})).code,429);
 await db.externalBudgetLink.update({where:{id:fresh.data.id},data:{expiresAt:new Date(0)}});assert.equal((await publicCall(freshToken)).code,410);assert.equal((await publicCall(freshToken,'POST',{...application,submissionKey:randomUUID()})).code,410);
 const selfPortal=await replacement(endpoint,'POST',{currency:'GHS'});const selfToken=new URL(selfPortal.data.url).pathname.split('/').pop();
 assert.equal((await publicCall(selfToken,'POST',{...application,email:users[2].email,submissionKey:randomUUID()})).code,201);
 const selfApp=await db.externalBudgetApplication.findFirstOrThrow({where:{linkId:selfPortal.data.id}});assert.equal((await replacement(endpoint+'/'+selfApp.id,'POST',{decision:'APPROVED'})).code,200);
 assert.equal((await head(endpoint+'/'+selfApp.id,'POST',{decision:'APPROVED'})).code,403,'Final self-approval is forbidden');assert.equal((await head(endpoint+'/'+selfApp.id)).data.finalSelf,true);
 assert.equal((await owner(root+'/budget-approval-settings','PUT',{reviewerId:users[4].id,pastorId:users[0].id})).code,200);assert.equal((await owner(endpoint+'/'+selfApp.id,'POST',{decision:'APPROVED'})).data.status,'APPROVED');
 const revoked=await replacement(endpoint,'POST',{currency:'GHS'});const revokedToken=new URL(revoked.data.url).pathname.split('/').pop();assert.equal((await head(endpoint+'/links/'+revoked.data.id,'DELETE')).code,403);assert.equal((await owner(endpoint+'/links/'+revoked.data.id,'DELETE')).code,200);assert.equal((await publicCall(revokedToken,'POST',application)).code,410);
 console.log('PASS: reviewer-only seven-day links, hashed tokens, multi-item totals, no applicant accounts, private two-stage approvals and final self-approval denial, targeted actors, reassignment privacy, strict validation, origin checks, idempotency, throttling, expiry and early closure. No email sent.');
})().catch(error=>{console.error(error);process.exitCode=1}).finally(async()=>{await db.organization.deleteMany({where:{id:{in:orgs}}});await db.user.deleteMany({where:{id:{in:users.map(user=>user.id)}}});await db.$disconnect();});
