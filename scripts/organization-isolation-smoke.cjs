const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const bcrypt = require("bcryptjs");
const fs = require("node:fs");
const path = require("node:path");
const { PrismaClient } = require("../lib/generated/prisma");
const testDatabaseUrl = new URL(process.env.DATABASE_URL);
testDatabaseUrl.searchParams.set("connection_limit", "2");
testDatabaseUrl.searchParams.set("pool_timeout", "30");
const db = new PrismaClient({ datasources: { db: { url: testDatabaseUrl.toString() } } });
const users = [], orgs = [];
const password = randomUUID() + "Aa1!";
const base = process.argv[2] || "http://localhost:3000";
const remote = !base.includes("localhost") && !base.includes("127.0.0.1");
async function actor(user) {
    const jar = new Map();
    function capture(response) {
        for (const cookie of response.headers.getSetCookie()) {
            const pair = cookie.split(";")[0], split = pair.indexOf("=");
            jar.set(pair.slice(0, split), pair.slice(split + 1));
        }
    }
    const cookies = () => [...jar].map(([key, value]) => key + "=" + value).join("; ");
    async function request(path, method = "GET", body, retry = 0) {
        const response = await fetch(base + path, {
            method,
            redirect: "manual",
            headers: { Cookie: cookies(), "Content-Type": "application/json" },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        capture(response);
        const text = await response.text();
        let data;
        try {
            data = JSON.parse(text);
        }
        catch {
            data = { html: text };
        }
        if (response.status === 409 &&
            data.error?.message?.startsWith("This request changed while you were reviewing") &&
            retry < 3) {
            await new Promise((resolve) => setTimeout(resolve, 500));
            return request(path, method, body, retry + 1);
        }
        return {
            code: response.status,
            location: response.headers.get("location"),
            ...data,
        };
    }
    const csrf = await request("/api/auth/csrf");
    const login = await fetch(base + "/api/auth/callback/credentials", {
        method: "POST",
        redirect: "manual",
        headers: {
            Cookie: cookies(),
            "Content-Type": "application/x-www-form-urlencoded",
            "X-Auth-Return-Redirect": "1",
        },
        body: new URLSearchParams({
            csrfToken: csrf.csrfToken,
            email: user.email,
            password,
            callbackUrl: base,
        }),
    });
    capture(login);
    assert.equal((await request("/api/auth/session")).user.id, user.id);
    return request;
}
(async () => {
 const hashed=await bcrypt.hash(password,4);
 for(const name of ['Shared owner','Other owner']) { const email=randomUUID()+'@example.invalid'; users.push(await db.user.create({data:{name,email,username:randomUUID(),accounts:{create:{name,email,provider:'credentials',providerAccountId:email,password:hashed}}}})); }
 for(const name of ['Isolation A','Isolation B']) {const org=await db.organization.create({data:{name,industry:'CHURCH',members:{create:{userId:users[0].id,role:'OWNER'}}}});orgs.push(org.id);}
 const [owner,outside]=await Promise.all(users.map(actor));
 const a='/api/organizations/'+orgs[0],b='/api/organizations/'+orgs[1];
 assert.equal((await owner(a,'PUT',{id:orgs[1],name:'Only A changed'})).code,200);
 assert.equal((await db.organization.findUnique({where:{id:orgs[1]}})).name,'Isolation B');
 assert.equal((await owner(a)).data.name,'Only A changed');
 assert.equal((await owner(b)).data.name,'Isolation B');
 assert.equal((await owner(a+'/paid-report-settings','PUT',{reportMasterAccess:false,reportCashierAccess:false})).code,200);
 assert.equal((await db.organization.findUnique({where:{id:orgs[1]}})).reportMasterAccess,true);
 const request=await owner(a+'/budget-requests','POST',{title:'Only A request',description:'Private organization A purpose',amount:'25',currency:'GHS'});assert.equal(request.code,201);
 assert.equal((await owner(b+'/budget-requests/'+request.data.id)).code,404);
 assert.equal((await owner(b+'/budget-overview')).data.counts.total,0);
 assert.equal((await owner(a+'/budget-overview')).data.counts.total,1);
 assert.notEqual((await outside(a)).code,200);
 assert.notEqual((await outside(b,'PUT',{id:orgs[0],name:'Denied'})).code,200);
 console.log('PASS: shared-owner organization settings, URL-bound updates, report settings, budgets, overview and unauthorized access remain isolated.');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{await db.organization.deleteMany({where:{id:{in:orgs}}});await db.user.deleteMany({where:{id:{in:users.map(u=>u.id)}}});await db.$disconnect();});
