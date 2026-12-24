import "dotenv/config";
import express from "express";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { sql } from "drizzle-orm";
import { appRouter } from "../routers";
import { billingEnabled, createBillingWebhook } from "../billing";
import { createContactRouter } from "../contact";
import { runDailyJob } from "../dailyJob";
import { describeDbError, flagOverdueInvoicesAllOrgs } from "../db";
import { createContext } from "./context";
import { db, client, dbConfigError } from "../db/client";
import { BOOTSTRAP_SQL } from "../db/bootstrap-sql";
import { createRestApi } from "../rest";
import { DEV_AUTH_ENABLED, DEV_AUTH_MISCONFIGURED } from "../auth/devAuth";

export function createApp() {
  const app = express();

  // Before the JSON parser: its signature covers the raw bytes.
  app.use("/api/webhooks/polar", createBillingWebhook());

  app.use(express.json({ limit: "1mb" }));
  app.use("/api/contact", createContactRouter());

  /**
   * Readiness probe — the first thing to hit when a deploy misbehaves.
   *
   * Each failing check carries a `fix` naming the exact thing to set, so a
   * broken deployment diagnoses itself instead of failing silently at sign-in.
   *
   * Anonymous callers get pass/fail plus those hints and nothing else. Schema
   * detail (database name, table list, column types) is only returned with
   * `?secret=<CRON_SECRET>` — it is useful for debugging but is not something
   * to hand to the public internet.
   */
  app.get("/api/health", async (req, res) => {
    const detailed =
      Boolean(process.env.CRON_SECRET) &&
      req.query.secret === process.env.CRON_SECRET;

    // Dev sign-in is an accepted substitute for Clerk locally — otherwise the
    // probe reports 503 on a setup that is in fact working.
    const clerkSecret =
      Boolean(process.env.CLERK_SECRET_KEY) || DEV_AUTH_ENABLED;
    const databaseUrl = Boolean(
      process.env.DATABASE_URL ||
        process.env.POSTGRES_URL ||
        process.env.POSTGRES_PRISMA_URL
    );

    let dbConnect = false;
    let currentDatabase: string | null = null;
    let usersIdType: string | null = null;
    let publicTables: string[] = [];
    let schemaApplied = false;
    let error: string | undefined;

    if (databaseUrl && !dbConfigError) {
      try {
        const meta = (await db.execute(
          sql`select current_database() as db`
        )) as unknown as { db: string }[];
        currentDatabase = meta[0]?.db ?? null;
        dbConnect = true;

        const tbls = (await db.execute(
          sql`select table_name from information_schema.tables where table_schema = 'public' order by table_name`
        )) as unknown as { table_name: string }[];
        publicTables = tbls.map(t => t.table_name);

        // Every table the app actually needs. `bookings` is the one that went
        // missing before — the CRM fails at runtime without it.
        const required = [
          "api_keys",
          "bookings",
          "clients",
          "invoices",
          "line_items",
          "memberships",
          "organizations",
          "users",
        ];
        // The newest column: catches a database that is a migration behind.
        const newest = (await db.execute(
          sql`select 1 from information_schema.columns where table_schema = 'public' and table_name = 'invoices' and column_name = 'public_token'`
        )) as unknown as unknown[];
        schemaApplied =
          newest.length > 0 && required.every(t => publicTables.includes(t));

        // NB: filter by schema — Supabase also has auth.users (always uuid).
        const rows = (await db.execute(
          sql`select data_type from information_schema.columns where table_schema = 'public' and table_name = 'users' and column_name = 'id'`
        )) as unknown as { data_type: string }[];
        usersIdType = rows[0]?.data_type ?? "table-missing";
      } catch (e) {
        error = describeDbError(e);
      }
    }

    const checks = [
      {
        name: "clerk_secret_key",
        ok: clerkSecret,
        fix: "Set CLERK_SECRET_KEY (Clerk dashboard → API keys) in your host's environment variables. Sign-in cannot be verified without it. For local development only, DEV_AUTH=1 satisfies this check instead.",
      },
      {
        name: "database_url",
        ok: databaseUrl,
        fix: "Set DATABASE_URL to the Supabase pooled connection string (Project Settings → Database → Connection string → URI, Transaction mode).",
      },
      {
        name: "database_url_parses",
        ok: !dbConfigError,
        fix:
          "DATABASE_URL is set but is not a valid connection string" +
          (dbConfigError ? ` (${dbConfigError})` : "") +
          ". Almost always an un-encoded password: percent-encode % as %25, @ as %40, + as %2B, / as %2F — or reset the database password to letters and digits only.",
      },
      {
        name: "database_reachable",
        ok: dbConnect,
        fix: "The connection string is set but the database refused it. Check the password and that the project is not paused.",
      },
      {
        name: "dev_auth_not_in_production",
        ok: !DEV_AUTH_MISCONFIGURED,
        fix: "DEV_AUTH is set on a production deployment. It is being ignored (dev sign-in can never activate in production), but it must not be set here — remove it from this environment's variables.",
      },
      {
        name: "schema_applied",
        ok: schemaApplied,
        fix: "On an empty database, open /api/bootstrap-db once or run drizzle/pg/apply.sql in the Supabase SQL Editor. On one that already has tables, run the newest file in drizzle/pg (0003_*.sql).",
      },
      {
        name: "users_id_is_varchar",
        ok: usersIdType === "character varying",
        fix: "users.id must be varchar — Clerk ids are strings, not uuids. Re-apply drizzle/pg/apply.sql.",
      },
    ];

    const failing = checks.filter(c => !c.ok);
    res.status(failing.length ? 503 : 200).json({
      ok: failing.length === 0,
      checks: checks.map(c => ({
        name: c.name,
        ok: c.ok,
        ...(c.ok ? {} : { fix: c.fix }),
      })),
      // Optional: the app runs without these, with the feature switched off.
      features: {
        email: Boolean(process.env.RESEND_API_KEY),
        billing: billingEnabled(),
        overdueJob: Boolean(process.env.CRON_SECRET),
      },
      ...(error ? { error } : {}),
      // Stated unconditionally when on: an unverified-sign-in mode is not
      // something to discover by reading the environment.
      ...(DEV_AUTH_ENABLED ? { devAuth: true } : {}),
      ...(detailed ? { currentDatabase, usersIdType, publicTables } : {}),
    });
  });

  // One-shot schema bootstrap: applies the full schema + RLS to the database
  // the app is actually connected to. Refuses to run if the public schema
  // already has tables (unless ?secret=CRON_SECRET is provided), so it can't
  // clobber an existing database. Safe to remove once the DB is set up.
  app.get("/api/bootstrap-db", async (req, res) => {
    const secretOk =
      Boolean(process.env.CRON_SECRET) &&
      req.query.secret === process.env.CRON_SECRET;
    try {
      const existing = (await db.execute(
        sql`select table_name from information_schema.tables where table_schema = 'public'`
      )) as unknown as { table_name: string }[];

      if (existing.length > 0 && !secretOk) {
        return res.status(409).json({
          applied: false,
          reason:
            "public schema already has tables; pass ?secret=<CRON_SECRET> to force",
          tables: existing.map(t => t.table_name),
        });
      }

      await client.unsafe(BOOTSTRAP_SQL);

      const after = (await db.execute(
        sql`select table_name from information_schema.tables where table_schema = 'public' order by table_name`
      )) as unknown as { table_name: string }[];
      res.json({ applied: true, tables: after.map(t => t.table_name) });
    } catch (e) {
      res.status(500).json({
        applied: false,
        error: describeDbError(e),
      });
    }
  });

  /**
   * Scheduled maintenance. Gated by CRON_SECRET, which must be set — an unset
   * secret denies every caller rather than opening the endpoint up.
   *
   * This is the only place the cross-tenant overdue sweep may run. The
   * equivalent tRPC procedure is scoped to the caller's own organization.
   */
  app.get("/api/jobs/flag-overdue", async (req, res) => {
    const secret = process.env.CRON_SECRET;
    const provided =
      req.query.secret ?? req.headers.authorization?.replace(/^Bearer /i, "");
    if (!secret || provided !== secret) {
      return res.status(401).json({ error: "unauthorized" });
    }
    try {
      const flagged = await flagOverdueInvoicesAllOrgs();
      res.json({ flagged });
    } catch (e) {
      res.status(500).json({ error: describeDbError(e) });
    }
  });

  /** Everything that runs once a day. Vercel sends the secret as a Bearer token. */
  app.get("/api/jobs/daily", async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (!secret || req.headers.authorization !== `Bearer ${secret}`)
      return res.status(401).json({ error: "unauthorized" });
    try {
      res.json(await runDailyJob());
    } catch (e) {
      console.error("[daily]", e);
      res.status(500).json({ error: describeDbError(e) });
    }
  });

  // Public REST API (API-key auth) — separate from the web session's tRPC path.
  app.use("/api/v1", createRestApi());

  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    })
  );

  return app;
}
