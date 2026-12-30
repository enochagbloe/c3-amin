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
    for (const name of ['Overview Owner', 'Member A', 'Member B', 'Master', 'Cashier', 'Unassigned Admin', 'Other Owner']) {
        const email = `owner-overview-${randomUUID()}@example.invalid`;
        users.push(await db.user.create({ data: { name, email, username: 'overview_' + randomUUID(), accounts: { create: { name, email, provider: 'credentials', providerAccountId: email, password: hashed } } } }));
    }
    const org = await db.organization.create({ data: { name: 'Disposable Owner Budget Overview', industry: 'CHURCH', budgetReviewerId: users[3].id, budgetCashOfficerId: users[4].id, members: { create: users.slice(0, 6).map((u, i) => ({ userId: u.id, role: i === 0 ? 'OWNER' : i === 5 ? 'ADMIN' : 'MEMBER' })) } } });
    orgs.push(org.id);
    const otherOrg = await db.organization.create({ data: { name: 'Other overview church', industry: 'CHURCH', members: { create: { userId: users[6].id, role: 'OWNER' } } } });
    orgs.push(otherOrg.id);
    const [owner, a, b, master, cash, admin, outside] = await Promise.all(users.map(actor)), root = `/api/organizations/${org.id}`, endpoint = root + '/budget-overview';
    const now = new Date();
    async function seed(index, status, cashStatus, amount, currency = 'GHS') { return db.budgetRequest.create({ data: { organizationId: org.id, requesterId: users[index].id, mainApproverId: users[3].id, approvalStages: 1, title: `${users[index].name} ${status} ${cashStatus}`, description: 'Original church expense purpose.', amount, currency, status, cashStatus, handedOverAt: ['AWAITING_RECEIPT', 'RECEIVED'].includes(cashStatus) ? now : null, receiptConfirmedAt: cashStatus === 'RECEIVED' ? now : null } }); }
    await seed(1, 'PENDING_MAIN', 'NOT_RELEASED', '100.10');
    await seed(2, 'PENDING_SECOND', 'NOT_RELEASED', '20.20');
    await seed(2, 'APPROVED', 'NOT_RELEASED', '300.30');
    await seed(1, 'REJECTED', 'NOT_RELEASED', '40.40');
    await seed(2, 'APPROVED', 'WITH_REVIEWER', '50.50');
    await seed(1, 'APPROVED', 'AWAITING_RECEIPT', '60.60');
    const received = await seed(2, 'APPROVED', 'RECEIVED', '70.70', 'USD');
    await db.expenseTracker.create({ data: { budgetRequestId: received.id, organizationId: org.id, author: users[0].id, name: 'Receipt-confirmed expense', amount: 70.7, currency: 'USD', date: now, status: 'approved' } });
    const link = await db.externalBudgetLink.create({ data: { organizationId: org.id, createdById: users[3].id, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 86400000) } });
    for (const [status, cashStatus, amount, currency] of [['PENDING_MAIN', 'NOT_RELEASED', '10', 'GHS'], ['REJECTED', 'NOT_RELEASED', '8', 'USD'], ['APPROVED', 'NOT_RELEASED', '9', 'GHS'], ['APPROVED', 'AWAITING_RECEIPT', '5', 'GHS']])
        await db.externalBudgetApplication.create({ data: { organizationId: org.id, linkId: link.id, submissionKey: randomUUID(), name: 'External ' + status, department: 'Outreach ' + amount, email: randomUUID() + '@example.invalid', neededBy: now, items: [{ title: 'Supplies', amount, reason: 'Outreach purpose' }], amount, currency, status, cashStatus, reviewerId: users[3].id, approvalStages: 1, handedOverAt: cashStatus === 'AWAITING_RECEIPT' ? now : null } });
    for (const user of [a, b, master, cash, admin, outside])
        assert.equal((await user(endpoint)).code, 403);
    assert.equal((await fetch(base + endpoint)).status, 401);
    const report = (await owner(endpoint)).data;
    assert.deepEqual(report.counts, { total: 11, pending: 3, approved: 6, rejected: 2, paid: 3 });
    assert.equal(report.approvedUnpaid, 3);
    assert.equal(report.receiptPending, 2);
    assert.equal(report.receiptConfirmed, 1);
    assert.equal(report.ledgerEntries, 1);
    assert.deepEqual(report.totals.pending, [{ currency: 'GHS', amount: '130.30' }]);
    assert.deepEqual(report.totals.approved, [{ currency: 'GHS', amount: '425.40' }, { currency: 'USD', amount: '70.70' }]);
    assert.deepEqual(report.totals.paid, [{ currency: 'GHS', amount: '65.60' }, { currency: 'USD', amount: '70.70' }]);
    assert.equal(report.rows.length, 11);
    assert(report.rows.some(r => r.name === 'Member A') && report.rows.some(r => r.name === 'Member B') && report.rows.some(r => r.kind === 'external'));
    assert(!JSON.stringify(report).includes('paymentReference'));
    for (const [status, total] of [['PENDING', 3], ['APPROVED', 6], ['REJECTED', 2], ['PAID', 3]]) {
        const filtered = (await owner(endpoint + '?status=' + status)).data;
        assert.equal(filtered.total, total);
        assert.equal(filtered.rows.length, total);
    }
    assert.equal((await owner(endpoint + '?status=invalid')).code, 400);
    assert.equal((await owner(endpoint + '?page=-1')).code, 400);
    const elsewhere = (await outside(`/api/organizations/${otherOrg.id}/budget-overview`)).data;
    assert.equal(elsewhere.counts.total, 0);
    assert(!JSON.stringify(elsewhere).includes('Member A'));
    const create = await a(root + '/budget-requests', 'POST', { title: 'New request from another member', description: 'New request must reach owner overview.', currency: 'GHS', items: [{ title: 'Supplies', description: 'Supplies for church outreach', amount: '1.25' }, { title: 'Transport', description: 'Transport for outreach team', amount: '2.50' }] });
    assert.equal(create.code, 201);
    let latest = (await owner(endpoint)).data;
    assert.equal(latest.counts.pending, 4);
    assert(latest.rows.some(r => r.id === create.data.id));
    await master(root + '/budget-requests/' + create.data.id + '/decision', 'POST', { decision: 'APPROVED', revision: 1 });
    latest = (await owner(endpoint)).data;
    assert.equal(latest.counts.approved, 7);
    assert.equal(latest.counts.pending, 3);
    assert.equal(latest.ledgerEntries, 1, 'Approval must never be counted as a paid ledger entry');
    const rejected = await a(root + '/budget-requests', 'POST', { title: 'New rejected request', description: 'Shows live rejected activity to the owner.', amount: '4.25', currency: 'GHS' });
    await master(root + '/budget-requests/' + rejected.data.id + '/decision', 'POST', { decision: 'REJECTED', comment: 'Revise this budget', revision: 1 });
    latest = (await owner(endpoint + '?status=REJECTED')).data;
    assert.equal(latest.total, 3);
    assert(latest.rows.some(r => r.id === rejected.data.id));
    console.log('PASS: owner sees all organization member/external budgets without owning the requests; pending/approved/rejected/paid counts and currency totals, paid versus ledger separation, live activity, filters, and membership/owner-only privacy.');
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => { await db.organization.deleteMany({ where: { id: { in: orgs } } }); await db.user.deleteMany({ where: { id: { in: users.map(u => u.id) } } }); await db.$disconnect(); });
