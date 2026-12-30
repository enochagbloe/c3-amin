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
    const hashed = await bcrypt.hash(password, 4);
    for (const name of ['List Owner', 'Master Approver', 'Final Approver', 'Cashier', 'Requester', 'Other Member', 'Outside Owner']) {
        const email = `budget-lists-${randomUUID()}@example.invalid`;
        users.push(await db.user.create({ data: { name, email, username: 'list_' + randomUUID(), accounts: { create: { name, email, provider: 'credentials', providerAccountId: email, password: hashed } } } }));
    }
    const org = await db.organization.create({ data: { name: 'Disposable Budget List Test', industry: 'CHURCH', approvalStages: 1, budgetReviewerId: users[1].id, budgetCashOfficerId: users[3].id, members: { create: users.slice(0, 6).map((u, i) => ({ userId: u.id, role: i === 0 ? 'OWNER' : 'MEMBER' })) } } });
    orgs.push(org.id);
    const otherOrg = await db.organization.create({ data: { name: 'Other list church', industry: 'CHURCH', members: { create: { userId: users[6].id, role: 'OWNER' } } } });
    orgs.push(otherOrg.id);
    const [owner, master, head, cash, requester, other, outside] = await Promise.all(users.map(actor)), root = `/api/organizations/${org.id}`, endpoint = root + '/budget-requests';
    const items = [{ title: 'Food packs', description: 'Meals for the youth outreach', amount: '80.10' }, { title: 'Transport', description: 'Bus transport for volunteers', amount: '19.90' }], body = { title: 'Weekly outreach list', description: 'Full list for our church outreach programme.', currency: 'GHS', items };
    async function create(extra = {}) { const r = await requester(endpoint, 'POST', { ...body, ...extra }); assert.equal(r.code, 201, JSON.stringify(r)); return r.data; }
    for (const bad of [{ items: [] }, { items: [...items, { ...items[0], amount: '-1' }] }, { amount: '999.00' }, { items: Array.from({ length: 51 }, () => items[0]) }, { items: [{ ...items[0], amount: '999999999999.99' }, items[0]] }])
        assert.equal((await requester(endpoint, 'POST', { ...body, ...bad })).code, 400);
    const tiny = await create({ title: 'Exact cents', items: [{ ...items[0], amount: '0.10' }, { ...items[1], amount: '0.20' }] });
    assert.equal(tiny.amount, '0.3');
    const first = await create();
    assert.equal(first.amount, '100');
    assert.equal(first.items.length, 2);
    assert.equal(new Set(first.items.map(i => i.id)).size, 2);
    assert.equal(first.revision, 1);
    assert.equal(await db.budgetRequestRevision.count({ where: { requestId: first.id } }), 1);
    assert.equal((await requester(endpoint + '/' + first.id)).data.canEdit, true);
    assert.equal((await owner(endpoint + '/' + first.id)).data.canEdit, false);
    assert.equal((await other(endpoint + '/' + first.id)).code, 404);
    const editBody = { ...body, revision: 1, items: [{ ...first.items[0], amount: '85.00' }, { title: 'Equipment hire', description: 'Sound equipment for the outreach', amount: '25.00' }] };
    for (const user of [owner, master, cash, other])
        assert.equal((await user(endpoint + '/' + first.id, 'PATCH', editBody)).code, 404);
    assert.equal((await outside(endpoint + '/' + first.id, 'PATCH', editBody)).code, 403);
    assert.equal((await master(endpoint + '/' + first.id + '/decision', 'POST', { decision: 'APPROVED', revision: 1 })).data.status, 'APPROVED');
    const edited = await requester(endpoint + '/' + first.id, 'PATCH', editBody);
    assert.equal(edited.code, 200, JSON.stringify(edited));
    assert.equal(edited.data.revision, 2);
    assert.equal(edited.data.amount, '110');
    assert.equal(edited.data.status, 'PENDING_MAIN');
    assert.equal(edited.data.items[0].id, first.items[0].id);
    assert.equal(edited.data.items.length, 2);
    assert(edited.data.events.some(e => e.action === 'EDITED' && e.actorId === users[4].id));
    const original = await db.budgetRequestRevision.findUniqueOrThrow({ where: { requestId_revision: { requestId: first.id, revision: 1 } } });
    assert.equal(original.snapshot.amount, '100.00');
    assert.equal(original.snapshot.items[1].title, 'Transport');
    assert.equal(await db.budgetRequestRevision.count({ where: { requestId: first.id } }), 2);
    assert.equal((await requester(endpoint + '/' + first.id, 'PATCH', editBody)).code, 409);
    assert.equal((await master(endpoint + '/' + first.id + '/decision', 'POST', { decision: 'APPROVED', revision: 1 })).code, 409);
    assert.equal((await master(endpoint + '/' + first.id + '/decision', 'POST', { decision: 'APPROVED' })).code, 409);
    assert.equal((await master(endpoint + '/' + first.id + '/decision', 'POST', { decision: 'APPROVED', revision: 2 })).data.status, 'APPROVED');
    const selected = await cash(root + '/cash-flow', 'POST', { items: [{ kind: 'member', id: first.id }] });
    assert.equal(selected.code, 201, JSON.stringify(selected));
    const ticket = (await cash(root + '/cash-flow/batches/' + selected.data.id)).data;
    assert.equal(ticket.items[0].approvalEvidence.revision, 2);
    assert.equal(ticket.items[0].approvalEvidence.items.length, 2);
    assert.equal(ticket.items[0].approvalEvidence.approvals.length, 1);
    assert.equal((await requester(endpoint + '/' + first.id)).data.canEdit, false);
    assert.equal((await requester(endpoint + '/' + first.id, 'PATCH', { ...editBody, revision: 2 })).code, 409);
    assert.equal((await cash(root + '/cash-flow/batches/' + selected.data.id, 'POST', { reference: 'LIST-BANK-001' })).code, 200);
    assert.equal((await requester(endpoint + '/' + first.id, 'PATCH', { ...editBody, revision: 2 })).code, 409);
    const report = { pcv: 'LIST-001', code: 'OUTREACH', comments: 'Paid list', allocations: { CHURCH_GENERAL: '85.00', DREAM_OFFERING: '25.00', OFFERING_BEFORE_BANK: '0', BANK_CHEQUE_DEPOSIT: '0', MOMO_EXPRESSPAY: '0' } };
    assert.equal((await cash(endpoint + '/' + first.id + '/cash', 'POST', { action: 'HAND_OVER', report })).code, 200);
    assert.equal(await db.expenseTracker.count({ where: { organizationId: org.id } }), 0);
    const day = new Date().toISOString().slice(0, 10), paid = (await owner(root + '/paid-expenses?' + new URLSearchParams({ from: day, to: day, currency: 'GHS' }))).data;
    assert.equal(paid.rows.length, 1);
    assert(paid.rows[0].purpose.includes('Food packs'));
    assert(paid.rows[0].purpose.includes('Equipment hire'));
    assert.equal(paid.rows[0].details.allocations.DREAM_OFFERING, '25.00');
    assert.equal((await requester(endpoint + '/' + first.id + '/cash', 'POST', { action: 'CONFIRM_RECEIPT' })).code, 200);
    assert.equal(await db.expenseTracker.count({ where: { organizationId: org.id } }), 1);
    const rejected = await create({ title: 'Request to revise after rejection' });
    assert.equal((await master(endpoint + '/' + rejected.id + '/decision', 'POST', { decision: 'REJECTED', comment: 'Please revise the list', revision: 1 })).data.status, 'REJECTED');
    assert.equal((await requester(endpoint + '/' + rejected.id, 'PATCH', { ...body, revision: 1 })).data.status, 'PENDING_MAIN');
    assert.equal((await owner(root + '/budget-approval-settings', 'PUT', { reviewerId: users[1].id, pastorId: users[2].id, cashOfficerId: users[3].id, twoStageApproval: true })).code, 200);
    const partial = await create({ title: 'Two-stage list editing' });
    assert.equal((await master(endpoint + '/' + partial.id + '/decision', 'POST', { decision: 'APPROVED', revision: 1 })).data.status, 'PENDING_SECOND');
    const revised = await requester(endpoint + '/' + partial.id, 'PATCH', { ...body, revision: 1, items: [{ ...items[0], amount: '90.00' }, items[1]] });
    assert.equal(revised.code, 200);
    assert.equal(revised.data.status, 'PENDING_MAIN');
    assert.equal((await head(endpoint + '/' + partial.id + '/decision', 'POST', { decision: 'APPROVED', revision: 1 })).code, 409);
    assert.equal((await head(endpoint + '/' + partial.id + '/decision', 'POST', { decision: 'APPROVED', revision: 2 })).code, 403);
    await master(endpoint + '/' + partial.id + '/decision', 'POST', { decision: 'APPROVED', revision: 2 });
    assert.equal((await head(endpoint + '/' + partial.id + '/decision', 'POST', { decision: 'APPROVED', revision: 2 })).data.status, 'APPROVED');
    const nextSheet = await cash(root + '/cash-flow', 'POST', { items: [{ kind: 'member', id: partial.id }] });
    assert.equal(nextSheet.code, 201);
    const proof = (await cash(root + '/cash-flow/batches/' + nextSheet.data.id)).data.items[0].approvalEvidence;
    assert.equal(proof.revision, 2);
    assert.equal(proof.approvals.length, 2);
    const race = await create({ title: 'Concurrent edits' });
    const edits = await Promise.all([requester(endpoint + '/' + race.id, 'PATCH', { ...body, revision: 1, title: 'First racing revision' }), requester(endpoint + '/' + race.id, 'PATCH', { ...body, revision: 1, title: 'Second racing revision' })]);
    assert.equal(edits.filter(r => r.code === 200).length, 1);
    assert(edits.every(r => [200, 409].includes(r.code)));
    assert.equal((await db.budgetRequest.findUniqueOrThrow({ where: { id: race.id } })).revision, 2);
    await owner(root + '/budget-approval-settings', 'PUT', { reviewerId: users[1].id, pastorId: null, cashOfficerId: users[3].id, twoStageApproval: false });
    const approvalRace = await create({ title: 'Approval versus edit' });
    await Promise.all([master(endpoint + '/' + approvalRace.id + '/decision', 'POST', { decision: 'APPROVED', revision: 1 }), requester(endpoint + '/' + approvalRace.id, 'PATCH', { ...body, revision: 1, title: 'Changed during approval' })]);
    const raced = await db.budgetRequest.findUniqueOrThrow({ where: { id: approvalRace.id } });
    assert(raced.status === 'APPROVED' ? raced.revision === 1 : raced.revision === 2 && raced.status === 'PENDING_MAIN');
    const bankRace = await create({ title: 'Bank sheet versus edit' });
    await master(endpoint + '/' + bankRace.id + '/decision', 'POST', { decision: 'APPROVED', revision: 1 });
    const conflict = await Promise.all([cash(root + '/cash-flow', 'POST', { items: [{ kind: 'member', id: bankRace.id }] }), requester(endpoint + '/' + bankRace.id, 'PATCH', { ...body, revision: 1, title: 'Changed before bank sheet' })]);
    assert.equal(conflict.filter(r => [200, 201].includes(r.code)).length, 1);
    const bankState = await db.budgetRequest.findUniqueOrThrow({ where: { id: bankRace.id }, include: { payoutItem: true } });
    assert(bankState.payoutItem ? bankState.revision === 1 && bankState.status === 'APPROVED' : bankState.revision === 2 && bankState.status === 'PENDING_MAIN');
    console.log('PASS: full item lists and exact totals, validation, private requester-only editing, immutable revision snapshots, fresh approvals, stale-review denial, rejected/two-stage resubmission, payout/payment locks, current bank evidence, funding splits, paid report purposes and concurrent edit/approval/bank safety. No real email sent.');
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => { await db.organization.deleteMany({ where: { id: { in: orgs } } }); await db.user.deleteMany({ where: { id: { in: users.map(u => u.id) } } }); await db.$disconnect(); });
