/**
 * Public REST API (`/api/v1`).
 *
 * Every route authenticates via API key and then calls the existing tRPC
 * procedures through `appRouter.createCaller(ctx)` — so VAT calculation,
 * invoice numbering, validation and tenancy scoping are never duplicated.
 */
import {
  Router,
  type Request,
  type RequestHandler,
  type Response,
} from "express";
import { TRPCError } from "@trpc/server";
import { appRouter } from "../routers";
import type { TrpcContext } from "../_core/context";
import { requireApiKey, type RestRequest } from "./auth";
import { handleError, sendError } from "./errors";
import { openapiSpec } from "./openapi";

type Body = Record<string, unknown>;

function callerFor(req: Request, res: Response) {
  const { user, active } = (req as RestRequest).apiCtx!;
  const ctx: TrpcContext = { req, res, user, active };
  return appRouter.createCaller(ctx);
}

const asyncHandler =
  (fn: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response) => {
    fn(req, res).catch(err => handleError(res, err));
  };

export function pagination(q: Request["query"]) {
  const limit = Math.min(
    Math.max(parseInt(String(q.limit ?? ""), 10) || 25, 1),
    100
  );
  const page = Math.max(parseInt(String(q.page ?? ""), 10) || 1, 1);
  return { page, limit, offset: (page - 1) * limit };
}

export function pageResult<T>(
  result: { items: T[]; total: number },
  page: number,
  limit: number
) {
  return {
    data: result.items,
    page,
    limit,
    total: result.total,
    total_pages: Math.max(1, Math.ceil(result.total / limit)),
  };
}

/** ISO date string → UTC ms; throws a 400 on malformed input. */
export function isoToMs(v: unknown, fallback?: number): number {
  if (v == null || v === "") {
    if (fallback != null) return fallback;
    throw new TRPCError({ code: "BAD_REQUEST", message: "Missing date" });
  }
  const ms = new Date(String(v)).getTime();
  if (Number.isNaN(ms)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: `Invalid date: ${v}` });
  }
  return ms;
}

const lineTax = (li: Body) => {
  const rate = li.tax_rate ?? li.taxRate;
  return rate == null ? {} : { taxRate: Number(rate) };
};

/** Optional invoice fields, only those the caller sent. */
function invoiceExtras(body: Body): Body {
  const out: Body = {};
  const take = (to: string, ...from: string[]) => {
    const key = from.find(k => k in body);
    if (key) out[to] = body[key];
  };
  take("currency", "currency");
  take("reference", "reference");
  take("discountType", "discount_type", "discountType");
  take("discountValue", "discount_value", "discountValue");
  take("remindersEnabled", "reminders_enabled", "remindersEnabled");
  return out;
}

/** Map a REST invoice body (snake_case, ISO dates) → createInvoiceSchema shape. */
export function toCreateInvoice(body: Body) {
  const now = Date.now();
  const items = (body.line_items ?? body.lineItems ?? []) as Body[];
  return {
    clientId: body.client_id ?? body.clientId,
    issueDate: isoToMs(body.issue_date ?? body.issueDate, now),
    dueDate: isoToMs(body.due_date ?? body.dueDate, now + 30 * 86_400_000),
    // Left out: the workspace's default VAT rate applies.
    vatRate: body.tax_rate ?? body.vatRate,
    ...invoiceExtras(body),
    // Left out: the workspace's default notes apply.
    ...("notes" in body ? { notes: body.notes } : {}),
    lineItems: items.map(li => ({
      description: li.description,
      quantity: Number(li.quantity),
      unitPrice: Number(li.unit_price ?? li.unitPrice),
      ...lineTax(li),
      ...((li.sort_order ?? li.sortOrder)
        ? { sortOrder: Number(li.sort_order ?? li.sortOrder) }
        : {}),
    })),
  };
}

/** Map a REST invoice PATCH body → updateInvoiceSchema shape (only provided). */
export function toUpdateInvoice(body: Body) {
  const out: Body = {};
  if ("client_id" in body || "clientId" in body)
    out.clientId = body.client_id ?? body.clientId;
  if ("issue_date" in body || "issueDate" in body)
    out.issueDate = isoToMs(body.issue_date ?? body.issueDate);
  if ("due_date" in body || "dueDate" in body)
    out.dueDate = isoToMs(body.due_date ?? body.dueDate);
  if ("tax_rate" in body || "vatRate" in body)
    out.vatRate = body.tax_rate ?? body.vatRate;
  Object.assign(out, invoiceExtras(body));
  if ("notes" in body) out.notes = body.notes;
  if ("line_items" in body || "lineItems" in body) {
    const items = (body.line_items ?? body.lineItems ?? []) as Body[];
    out.lineItems = items.map(li => ({
      description: li.description,
      quantity: Number(li.quantity),
      unitPrice: Number(li.unit_price ?? li.unitPrice),
      ...lineTax(li),
    }));
  }
  return out;
}

/** Map a REST booking body (snake_case) → createBookingSchema shape. */
export function toCreateBooking(body: Body) {
  return {
    name: body.name,
    email: body.email,
    phone: body.phone ?? null,
    serviceType: body.service_type ?? body.serviceType ?? null,
    packageName: body.package_name ?? body.packageName ?? body.package ?? null,
    eventDate: body.event_date ?? body.eventDate ?? body.date ?? null,
    location: body.location ?? null,
    message: body.message ?? body.notes ?? null,
    amount:
      body.amount != null && body.amount !== ""
        ? Number(body.amount)
        : undefined,
    currency: typeof body.currency === "string" ? body.currency : undefined,
    source: typeof body.source === "string" ? body.source : undefined,
    metadata:
      body.metadata && typeof body.metadata === "object"
        ? (body.metadata as Record<string, unknown>)
        : undefined,
    autoInvoice: Boolean(body.auto_invoice ?? body.autoInvoice),
    autoSend: Boolean(body.auto_send ?? body.autoSend),
  };
}

/** The scope a request needs, or null when any valid key will do. */
export function scopeFor(method: string, path: string): string | null {
  const area = path.split("/")[1];
  if (area === "dashboard") return "invoices:read";
  if (area !== "clients" && area !== "invoices" && area !== "bookings")
    return null;
  // Rendering a PDF changes nothing, even though one route uses POST.
  const reads = method === "GET" || method === "HEAD" || path.endsWith("/pdf");
  return `${area}:${reads ? "read" : "write"}`;
}

const requireScope: RequestHandler = (req, res, next) => {
  const scopes = (req as RestRequest).apiCtx?.scopes ?? [];
  const needed = scopeFor(req.method, req.path);
  // Keys made without choosing scopes, and `owner` keys, can do everything.
  // Write access includes read access.
  if (
    !needed ||
    scopes.length === 0 ||
    scopes.includes("owner") ||
    scopes.includes(needed) ||
    scopes.includes(needed.replace(":read", ":write"))
  )
    return next();
  sendError(res, 403, "forbidden", `This API key needs the ${needed} scope.`);
};

export function createRestApi(auth: RequestHandler = requireApiKey): Router {
  const api = Router();

  // Public: the spec itself needs no key.
  api.get("/openapi.json", (_req, res) => res.json(openapiSpec));

  // Everything else requires a valid API key, with a scope that covers it.
  api.use(auth);
  api.use(requireScope);

  api.get(
    "/me",
    asyncHandler(async (req, res) => {
      const { active } = (req as RestRequest).apiCtx!;
      const scopes = (req as RestRequest).apiCtx!.scopes ?? [];
      res.json({
        organization: {
          id: active.organizationId,
          name: active.organizationName,
        },
        role: active.role,
        scopes,
        // "Special" owner access: an owner-scoped key unlocks everything.
        owner: scopes.includes("owner") || active.role === "owner",
      });
    })
  );

  // ── Clients ──────────────────────────────────────────────────────────────
  api.get(
    "/clients",
    asyncHandler(async (req, res) => {
      const { page, limit, offset } = pagination(req.query);
      const result = await callerFor(req, res).clients.list({
        search: req.query.search ? String(req.query.search) : undefined,
        limit,
        offset,
      });
      res.json(pageResult(result, page, limit));
    })
  );

  api.post(
    "/clients",
    asyncHandler(async (req, res) => {
      const created = await callerFor(req, res).clients.create(
        (req.body ?? {}) as never
      );
      res.status(201).json(created);
    })
  );

  api.get(
    "/clients/:id",
    asyncHandler(async (req, res) => {
      res.json(
        await callerFor(req, res).clients.getById({ id: req.params.id })
      );
    })
  );

  api.patch(
    "/clients/:id",
    asyncHandler(async (req, res) => {
      const updated = await callerFor(req, res).clients.update({
        id: req.params.id,
        ...((req.body ?? {}) as Body),
      } as never);
      res.json(updated);
    })
  );

  api.delete(
    "/clients/:id",
    asyncHandler(async (req, res) => {
      await callerFor(req, res).clients.delete({ id: req.params.id });
      res.json({ deleted: true });
    })
  );

  // ── Invoices ─────────────────────────────────────────────────────────────
  api.get(
    "/invoices",
    asyncHandler(async (req, res) => {
      const { page, limit, offset } = pagination(req.query);
      const status = (req.query.status as string) || "all";
      const clientId = req.query.client_id
        ? String(req.query.client_id)
        : undefined;
      const result = await callerFor(req, res).invoice.list({
        status: status as never,
        clientId,
        limit,
        offset,
      });
      res.json(pageResult(result, page, limit));
    })
  );

  api.post(
    "/invoices",
    asyncHandler(async (req, res) => {
      const created = await callerFor(req, res).invoice.create(
        toCreateInvoice((req.body ?? {}) as Body) as never
      );
      res.status(201).json(created);
    })
  );

  api.get(
    "/invoices/:id",
    asyncHandler(async (req, res) => {
      res.json(
        await callerFor(req, res).invoice.getById({ id: req.params.id })
      );
    })
  );

  api.patch(
    "/invoices/:id",
    asyncHandler(async (req, res) => {
      const id = req.params.id;
      const body = (req.body ?? {}) as Body;
      const caller = callerFor(req, res);
      const editable = toUpdateInvoice(body);

      let result: unknown;
      if (Object.keys(editable).length > 0) {
        result = await caller.invoice.update({ id, ...editable } as never);
      }
      if (typeof body.status === "string") {
        result = await caller.invoice.updateStatus({
          id,
          status: body.status as never,
        });
      }
      if (!result) result = await caller.invoice.getById({ id });
      res.json(result);
    })
  );

  api.delete(
    "/invoices/:id",
    asyncHandler(async (req, res) => {
      await callerFor(req, res).invoice.delete({ id: req.params.id });
      res.json({ deleted: true });
    })
  );

  api.post(
    "/invoices/:id/send",
    asyncHandler(async (req, res) => {
      const body = (req.body ?? {}) as Body;
      res.json(
        await callerFor(req, res).invoice.sendEmail({
          id: req.params.id,
          to: typeof body.to === "string" ? body.to : undefined,
          message: typeof body.message === "string" ? body.message : undefined,
          reminder: body.reminder === true,
        })
      );
    })
  );

  api.post(
    "/invoices/:id/payments",
    asyncHandler(async (req, res) => {
      const body = (req.body ?? {}) as Body;
      res.status(201).json(
        await callerFor(req, res).invoice.recordPayment({
          invoiceId: req.params.id,
          amount: Number(body.amount),
          paidOn: (body.paid_on ?? body.paidOn) as string | undefined,
          method: body.method as never,
          reference: body.reference as string | undefined,
        })
      );
    })
  );

  api.post(
    "/invoices/:id/duplicate",
    asyncHandler(async (req, res) => {
      res
        .status(201)
        .json(
          await callerFor(req, res).invoice.duplicate({ id: req.params.id })
        );
    })
  );

  api.post(
    "/invoices/:id/pdf",
    asyncHandler(async (req, res) => {
      const { filename } = await callerFor(req, res).invoice.generatePdf({
        id: req.params.id,
      });
      res.json({ filename, pdfPath: `/api/v1/invoices/${req.params.id}/pdf` });
    })
  );

  api.get(
    "/invoices/:id/pdf",
    asyncHandler(async (req, res) => {
      const { filename, base64 } = await callerFor(
        req,
        res
      ).invoice.generatePdf({
        id: req.params.id,
      });
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${filename}"`
      );
      res.send(Buffer.from(base64, "base64"));
    })
  );

  // ── Bookings (CRM) ─────────────────────────────────────────────────────────
  api.get(
    "/bookings/stats",
    asyncHandler(async (req, res) => {
      res.json(await callerFor(req, res).booking.stats());
    })
  );

  api.get(
    "/bookings",
    asyncHandler(async (req, res) => {
      const { page, limit, offset } = pagination(req.query);
      const status = (req.query.status as string) || "all";
      const result = await callerFor(req, res).booking.list({
        status: status as never,
        search: req.query.search ? String(req.query.search) : undefined,
        limit,
        offset,
      });
      res.json(pageResult(result, page, limit));
    })
  );

  api.post(
    "/bookings",
    asyncHandler(async (req, res) => {
      const created = await callerFor(req, res).booking.create(
        toCreateBooking((req.body ?? {}) as Body) as never
      );
      res.status(201).json(created);
    })
  );

  api.get(
    "/bookings/:id",
    asyncHandler(async (req, res) => {
      res.json(
        await callerFor(req, res).booking.getById({ id: req.params.id })
      );
    })
  );

  api.patch(
    "/bookings/:id",
    asyncHandler(async (req, res) => {
      const body = (req.body ?? {}) as Body;
      const caller = callerFor(req, res);
      const result =
        typeof body.status === "string"
          ? await caller.booking.updateStatus({
              id: req.params.id,
              status: body.status as never,
            })
          : await caller.booking.getById({ id: req.params.id });
      res.json(result);
    })
  );

  api.post(
    "/bookings/:id/convert",
    asyncHandler(async (req, res) => {
      const body = (req.body ?? {}) as Body;
      res.json(
        await callerFor(req, res).booking.convertToInvoice({
          id: req.params.id,
          amount:
            body.amount != null && body.amount !== ""
              ? Number(body.amount)
              : undefined,
          send: Boolean(body.send),
        })
      );
    })
  );

  api.delete(
    "/bookings/:id",
    asyncHandler(async (req, res) => {
      await callerFor(req, res).booking.delete({ id: req.params.id });
      res.json({ deleted: true });
    })
  );

  // ── Dashboard ────────────────────────────────────────────────────────────
  api.get(
    "/dashboard/stats",
    asyncHandler(async (req, res) => {
      res.json(await callerFor(req, res).dashboard.stats());
    })
  );

  return api;
}
