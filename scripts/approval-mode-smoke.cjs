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
  const hash = await bcrypt.hash(password, 4);
  for (const name of [
    "Mode Owner",
    "Master Approver",
    "Cash Officer",
    "Requester",
    "Second Approver",
  ]) {
    const email = `mode-${randomUUID()}@example.invalid`;
    users.push(
      await db.user.create({
        data: {
          name,
          email,
          username: "mode_" + randomUUID(),
          accounts: {
            create: {
              name,
              email,
              provider: "credentials",
              providerAccountId: email,
              password: hash,
            },
          },
        },
      }),
    );
  }
  const org = await db.organization.create({
    data: {
      name: "Disposable approval-mode regression",
      industry: "CHURCH",
      approvalStages: 1,
      budgetReviewerId: users[1].id,
      budgetPastorId: users[1].id,
      budgetCashOfficerId: users[2].id,
      members: {
        create: users.map((u, i) => ({
          userId: u.id,
          role: i === 0 ? "OWNER" : "MEMBER",
        })),
      },
    },
  });
  orgs.push(org.id);
  const [owner, master, cash, requester, second] = await Promise.all(
      users.map((u) => actor(u)),
    ),
    root = `/api/organizations/${org.id}`,
    settings = root + "/budget-approval-settings",
    requests = root + "/budget-requests";
  const pending = await db.budgetRequest.create({
    data: {
      organizationId: org.id,
      requesterId: users[3].id,
      mainApproverId: users[2].id,
      secondApproverId: users[1].id,
      approvalStages: 2,
      status: "PENDING_SECOND",
      title: "Legacy pending budget",
      description: "Transport for church outreach.",
      amount: "100.25",
      currency: "GHS",
      events: {
        create: { actorId: users[2].id, stage: "MAIN", action: "APPROVED" },
      },
    },
  });
  const complete = await db.budgetRequest.create({
    data: {
      organizationId: org.id,
      requesterId: users[3].id,
      mainApproverId: users[2].id,
      secondApproverId: users[1].id,
      approvalStages: 2,
      status: "APPROVED",
      title: "Completed budget",
      description: "Already approved.",
      amount: "20",
      currency: "GHS",
    },
  });
  const link = await db.externalBudgetLink.create({
    data: {
      organizationId: org.id,
      createdById: users[2].id,
      tokenHash: randomUUID(),
      expiresAt: new Date(Date.now() + 86400000),
    },
  });
  const external = await db.externalBudgetApplication.create({
    data: {
      organizationId: org.id,
      linkId: link.id,
      submissionKey: randomUUID(),
      name: "Outside Applicant",
      email: "outside-mode-" + randomUUID() + "@example.invalid",
      department: "Outreach",
      neededBy: new Date(Date.now() + 86400000),
      items: [{ title: "Supplies", amount: "50", reason: "Outreach supplies" }],
      amount: "50",
      currency: "GHS",
      reviewerId: users[2].id,
      finalApproverId: users[1].id,
      approvalStages: 2,
      status: "PENDING_SECOND",
      events: {
        create: {
          actorId: users[2].id,
          actorName: users[2].name,
          action: "APPROVED",
        },
      },
    },
  });
  assert.equal(
    (
      await requester(settings, "PUT", {
        reviewerId: users[1].id,
        twoStageApproval: false,
      })
    ).code,
    403,
  );
  const off = await owner(settings, "PUT", {
    reviewerId: users[1].id,
    pastorId: users[1].id,
    cashOfficerId: users[2].id,
    twoStageApproval: false,
  });
  assert.equal(off.code, 200, JSON.stringify(off));
  assert.equal(off.data.pastor, null);
  let current = await db.budgetRequest.findUniqueOrThrow({
    where: { id: pending.id },
  });
  assert.equal(current.status, "PENDING_MAIN");
  assert.equal(current.approvalStages, 1);
  assert.equal(current.secondApproverId, null);
  assert.equal(current.mainApproverId, users[1].id);
  let ext = await db.externalBudgetApplication.findUniqueOrThrow({
    where: { id: external.id },
  });
  assert.equal(ext.status, "PENDING_MAIN");
  assert.equal(ext.approvalStages, 1);
  assert.equal(ext.finalApproverId, null);
  assert.equal(ext.reviewerId, users[1].id);
  assert.equal(
    (await db.budgetRequest.findUniqueOrThrow({ where: { id: complete.id } }))
      .approvalStages,
    2,
  );
  assert.equal(
    (await db.budgetRequest.findUniqueOrThrow({ where: { id: complete.id } }))
      .status,
    "APPROVED",
  );
  assert.equal(
    await db.expenseTracker.count({ where: { organizationId: org.id } }),
    0,
  );
  assert.equal(
    (
      await master(requests + "/" + pending.id + "/decision", "POST", {
        decision: "APPROVED",
      })
    ).data.status,
    "APPROVED",
  );
  assert.equal(
    (
      await master(root + "/external-budgets/" + external.id, "POST", {
        decision: "APPROVED",
      })
    ).data.status,
    "APPROVED",
  );
  const payout = await cash(root + "/cash-flow", "POST", {
    items: [
      { kind: "member", id: pending.id },
      { kind: "external", id: external.id },
    ],
  });
  assert.equal(payout.code, 201, JSON.stringify(payout));
  const sheet = (await cash(root + "/cash-flow/batches/" + payout.data.id))
    .data;
  assert(
    sheet.items.every(
      (i) =>
        i.approvalEvidence.approvals.length === 1 &&
        i.approvalEvidence.approvals[0].actorId === users[1].id,
    ),
    "Only fresh master approval is used in bank evidence",
  );
  const newRequest = await requester(requests, "POST", {
    title: "Mode switch pending",
    description: "Outreach supplies and transport.",
    amount: "10",
    currency: "GHS",
  });
  assert.equal(newRequest.code, 201);
  assert.equal(
    (
      await owner(settings, "PUT", {
        reviewerId: users[1].id,
        pastorId: null,
        cashOfficerId: users[2].id,
        twoStageApproval: true,
      })
    ).code,
    400,
  );
  assert.equal(
    (
      await owner(settings, "PUT", {
        reviewerId: users[1].id,
        pastorId: users[4].id,
        cashOfficerId: users[2].id,
        twoStageApproval: true,
      })
    ).code,
    200,
  );
  current = (await requester(requests + "/" + newRequest.data.id)).data;
  assert.equal(current.approvalStages, 2);
  assert.equal(current.secondApproverId, users[4].id);
  assert.equal(
    (
      await second(requests + "/" + current.id + "/decision", "POST", {
        decision: "APPROVED",
      })
    ).code,
    403,
  );
  assert.equal(
    (
      await master(requests + "/" + current.id + "/decision", "POST", {
        decision: "APPROVED",
      })
    ).data.status,
    "PENDING_SECOND",
  );
  assert.equal(
    (
      await second(requests + "/" + current.id + "/decision", "POST", {
        decision: "APPROVED",
      })
    ).data.status,
    "APPROVED",
  );
  assert.equal(
    (await db.budgetRequest.findUniqueOrThrow({ where: { id: pending.id } }))
      .approvalStages,
    1,
    "Completed single-stage budget is not changed when enabling two approvals",
  );
  console.log(
    "PASS: disabled mode ignores stale second assignment, fixes legacy pending member/external requests, requires a fresh master decision, preserves completed budgets, produces current bank evidence, and enables two sequential approvals only when switched on. No email sent.",
  );
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.organization.deleteMany({ where: { id: { in: orgs } } });
    await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
    await db.$disconnect();
  });
