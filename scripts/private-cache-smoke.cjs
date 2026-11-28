const assert=require('node:assert/strict');
const fs=require('node:fs');const ts=require('typescript');const Module=require('node:module');const path=require('node:path');
const file=path.resolve('lib/client/private-cache.ts');const compiled=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const instance=new Module(file,module);instance._compile(compiled,file);const cache=instance.exports;
(async()=>{
 cache.setPrivateCacheScope('owner:org1:OWNER');let calls=0;const loader=async()=>{calls++;await new Promise(resolve=>setTimeout(resolve,5));return {count:calls};};
 const [a,b]=await Promise.all([cache.readPrivateCache('/summary',loader),cache.readPrivateCache('/summary',loader)]);assert.equal(calls,1);assert.deepEqual(a,b);await cache.readPrivateCache('/summary',loader);assert.equal(calls,1,'Fresh reads reuse data');
 await cache.readPrivateCache('/summary',loader,true);assert.equal(calls,2,'Explicit refresh bypasses TTL');
 cache.clearPrivateCache();assert.equal(cache.peekPrivateCache('/summary'),null);await cache.readPrivateCache('/summary',loader);assert.equal(calls,3);
 cache.setPrivateCacheScope('member:org1:MEMBER');assert.equal(cache.peekPrivateCache('/summary'),null);await cache.readPrivateCache('/summary',loader);assert.equal(calls,4,'Accounts and roles are isolated');
 cache.setPrivateCacheScope('member:org2:MEMBER');assert.equal(cache.peekPrivateCache('/summary'),null);
 let resolve;const slow=cache.readPrivateCache('/private',()=>new Promise(done=>{resolve=done}));cache.setPrivateCacheScope('other:org2:MEMBER');resolve({secret:true});await assert.rejects(slow,{name:'AbortError'});assert.equal(cache.peekPrivateCache('/private'),null,'Late responses cannot enter another account cache');
 let failures=0;await assert.rejects(cache.readPrivateCache('/failure',async()=>{failures++;throw new Error('Denied')}));await cache.readPrivateCache('/failure',async()=>{failures++;return 'ok'});assert.equal(failures,2,'Denied and failed responses are not cached');
 console.log('PASS: cached reads, in-flight deduplication, forced refresh, mutation invalidation, account/organization/role isolation, late response rejection and uncached errors.');
})().catch(error=>{console.error(error);process.exitCode=1});
