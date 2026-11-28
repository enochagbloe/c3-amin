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
(async()=>{
 const hashed=await bcrypt.hash(password,4);for(const name of ['Activity Owner','Activity Reviewer','Activity Head','Activity Requester','Unrelated Member','Joining Member']){const email=`activity-test-${randomUUID()}@example.invalid`;users.push(await db.user.create({data:{name,email,username:'act_'+randomUUID().slice(0,9),accounts:{create:{name,email,provider:'credentials',providerAccountId:email,password:hashed}}}}));}
 const org=await db.organization.create({data:{name:'Disposable organization activity test',industry:'CHURCH',members:{create:users.slice(0,5).map((user,i)=>({userId:user.id,role:i===0?'OWNER':'MEMBER'}))}}});orgs.push(org.id);const org2=await db.organization.create({data:{name:'Second isolated activity workspace',industry:'CHURCH',members:{create:{userId:users[0].id,role:'OWNER'}}}});orgs.push(org2.id);
 const [owner,reviewer,head,requester,other,guest]=await Promise.all(users.map(actor));
 const photo='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
 const profile=(await requester('/api/profile')).data;
 assert.equal((await requester('/api/profile','PATCH',{name:profile.name,phone:profile.phone||'',bio:profile.bio||'',image:photo})).code,200);
 assert.equal((await owner('/api/avatars/'+users[3].id)).code,200,'Shared organization avatars are available');
 assert.equal((await guest('/api/avatars/'+users[3].id)).code,404,'Unrelated accounts cannot view avatars');
 assert.equal((await fetch(base+'/api/avatars/'+users[3].id)).status,401);
 for(const image of ['https://example.com/photo.png','data:image/svg+xml;base64,PHN2Zz4=','data:image/png;base64,SGVsbG8=']) assert.equal((await requester('/api/profile','PATCH',{name:profile.name,phone:'',bio:'',image})).code,400);
 assert.equal((await requester('/api/profile','PATCH',{name:profile.name,phone:'',bio:'',image:null,userId:users[0].id})).code,400);
 assert.equal((await db.user.findUniqueOrThrow({where:{id:users[3].id}})).image,photo);
 assert.equal((await requester('/api/profile','PATCH',{name:profile.name,phone:'',bio:'',image:null})).code,200);
 assert.equal((await requester('/api/avatars/'+users[3].id)).code,404,'Removed photos fall back to initials');
const root=`/api/organizations/${org.id}`,notes=root+'/notifications',recents=root+'/recents',updates=root+'/updates';
 assert.equal((await owner(root+'/budget-approval-settings','PUT',{reviewerId:users[1].id,pastorId:users[2].id})).code,200);
 const personPath=root+'/people/'+users[3].id;
 assert.equal((await owner(personPath)).data.email,users[3].email);
 assert.equal((await other(personPath)).data.email,null,'Other members cannot see contact details');
 assert.equal((await requester(personPath)).data.email,users[3].email);
 assert.equal((await guest(personPath)).code,403,'Outsiders cannot open organization profiles');
 assert.equal((await owner(root+'/people/'+users[5].id)).code,404,'Target must belong to this organization');
 const request=(await requester(root+'/budget-requests','POST',{title:'Private activity request',description:'Only requester, owner and assigned approvers may read this.',amount:'35.00',currency:'GHS'})).data;
 assert.equal((await reviewer(root+'/budget-requests/summary')).data.approvalCount,1);
 assert.equal((await head(root+'/budget-requests/summary')).data.approvalCount,0,'Final approver waits for first review');
 assert.equal((await other(root+'/budget-requests/summary')).data.approvalCount,0);
 const ownerRows=(await owner(notes)).data.items;const notice=ownerRows.find(item=>item.requestId===request.id);assert(notice,'New budget requests notify the owner even when someone else reviews');assert.equal(notice.actorName,users[3].name);assert.equal(notice.actorId,users[3].id);
 assert((await reviewer(notes)).data.items.some(item=>item.requestId===request.id));assert.equal((await other(notes)).data.items.length,0);
 await other(notes,'PATCH',{id:notice.id});assert.equal((await db.budgetNotification.findUniqueOrThrow({where:{id:notice.id}})).readAt,null);
 const path=`/org/${org.id}/budget-requests/${request.id}`;assert.equal((await reviewer(recents,'POST',{path})).code,200);assert.equal((await other(recents,'POST',{path})).code,404);assert.equal((await other(recents)).data.some(row=>row.title===request.title),false);
 assert.equal((await owner(recents,'POST',{path:`/org/${org2.id}/dashboard`})).code,403);assert.equal((await other(recents,'POST',{path:`/org/${org.id}/expenses`})).code,403);
 assert.equal((await other(recents,'POST',{path:`/org/${org.id}/__proto__`})).code,404);
 assert.equal((await other(recents,'POST',{path:`/org/${org.id}/dashboard`})).code,200);
 await owner(root+'/budget-approval-settings','PUT',{reviewerId:users[0].id,pastorId:users[2].id});assert.equal((await reviewer(recents)).data.some(row=>row.path===path),false);assert.equal((await reviewer(notes)).data.items.some(row=>row.requestId===request.id),false,'Reassignment revokes old request notification visibility');
 const feed=(await other(updates)).data;assert(feed.cards.length>0);const updateId=feed.cards[0].id;assert.equal((await other(updates,'POST',{updateId})).code,200);assert((await other(updates)).data.read.includes(updateId));assert.equal((await owner(updates)).data.read.includes(updateId),false,'Read state is per member');
 assert.equal((await owner(updates,'POST',{updateId})).code,200);assert.equal((await owner(`/api/organizations/${org2.id}/updates`)).data.read.includes(updateId),false,'Read state is per organization');assert.equal((await other(`/api/organizations/${org2.id}/updates`)).code,403);assert.equal((await other(updates,'POST',{updateId,userId:users[0].id})).code,400);
 const invite=await owner(root+'/invitations','POST',{email:users[5].email,delivery:'link'});assert.equal(invite.code,201);assert((await owner(notes)).data.items.some(row=>row.title==='Invitation link created'&&row.actorName===users[0].name));assert.equal((await other(notes)).data.items.length,0);
 const token=new URL(invite.data.invitationUrl).pathname.split('/').pop();assert.equal((await guest('/api/invitations/'+token,'POST')).code,200);assert((await owner(notes)).data.items.some(row=>row.title==='Member joined the organization'&&row.actorName===users[5].name&&row.href===`/org/${org.id}/people/${users[5].id}`));assert.equal((await owner(root+'/invitations')).data.find(row=>row.id===invite.data.id).acceptedById,users[5].id);assert.equal((await other(notes)).data.items.length,0);
 const guestMember=await db.organizationMember.findUniqueOrThrow({where:{userId_organizationId:{userId:users[5].id,organizationId:org.id}}});assert.equal((await owner(root+'/members/'+guestMember.id,'PUT',{role:'VIEWER'})).code,200);assert((await guest(notes)).data.items.some(row=>row.title==='Member role changed'&&row.actorName===users[0].name));
 const expired=await owner(root+'/invitations','POST',{email:`expired-${randomUUID()}@example.invalid`,delivery:'link'});await db.organizationInvitation.update({where:{id:expired.data.id},data:{expiresAt:new Date(0)}});assert((await owner(notes)).data.items.some(row=>row.title==='Invitation expired'&&row.actorName==='System'));const count=await db.budgetNotification.count({where:{organizationId:org.id,title:'Invitation expired'}});await owner(notes);assert.equal(await db.budgetNotification.count({where:{organizationId:org.id,title:'Invitation expired'}}),count,'Expiry must notify once');
 const revoked=await owner(root+'/invitations','POST',{email:`revoked-${randomUUID()}@example.invalid`,delivery:'link'});assert.equal((await owner(root+'/invitations/'+revoked.data.id,'DELETE')).code,200);assert((await owner(notes)).data.items.some(row=>row.title==='Invitation revoked'&&row.actorName===users[0].name));
 await db.organizationMember.update({where:{userId_organizationId:{userId:users[0].id,organizationId:org.id}},data:{role:'MEMBER'}});const downgraded=await owner(notes);assert.equal(downgraded.code,200);assert(!downgraded.data.items.some(row=>row.title.startsWith('Invitation')||row.title==='Member joined the organization'),'Former owners cannot read owner-only team activity');
 console.log('PASS: organization profiles and contact privacy, accepted-invitation profile links, profile photo updates, avatar privacy, invalid upload denial, approval attention counts, owner notification on requests, real actors, targeted invitations and joins, owner-only team activity, read ownership, permission-filtered Recents, revoked access and organization/member-isolated release progress. No email sent.');
})().catch(error=>{console.error(error);process.exitCode=1}).finally(async()=>{await db.organization.deleteMany({where:{id:{in:orgs}}});await db.user.deleteMany({where:{id:{in:users.map(user=>user.id)}}});await db.$disconnect();});
