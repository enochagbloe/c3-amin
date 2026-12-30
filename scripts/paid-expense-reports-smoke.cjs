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
    if (response.headers.get("content-type")?.includes("spreadsheetml"))
      return {
        code: response.status,
        data: Buffer.from(await response.arrayBuffer()),
        cache: response.headers.get("cache-control"),
      };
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

const ExcelJS = require("exceljs");
const keys = [
  "CHURCH_GENERAL",
  "DREAM_OFFERING",
  "OFFERING_BEFORE_BANK",
  "BANK_CHEQUE_DEPOSIT",
  "MOMO_EXPRESSPAY",
];
const info = (amount, column = "CHURCH_GENERAL") => ({
  pcv: "PCV-007",
  code: "OUTREACH",
  comments: "=1+2",
  allocations: Object.fromEntries(
    keys.map((k) => [k, k === column ? amount : "0"]),
  ),
});
(async () => {
  const hashed = await bcrypt.hash(password, 4);
  for (const name of [
    "Report Owner",
    "Master Approver",
    "Cashier",
    "Requester",
    "Unassigned Admin",
    "Other Organization Owner",
  ]) {
    const email = `paid-report-${randomUUID()}@example.invalid`;
    users.push(
      await db.user.create({
        data: {
          name,
          email,
          username: "paid_report_" + randomUUID(),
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
      name: "Disposable Church Paid Report",
      industry: "CHURCH",
      budgetReviewerId: users[1].id,
      budgetCashOfficerId: users[2].id,
      members: {
        create: users
          .slice(0, 5)
          .map((u, i) => ({
            userId: u.id,
            role: i === 0 ? "OWNER" : i === 4 ? "ADMIN" : "MEMBER",
          })),
      },
    },
  });
  orgs.push(org.id);
  const otherOrg = await db.organization.create({
    data: {
      name: "Other report church",
      industry: "CHURCH",
      members: { create: { userId: users[5].id, role: "OWNER" } },
    },
  });
  orgs.push(otherOrg.id);
  const [owner, master, cash, member, admin, outsider] = await Promise.all(
      users.map(actor),
    ),
    root = `/api/organizations/${org.id}`,
    endpoint = root + "/paid-expenses",
    settings = root + "/paid-report-settings";
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - start.getUTCDay());
  const next = new Date(start.getTime() + 7 * 86400000),
    last = new Date(next.getTime() - 1),
    before = new Date(start.getTime() - 1);
  const from = start.toISOString().slice(0, 10),
    to = last.toISOString().slice(0, 10),
    q = "?" + new URLSearchParams({ from, to, currency: "GHS" });
  async function seed(
    title,
    amount,
    cashStatus,
    date,
    currency = "GHS",
    metadata = true,
  ) {
    const r = await db.budgetRequest.create({
      data: {
        organizationId: org.id,
        requesterId: users[3].id,
        mainApproverId: users[1].id,
        approvalStages: 1,
        status: "APPROVED",
        title,
        description:
          title === "Sunday paid"
            ? '=HYPERLINK("https://example.invalid","literal purpose")'
            : title + " original purpose",
        amount,
        currency,
        cashStatus,
        handedOverAt: date,
        receiptConfirmedAt: cashStatus === "RECEIVED" ? date : null,
      },
    });
    if (metadata && date)
      await db.cashReportDetails.create({
        data: {
          organizationId: org.id,
          requestId: r.id,
          ...info(
            amount,
            title === "Saturday received"
              ? "MOMO_EXPRESSPAY"
              : "CHURCH_GENERAL",
          ),
          recordedById: users[2].id,
          recordedByName: users[2].name,
        },
      });
    return r;
  }
  const sunday = await seed("Sunday paid", "100.00", "AWAITING_RECEIPT", start),
    saturday = await seed("Saturday received", "50.00", "RECEIVED", last);
  await db.expenseTracker.create({
    data: {
      organizationId: org.id,
      author: users[0].id,
      budgetRequestId: saturday.id,
      name: saturday.title,
      amount: 50,
      currency: "GHS",
      date: last,
      status: "approved",
    },
  });
  const ready = await seed(
    "Ready for handover",
    "125.50",
    "WITH_REVIEWER",
    null,
  );
  await seed("Approved not paid", "600", "NOT_RELEASED", null);
  await seed("Outside next Sunday", "90", "AWAITING_RECEIPT", next);
  await seed("Outside previous Saturday", "10", "AWAITING_RECEIPT", before);
  await seed("USD paid", "7", "AWAITING_RECEIPT", start, "USD");
  const link = await db.externalBudgetLink.create({
    data: {
      organizationId: org.id,
      createdById: users[1].id,
      tokenHash: randomUUID(),
      expiresAt: next,
    },
  });
  const external = await db.externalBudgetApplication.create({
    data: {
      organizationId: org.id,
      linkId: link.id,
      submissionKey: randomUUID(),
      name: "External Paid Recipient",
      email: "external-paid-" + randomUUID() + "@example.invalid",
      department: "Community",
      neededBy: next,
      items: [
        {
          title: "Materials",
          amount: "40.00",
          reason: "Original outside purpose & transport",
        },
      ],
      amount: "40.00",
      currency: "GHS",
      reviewerId: users[1].id,
      approvalStages: 1,
      status: "APPROVED",
      cashStatus: "AWAITING_RECEIPT",
      handedOverAt: start,
    },
  });
  await db.cashReportDetails.create({
    data: {
      organizationId: org.id,
      externalApplicationId: external.id,
      ...info("40.00", "BANK_CHEQUE_DEPOSIT"),
      recordedById: users[2].id,
      recordedByName: users[2].name,
    },
  });
  const invalid = info("124.50");
  assert.equal(
    (
      await cash(root + "/budget-requests/" + ready.id + "/cash", "POST", {
        action: "HAND_OVER",
        report: invalid,
      })
    ).code,
    400,
  );
  assert.equal(
    (await db.budgetRequest.findUniqueOrThrow({ where: { id: ready.id } }))
      .cashStatus,
    "WITH_REVIEWER",
  );
  assert.equal(
    await db.cashReportDetails.count({ where: { requestId: ready.id } }),
    0,
  );
  const split = info("100.00");
  split.allocations.DREAM_OFFERING = "25.50";
  assert.equal(
    (
      await cash(root + "/budget-requests/" + ready.id + "/cash", "POST", {
        action: "HAND_OVER",
        report: split,
      })
    ).code,
    200,
  );
  assert.equal(
    await db.expenseTracker.count({ where: { organizationId: org.id } }),
    1,
    "Cashier payment does not falsely confirm the requester receipt",
  );
  assert.equal((await master(endpoint + q)).code, 200);
  assert.equal((await cash(endpoint + q)).code, 200);
  for (const user of [member, admin, outsider]) {
    assert.equal((await user(endpoint + q)).code, 403);
    assert.equal((await user(endpoint + "/export" + q)).code, 403);
  }
  assert.equal((await fetch(base + endpoint + q)).status, 401);
  assert.equal(
    (await owner(endpoint + "?from=2026-02-30&to=2026-03-01&currency=GHS"))
      .code,
    400,
  );
  assert.equal(
    (await owner(endpoint + "?from=2020-01-01&to=2026-01-01&currency=GHS"))
      .code,
    400,
  );
  const report = (await owner(endpoint + q)).data;
  assert.equal(report.rows.length, 4);
  assert.deepEqual(
    new Set(report.rows.map((r) => r.id)),
    new Set([sunday.id, saturday.id, ready.id, external.id]),
  );
  assert.equal(report.missingDetails, 0);
  assert(!JSON.stringify(report).includes("paymentReference"));
  assert.equal(
    report.rows.find((r) => r.id === sunday.id).purpose,
    sunday.description,
  );
  assert.equal(
    report.rows.find((r) => r.id === external.id).purpose,
    "Original outside purpose & transport",
  );
  const paid = await owner(endpoint + "/export" + q);
  assert.equal(paid.code, 200);
  assert.equal(paid.cache, "private, no-store");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(paid.data);
  const sheet = wb.getWorksheet("Paid expenses");
  assert(sheet);
  const headers = [
    "PCV",
    "CODE",
    "DATE (MM/DD/YY)",
    "",
    "NAME",
    "CHURCH GENERAL",
    "DREAM OFFERING",
    "TAKEN FROM OFFERING B4 BANK",
    "BANK CHEQUE / DEPOSIT",
    "MOMO PAYMENT (GHC) / EXPRESSPAY",
    "PURPOSE",
    "COMMENTS",
  ];
  assert.deepEqual(
    headers.map((_, i) => String(sheet.getRow(3).getCell(i + 1).value ?? "")),
    headers,
  );
  assert.equal(sheet.getCell("A1").value, org.name);
  assert.equal(sheet.getCell("F1").value, "AMOUNT BUDGETED");
  assert(sheet.getCell("I1").value.includes("PAID"));
  assert.equal(sheet.getCell("F46").result, 200);
  assert.equal(sheet.getCell("G46").result, 25.5);
  assert.equal(sheet.getCell("I46").result, 40);
  assert.equal(sheet.getCell("J46").result, 50);
  let literal;
  sheet.eachRow((row) => {
    if (row.getCell(11).value === sunday.description) literal = row;
  });
  assert(literal);
  assert.equal(literal.getCell(11).type, ExcelJS.ValueType.String);
  assert.equal(literal.getCell(12).value, "=1+2");
  assert.equal(literal.getCell(12).type, ExcelJS.ValueType.String);
  assert(literal.getCell(3).value instanceof Date);
  assert.equal(literal.getCell(3).value.toISOString(), start.toISOString());
  assert.equal(literal.getCell(6).value, 100);
  const missing = await seed(
    "Old payment without details",
    "8.00",
    "AWAITING_RECEIPT",
    start,
    "GHS",
    false,
  );
  assert.equal((await owner(endpoint + "/export" + q)).code, 409);
  const detailBody = { kind: "member", id: missing.id, report: info("8.00") };
  for (const user of [owner, master, member])
    assert.equal(
      (await user(endpoint + "/details", "PUT", detailBody)).code,
      403,
    );
  assert.equal(
    (
      await cash(endpoint + "/details", "PUT", {
        ...detailBody,
        report: { ...info("8.00"), amount: "900" },
      })
    ).code,
    400,
  );
  assert.equal(
    (await cash(endpoint + "/details", "PUT", detailBody)).code,
    200,
  );
  assert.equal(
    (
      await db.budgetRequest.findUniqueOrThrow({ where: { id: missing.id } })
    ).amount.toFixed(2),
    "8.00",
  );
  assert.equal(
    (await db.budgetRequest.findUniqueOrThrow({ where: { id: missing.id } }))
      .description,
    missing.description,
  );
  assert.equal((await owner(endpoint + "/export" + q)).code, 200);
  assert.equal(
    (await owner(endpoint + q.replace("currency=GHS", "currency=USD"))).data
      .rows.length,
    1,
  );
  assert.equal((await master("/api/budgetTracker?orgId=" + org.id)).code, 403);
  assert.equal((await cash(root + "/cash-flow")).code, 200);
  assert.equal(
    (await owner(root + "/cash-flow")).code,
    403,
    "Report access gives no bank workspace bypass",
  );
  assert.equal((await master(settings)).code, 403);
  assert.equal(
    (
      await cash(settings, "PUT", {
        reportMasterAccess: true,
        reportCashierAccess: true,
      })
    ).code,
    403,
  );
  assert.equal(
    (
      await owner(settings, "PUT", {
        reportMasterAccess: false,
        reportCashierAccess: false,
      })
    ).code,
    200,
  );
  assert.equal((await master(endpoint + q)).code, 403);
  assert.equal((await cash(endpoint + "/export" + q)).code, 403);
  assert.equal(
    (await cash(endpoint + "/details", "PUT", detailBody)).code,
    403,
  );
  assert.equal((await owner(endpoint + q)).code, 200);
  assert.equal(
    (
      await owner(settings, "PUT", {
        reportMasterAccess: true,
        reportCashierAccess: true,
      })
    ).code,
    200,
  );
  await db.organization.update({
    where: { id: org.id },
    data: { budgetReviewerId: users[3].id, budgetCashOfficerId: users[4].id },
  });
  assert.equal((await master(endpoint + q)).code, 403);
  assert.equal((await cash(endpoint + q)).code, 403);
  assert.equal((await member(endpoint + q)).code, 200);
  assert.equal((await admin(endpoint + q)).code, 200);
  assert.equal(
    (
      await member(root + "/budget-requests/" + ready.id + "/cash", "POST", {
        action: "CONFIRM_RECEIPT",
      })
    ).code,
    200,
  );
  assert.equal(
    await db.expenseTracker.count({ where: { organizationId: org.id } }),
    2,
  );
  assert.equal(
    (await owner(endpoint + q)).data.rows.length,
    5,
    "Requester confirmation never duplicates a paid row",
  );
  if (!remote) {
    const ext = await db.externalBudgetApplication.create({
      data: {
        organizationId: org.id,
        linkId: link.id,
        submissionKey: randomUUID(),
        name: "External handover with split",
        email: "external-handover-" + randomUUID() + "@example.invalid",
        department: "Community",
        neededBy: next,
        items: [
          {
            title: "Supplies",
            amount: "30",
            reason: "External report atomic purpose",
          },
        ],
        amount: "30",
        currency: "GHS",
        reviewerId: users[1].id,
        approvalStages: 1,
        status: "APPROVED",
        cashStatus: "WITH_REVIEWER",
      },
    });
    assert.equal(
      (
        await admin(root + "/cash-flow/external/" + ext.id, "POST", {
          action: "HAND_OVER",
          report: info("29", "BANK_CHEQUE_DEPOSIT"),
        })
      ).code,
      400,
    );
    assert.equal(
      (
        await db.externalBudgetApplication.findUniqueOrThrow({
          where: { id: ext.id },
        })
      ).cashStatus,
      "WITH_REVIEWER",
    );
    const handed = await admin(root + "/cash-flow/external/" + ext.id, "POST", {
      action: "HAND_OVER",
      report: info("30", "BANK_CHEQUE_DEPOSIT"),
    });
    assert.equal(handed.code, 200);
    assert.equal(handed.data.emailSent, true);
    assert.equal(
      (
        await db.cashReportDetails.findUniqueOrThrow({
          where: { externalApplicationId: ext.id },
        })
      ).recordedById,
      users[4].id,
    );
    assert.equal((await owner(endpoint + q)).data.rows.length, 6);
    assert.equal(
      await db.expenseTracker.count({ where: { organizationId: org.id } }),
      2,
    );
  }
  console.log(
    "PASS: cashier-paid eligibility, approval-only exclusion, exact worksheet headers and blank column, unchanged purpose and amounts, Sunday/Saturday boundaries, separate currencies, validated splits, formula-safe text, totals, owner/master/cashier access, no admin bypass, role revocation, missing-detail protection and separate receipt-confirmed expenses. No real email sent.",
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
