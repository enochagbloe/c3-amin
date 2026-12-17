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
      headers: {
        Cookie: cookies(),
        "Content-Type": "application/json",
        Origin: base,
      },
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
    "Recovery Owner",
    "Recovery Member",
    "Unrelated Admin",
    "Outside Owner",
  ]) {
    const email = `copy-reset-${randomUUID()}@example.invalid`;
    users.push(
      await db.user.create({
        data: {
          name,
          email,
          username: "copy_reset_" + randomUUID(),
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
        include: { accounts: true },
      }),
    );
  }
  const org = await db.organization.create({
    data: {
      name: "Recovery test",
      industry: "CHURCH",
      members: {
        create: users.slice(0, 3).map((user, i) => ({
          userId: user.id,
          role: i === 0 ? "OWNER" : i === 2 ? "ADMIN" : "MEMBER",
        })),
      },
    },
  });
  orgs.push(org.id);
  const other = await db.organization.create({
    data: {
      name: "Other recovery organization",
      industry: "CHURCH",
      members: {
        create: [
          { userId: users[3].id, role: "OWNER" },
          { userId: users[1].id, role: "MEMBER" },
        ],
      },
    },
  });
  orgs.push(other.id);
  const [owner, member, admin, outside] = await Promise.all(
      users.map((user) => actor(user)),
    ),
    endpoint = `/api/organizations/${org.id}/member-reset-links`,
    target = { userId: users[1].id };
  assert.equal((await member(endpoint, "POST", target)).code, 403);
  assert.equal((await admin(endpoint, "POST", target)).code, 403);
  assert.equal((await outside(endpoint, "POST", target)).code, 403);
  assert.equal(
    (
      await fetch(base + endpoint, {
        method: "POST",
        headers: { Origin: base, "Content-Type": "application/json" },
        body: JSON.stringify(target),
      })
    ).status,
    401,
  );
  assert.equal(
    (await owner(endpoint, "POST", { userId: users[3].id })).code,
    404,
  );
  assert.equal(
    (await owner(endpoint, "POST", { ...target, role: "OWNER" })).code,
    400,
  );
  const before = fs.existsSync(
    (process.env.TEAM_TEST_OUTBOX || path.resolve("../work/cash-receipt-outbox.jsonl")),
  )
    ? fs.readFileSync((process.env.TEAM_TEST_OUTBOX || path.resolve("../work/cash-receipt-outbox.jsonl")), "utf8")
    : "";
  const created = await owner(endpoint, "POST", target);
  assert.equal(created.code, 201, JSON.stringify(created));
  const token = new URLSearchParams(
    new URL(created.data.url).hash.slice(1),
  ).get("token");
  assert(token);
  const stored = await db.passwordResetToken.findUniqueOrThrow({
    where: { accountId: users[1].accounts[0].id },
  });
  assert.notEqual(stored.tokenHash, token);
  assert.equal(
    stored.tokenHash,
    require("node:crypto").createHash("sha256").update(token).digest("hex"),
  );
  assert(stored.expiresAt > Date.now());
  assert.equal((await owner(endpoint, "POST", target)).code, 429);
  const notices = await member(`/api/organizations/${org.id}/notifications`);
  assert(
    notices.data.items.some(
      (item) =>
        item.title === "Password recovery link created" &&
        item.actorId === users[0].id,
    ),
  );
  assert(!JSON.stringify(notices).includes(token));
  await db.passwordResetToken.update({
    where: { accountId: stored.accountId },
    data: { createdAt: new Date(0) },
  });
  const next = await owner(endpoint, "POST", target);
  assert.equal(next.code, 201);
  const replacement = new URLSearchParams(
    new URL(next.data.url).hash.slice(1),
  ).get("token");
  const newPassword = "Changed-" + randomUUID() + "Aa1!";
  async function confirm(t) {
    const r = await fetch(base + "/api/password-reset/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: t,
        password: newPassword,
        confirmPassword: newPassword,
      }),
    });
    return r.status;
  }
  assert.equal(await confirm(token), 400, "Reissue revokes earlier links");
  assert.equal(await confirm(replacement), 200);
  assert.equal(
    await confirm(replacement),
    400,
    "Used reset links cannot be replayed",
  );
  assert.equal(
    (await db.user.findUniqueOrThrow({ where: { id: users[1].id } }))
      .sessionVersion,
    1,
  );
  assert(
    await bcrypt.compare(
      newPassword,
      (await db.account.findUniqueOrThrow({ where: { id: stored.accountId } }))
        .password,
    ),
  );
  assert(!(await member("/api/auth/session")).user, "Old sessions revoked");
  await db.organizationMember.update({
    where: {
      userId_organizationId: { userId: users[1].id, organizationId: other.id },
    },
    data: { role: "OWNER" },
  });
  assert.equal(
    (await owner(endpoint, "POST", target)).code,
    403,
    "Cannot reset another organization owner",
  );
  const after = fs.existsSync((process.env.TEAM_TEST_OUTBOX || path.resolve("../work/cash-receipt-outbox.jsonl")))
    ? fs.readFileSync((process.env.TEAM_TEST_OUTBOX || path.resolve("../work/cash-receipt-outbox.jsonl")), "utf8")
    : "";
  assert.equal(after, before, "Copied links send no email");
  console.log(
    "PASS: owner-only copied recovery, membership and cross-owner guards, private hash-only one-use links, replacement/cooldown, password update and session revocation; no email sent.",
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
