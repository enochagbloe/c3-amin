const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const bcrypt = require("bcryptjs");
const fs = require("node:fs");
const path = require("node:path");
const { PrismaClient } = require("../lib/generated/prisma");
const db = new PrismaClient();
const users = [],
  orgs = [];
const password = randomUUID() + "Aa1!";
const base = process.argv[2] || "http://localhost:3000";
const remote = !base.includes("localhost") && !base.includes("127.0.0.1");
async function actor(user) {
  const jar = new Map();
  function capture(response) {
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(";")[0],
        split = pair.indexOf("=");
      jar.set(pair.slice(0, split), pair.slice(split + 1));
    }
  }
  const cookies = () =>
    [...jar].map(([key, value]) => key + "=" + value).join("; ");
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
    } catch {
      data = { html: text };
    }
    if (
      response.status === 409 &&
      data.error?.message?.startsWith(
        "This request changed while you were reviewing",
      ) &&
      retry < 3
    ) {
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
  for (const name of [
    "Cash Test Owner",
    "Master Approver",
    "Second Approver",
    "Cash Officer",
    "Budget Requester",
    "Unrelated Member",
    "Replacement Cash Officer",
  ]) {
    const email = `cash-role-${randomUUID()}@example.invalid`;
    users.push(
      await db.user.create({
        data: {
          name,
          email,
          username: "cash_" + randomUUID().slice(0, 8),
          accounts: {
            create: {
              name,
              email,
              provider: "credentials",
              providerAccountId: email,
              password: hashed,
            },
          },
        },
      }),
    );
  }
  const org = await db.organization.create({
    data: {
      name: "Disposable cash processing organization",
      industry: "CHURCH",
      members: {
        create: users.map((user, i) => ({
          userId: user.id,
          role: i === 0 ? "OWNER" : i === 5 ? "ADMIN" : "MEMBER",
        })),
      },
    },
  });
  orgs.push(org.id);
  const [owner, master, head, officer, requester, stranger, replacement] =
    await Promise.all(users.map(actor));
  const root = `/api/organizations/${org.id}`,
    settings = root + "/budget-approval-settings",
    requests = root + "/budget-requests",
    cash = root + "/cash-flow";
  const configure = (body) => owner(settings, "PUT", body);
  assert.equal(
    (
      await configure({
        reviewerId: users[1].id,
        pastorId: null,
        cashOfficerId: users[3].id,
        twoStageApproval: false,
      })
    ).code,
    200,
  );
  assert.equal(
    (
      await configure({
        reviewerId: users[1].id,
        pastorId: null,
        cashOfficerId: users[1].id,
        twoStageApproval: false,
      })
    ).code,
    400,
  );
  assert.equal(
    (await officer(settings, "PUT", { reviewerId: users[3].id })).code,
    403,
  );
  const create = async (
    user,
    title = "Private cash request",
    currency = "GHS",
  ) => {
    const result = await user(requests, "POST", {
      title,
      description: "Budget for the church outreach transport and supplies.",
      amount: "125.50",
      currency,
    });
    assert.equal(result.code, 201);
    return result.data;
  };
  const first = await create(requester);
  assert.equal(first.approvalStages, 1);
  assert.equal(first.secondApproverId, null);
  assert.equal(
    (await officer(requests + "/" + first.id)).code,
    404,
    "Cash officer cannot see unapproved requests",
  );
  assert.equal(
    (
      await master(requests + "/" + first.id + "/decision", "POST", {
        decision: "APPROVED",
      })
    ).data.status,
    "APPROVED",
  );
  assert.equal(
    (
      await master(requests + "/" + first.id + "/decision", "POST", {
        decision: "APPROVED",
      })
    ).code,
    409,
  );
  const second = await create(owner, "A different recipient", "USD");
  await master(requests + "/" + second.id + "/decision", "POST", {
    decision: "APPROVED",
  });
  const own = await create(master, "Self approval forbidden");
  assert.equal(
    (
      await master(requests + "/" + own.id + "/decision", "POST", {
        decision: "APPROVED",
      })
    ).code,
    403,
  );
  for (const user of [owner, master, head, stranger]) {
    assert.equal(
      (await user(cash)).code,
      403,
      "Owner and approval roles have no cash-workspace bypass",
    );
    assert.equal(
      (await user(cash, "POST", { items: [{ kind: "member", id: first.id }] }))
        .code,
      403,
    );
  }
  assert.equal(
    (await officer(cash, "POST", { items: [{ kind: "member", id: own.id }] }))
      .code,
    409,
    "No unapproved budget can go on a bank ticket",
  );
  assert.equal(
    (
      await officer(cash, "POST", {
        items: [{ kind: "member", id: first.id, amount: "99999" }],
      })
    ).code,
    400,
  );
  const created = await officer(cash, "POST", {
    items: [
      { kind: "member", id: first.id },
      { kind: "member", id: second.id },
    ],
  });
  assert.equal(created.code, 201);
  const batchId = created.data.id,
    batchUrl = cash + "/batches/" + batchId;
  const ticket = (await officer(batchUrl)).data;
  assert.equal(ticket.items.length, 2);
  assert(
    ticket.items.every(
      (item) =>
        item.amount === "125.5" && item.approvalEvidence.approvals.length === 1,
    ),
  );
  assert.deepEqual(
    [...new Set(ticket.items.map((item) => item.currency))].sort(),
    ["GHS", "USD"],
  );
  assert(ticket.items.some((item) => item.recipientName === users[4].name));
  for (const user of [owner, master, stranger])
    assert.equal((await user(batchUrl)).code, 403);
  assert.equal(
    (await owner(`/org/${org.id}/cash-flow/batches/${batchId}`)).code,
    404,
    "Print page also denies the unassigned owner",
  );
  assert.equal((await fetch(base + batchUrl)).status, 401);
  assert.equal(
    (await officer(cash, "POST", { items: [{ kind: "member", id: first.id }] }))
      .code,
    409,
  );
  assert.equal(
    (await officer(batchUrl, "POST", { reference: "BANK-TEST-ONE" })).code,
    200,
  );
  assert.equal(
    (await officer(batchUrl, "POST", { reference: "BANK-TEST-TWO" })).code,
    409,
  );
  assert.equal(
    await db.expenseTracker.count({ where: { organizationId: org.id } }),
    0,
  );
  const firstCash = requests + "/" + first.id + "/cash";
  assert.equal(
    (await master(firstCash, "POST", { action: "HAND_OVER" })).code,
    403,
  );
  assert.equal(
    (await officer(firstCash, "POST", { action: "CONFIRM_RECEIPT" })).code,
    403,
  );
  assert.equal(
    (await requester(firstCash, "POST", { action: "CONFIRM_RECEIPT" })).code,
    409,
    "No receipt before handover",
  );
  assert.equal(
    (await officer(firstCash, "POST", { action: "HAND_OVER" })).code,
    200,
  );
  assert.equal(
    (await stranger(firstCash, "POST", { action: "CONFIRM_RECEIPT" })).code,
    404,
  );
  const concurrent = await Promise.all([
    requester(firstCash, "POST", { action: "CONFIRM_RECEIPT" }),
    requester(firstCash, "POST", { action: "CONFIRM_RECEIPT" }),
  ]);
  assert(concurrent.some((result) => result.code === 200));
  assert(concurrent.every((result) => [200, 409].includes(result.code)));
  assert.equal(
    (await requester(firstCash, "POST", { action: "CONFIRM_RECEIPT" })).code,
    200,
  );
  const expense = await db.expenseTracker.findUniqueOrThrow({
    where: { budgetRequestId: first.id },
  });
  assert.equal(expense.currency, "GHS");
  assert.equal(expense.amount, 125.5);
  assert.equal(expense.author, users[0].id);
  assert.equal(
    (await requester(requests + "/" + first.id)).data.paymentReference,
    null,
  );
  assert.equal(
    (await officer(requests + "/" + first.id)).data.paymentReference,
    "BANK-TEST-ONE",
  );
  assert(
    !(await master(requests + "/" + first.id)).data.events.some(
      (event) => event.comment === "BANK-TEST-ONE",
    ),
  );
  assert(
    (await officer(root + "/notifications")).data.items.some(
      (item) => item.title === "Bank payout sheet created",
    ),
  );
  assert.equal(
    (
      await configure({
        reviewerId: users[1].id,
        pastorId: null,
        cashOfficerId: users[6].id,
        twoStageApproval: false,
      })
    ).code,
    200,
  );
  assert.equal((await officer(batchUrl)).code, 403);
  assert.equal((await officer(cash)).code, 403);
  assert(
    !(await officer(root + "/notifications")).data.items.some(
      (item) => item.title === "Bank payout sheet created",
    ),
    "Reassignment removes old officer notifications",
  );
  assert.equal((await replacement(batchUrl)).code, 200);
  assert.equal(
    (
      await officer(requests + "/" + second.id + "/cash", "POST", {
        action: "HAND_OVER",
      })
    ).code,
    404,
  );
  assert.equal(
    (
      await replacement(requests + "/" + second.id + "/cash", "POST", {
        action: "HAND_OVER",
      })
    ).code,
    200,
  );
  assert.equal(
    (
      await owner(requests + "/" + second.id + "/cash", "POST", {
        action: "CONFIRM_RECEIPT",
      })
    ).code,
    200,
  );
  // The selected mode applies to pending requests, which require a fresh master decision.
  await configure({
    reviewerId: users[1].id,
    pastorId: users[2].id,
    cashOfficerId: users[6].id,
    twoStageApproval: true,
  });
  const two = await create(requester, "Two approvals required");
  assert.equal(two.approvalStages, 2);
  assert.equal(
    (
      await master(requests + "/" + two.id + "/decision", "POST", {
        decision: "APPROVED",
      })
    ).data.status,
    "PENDING_SECOND",
  );
  await configure({
    reviewerId: users[1].id,
    pastorId: users[2].id,
    cashOfficerId: users[6].id,
    twoStageApproval: false,
  });
  const rerouted = (await requester(requests + "/" + two.id)).data;
  assert.equal(rerouted.status, "PENDING_MAIN");
  assert.equal(rerouted.approvalStages, 1);
  assert.equal(rerouted.secondApproverId, null);
  assert.equal(
    (
      await head(requests + "/" + two.id + "/decision", "POST", {
        decision: "APPROVED",
      })
    ).code,
    404,
  );
  assert.equal(
    (
      await master(requests + "/" + two.id + "/decision", "POST", {
        decision: "APPROVED",
      })
    ).data.status,
    "APPROVED",
  );
  const revisedBatch = await replacement(cash, "POST", {
    items: [{ kind: "member", id: two.id }],
  });
  assert.equal(revisedBatch.code, 201);
  assert.equal(
    (await replacement(cash + "/batches/" + revisedBatch.data.id)).data.items[0]
      .approvalEvidence.approvals.length,
    1,
  );
  const later = await create(requester, "One stage again");
  assert.equal(later.approvalStages, 1);
  assert.equal(
    (
      await master(requests + "/" + later.id + "/decision", "POST", {
        decision: "APPROVED",
      })
    ).data.status,
    "APPROVED",
  );
  // External recipients use their own private email link, never the officer's account.
  const portal = await master(root + "/external-budgets", "POST", {
    currency: "GHS",
  });
  assert.equal(portal.code, 201);
  const token = new URL(portal.data.url).pathname.split("/").pop(),
    outsideEmail = `outside-cash-${randomUUID()}@example.invalid`;
  const submission = await fetch(base + "/api/external-budgets/" + token, {
    method: "POST",
    headers: { Origin: base, "Content-Type": "application/json" },
    body: JSON.stringify({
      submissionKey: randomUUID(),
      name: "External Cash Recipient",
      email: outsideEmail,
      department: "Outreach",
      neededBy: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      items: [
        {
          title: "External cash budget",
          amount: "25.50",
          reason: "Supplies for the community outreach programme.",
        },
      ],
      confirmed: true,
      website: "",
    }),
  });
  assert.equal(submission.status, 201);
  const external = await db.externalBudgetApplication.findFirstOrThrow({
    where: { linkId: portal.data.id },
  });
  assert.equal(external.approvalStages, 1);
  assert.equal(
    (
      await master(root + "/external-budgets/" + external.id, "POST", {
        decision: "APPROVED",
      })
    ).data.status,
    "APPROVED",
  );
  const extBatch = await replacement(cash, "POST", {
    items: [{ kind: "external", id: external.id }],
  });
  assert.equal(extBatch.code, 201);
  assert.equal(
    (
      await replacement(cash + "/batches/" + extBatch.data.id, "POST", {
        reference: "EXT-BANK-ONE",
      })
    ).code,
    200,
  );
  if (!remote) {
    const handover = await replacement(
      cash + "/external/" + external.id,
      "POST",
      { action: "HAND_OVER" },
    );
    assert.equal(handover.code, 200);
    assert.equal(
      handover.data.emailSent,
      true,
      "Local server must use the explicit mail mock",
    );
    const messages = fs
      .readFileSync(
        process.env.TEAM_TEST_OUTBOX ||
          path.resolve("../work/cash-receipt-outbox.jsonl"),
        "utf8",
      )
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    const message = messages.find((mail) => mail.to.includes(outsideEmail));
    assert(message);
    const receiptUrl = message.text.match(
      /https?:\/\/\S+\/cash-receipts\/[A-Za-z0-9_-]{43}/,
    )[0];
    const receiptToken = new URL(receiptUrl).pathname.split("/").pop();
    const stored = await db.externalBudgetApplication.findUniqueOrThrow({
      where: { id: external.id },
    });
    assert.notEqual(stored.receiptTokenHash, receiptToken);
    assert.equal(
      (await master(root + "/external-budgets/" + external.id)).data
        .receiptTokenHash,
      undefined,
    );
    assert.equal(
      (await owner(root + "/external-budgets/" + external.id)).data
        .paymentReference,
      null,
    );
    const confirm = async () => {
      const response = await fetch(
        base + "/api/cash-receipts/" + receiptToken,
        {
          method: "POST",
          headers: { Origin: base, "Content-Type": "application/json" },
          body: JSON.stringify({ confirmed: true }),
        },
      );
      return response.status;
    };
    const confirmations = await Promise.all([confirm(), confirm()]);
    assert(confirmations.some((status) => status === 200));
    assert(confirmations.every((status) => [200, 409].includes(status)));
    assert.equal(await confirm(), 200);
    assert.equal(
      await db.expenseTracker.count({
        where: { externalApplicationId: external.id },
      }),
      1,
    );
    assert.equal(
      (
        await db.externalBudgetApplication.findUniqueOrThrow({
          where: { id: external.id },
        })
      ).cashStatus,
      "RECEIVED",
    );
  }
  console.log(
    "PASS: one/two-stage approvals, pending-mode changes with fresh decisions, self-approval denial, officer-only cash and print access, mixed-currency bank sheets, unique payout assignment, bank collection, per-recipient handover, role revocation, recipient-only exactly-once expenses and " +
      (remote
        ? "external approval/bank processing (no email sent)."
        : "mocked private external receipt email and confirmation (no real email sent)."),
  );
})()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.organization.deleteMany({ where: { id: { in: orgs } } });
    await db.user.deleteMany({
      where: { id: { in: users.map((user) => user.id) } },
    });
    await db.$disconnect();
  });
