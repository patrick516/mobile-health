import prisma from "../../config/db.js";

// ─── STOCK RECEIVING ─────────────────────────────────────────────────────────

const whole = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw Object.assign(new Error("Quantity must be a whole number above 0."), { status: 400 });
  return n;
};
const money = (v) => {
  const n = Number(v);
  if (v === "" || v == null || !(n >= 0)) throw Object.assign(new Error("Enter a valid price."), { status: 400 });
  return n;
};
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

// A supplier is usable when it is global (facilityId null) or belongs to
// the caller's own facility — never another hospital's.
const assertSupplier = async (supplierId, user) => {
  if (!supplierId) return;
  const s = await prisma.drugSupplier.findFirst({ where: { id: supplierId, isActive: true } });
  if (!s) throw fail("Supplier not found.", 404);
  if (s.facilityId && s.facilityId !== user.facility?.id)
    throw fail("That supplier belongs to another facility.", 403);
};

// GET /api/pharmacy/batches — list all batches for this facility
export const getBatches = async (req, res, next) => {
  try {
    const { status, search } = req.query;
    const facilityId = req.user.facility?.id;
    if (!facilityId)
      return res
        .status(403)
        .json({ success: false, message: "No facility assigned." });

    const batches = await prisma.drugBatch.findMany({
      where: {
        facilityId,
        ...(status ? { status } : {}),
        ...(search
          ? { drugName: { contains: search, mode: "insensitive" } }
          : {}),
      },
      include: {
        supplier: true,
        receivedBy: { select: { firstName: true, lastName: true } },
      },
      orderBy: { expiryDate: "asc" },
    });
    res.json({ success: true, data: batches });
  } catch (err) {
    next(err);
  }
};

// POST /api/pharmacy/batches — receive stock for an existing product
// (productId) or for a drug given by name (creates/updates the product so
// every received batch is immediately sellable). Records batch + cost + IN
// transaction in one go — the single stock-receiving endpoint.
export const receiveBatch = async (req, res, next) => {
  try {
    const facilityId = req.user.facility?.id;
    if (!facilityId)
      return res
        .status(403)
        .json({ success: false, message: "No facility assigned." });

    const {
      productId,
      drugName,
      drugNameChichewa,
      category,
      unit,
      sellingPrice,
      reorderLevel,
      batchNumber,
      supplierId,
      quantityReceived,
      costPrice,
      manufactureDate,
      expiryDate,
      minimumStock,
      reorderPoint,
      notes,
    } = req.body;

    if (!batchNumber || !quantityReceived || !expiryDate)
      return res.status(400).json({
        success: false,
        message: "batchNumber, quantityReceived and expiryDate are required.",
      });
    const qty = whole(quantityReceived);
    const expiry = new Date(expiryDate);
    if (!(expiry > new Date()))
      return res.status(400).json({
        success: false,
        message: "Expiry date must be in the future.",
      });
    const unitCost =
      costPrice === undefined || costPrice === "" || costPrice == null
        ? 0
        : money(costPrice);

    await assertSupplier(supplierId, req.user);

    // Resolve the product: either an existing one, or upsert by name.
    let product;
    if (productId) {
      product = await prisma.pharmacyProduct.findFirst({
        where: { id: productId, facilityId, isActive: true },
      });
      if (!product)
        return res
          .status(404)
          .json({ success: false, message: "Drug not found." });
    } else {
      if (!drugName?.trim() || !category || !unit)
        return res.status(400).json({
          success: false,
          message: "drugName, category and unit are required.",
        });
      const name = drugName.trim();
      const existing = await prisma.pharmacyProduct.findFirst({
        where: { facilityId, name: { equals: name, mode: "insensitive" } },
      });
      if (existing) {
        product = await prisma.pharmacyProduct.update({
          where: { id: existing.id },
          data: {
            ...(sellingPrice !== undefined && sellingPrice !== ""
              ? { sellingPrice: money(sellingPrice) }
              : {}),
            ...(reorderLevel !== undefined && reorderLevel !== ""
              ? { reorderLevel: parseInt(reorderLevel) || 0 }
              : {}),
          },
        });
      } else {
        product = await prisma.pharmacyProduct.create({
          data: {
            facilityId,
            name,
            category,
            unit,
            sellingPrice:
              sellingPrice !== undefined && sellingPrice !== ""
                ? money(sellingPrice)
                : 0,
            reorderLevel: parseInt(reorderLevel) || 0,
          },
        });
      }
    }

    const batch = await prisma.$transaction(async (db) => {
      const b = await db.drugBatch.create({
        data: {
          drugName: product.name,
          drugNameChichewa: drugNameChichewa || null,
          category: product.category,
          unit: product.unit,
          batchNumber,
          supplierId: supplierId || null,
          quantityReceived: qty,
          quantityRemaining: qty,
          manufactureDate: manufactureDate ? new Date(manufactureDate) : null,
          expiryDate: expiry,
          receivedById: req.user.id,
          facilityId,
          minimumStock: parseInt(minimumStock) || 0,
          reorderPoint: reorderPoint
            ? parseInt(reorderPoint)
            : product.reorderLevel,
          notes: notes || null,
        },
      });
      await db.batchCost.create({ data: { batchId: b.id, unitCost } });
      await db.drugTransaction.create({
        data: {
          batchId: b.id,
          facilityId,
          transactionType: "IN",
          quantity: qty,
          quantityBefore: 0,
          quantityAfter: qty,
          performedById: req.user.id,
          notes: `Stock received — batch ${batchNumber}`,
        },
      });
      return b;
    });

    res.status(201).json({ success: true, data: batch });
  } catch (err) {
    if (err.status)
      return res
        .status(err.status)
        .json({ success: false, message: err.message });
    next(err);
  }
};

// ─── DISPENSING ──────────────────────────────────────────────────────────────

// POST /api/pharmacy/dispense — dispense drug using FEFO logic
export const dispense = async (req, res, next) => {
  try {
    const facilityId = req.user.facility?.id;
    if (!facilityId)
      return res
        .status(403)
        .json({ success: false, message: "No facility assigned." });

    const { drugName, quantity, patientName, patientId, requestId, notes } =
      req.body;

    if (!drugName || !quantity || !patientName)
      return res.status(400).json({
        success: false,
        message: "drugName, quantity and patientName are required.",
      });

    const qty = parseInt(quantity);

    // FEFO — get active batches for this drug ordered by earliest expiry first
    const batches = await prisma.drugBatch.findMany({
      where: {
        facilityId,
        drugName: { equals: drugName, mode: "insensitive" },
        expiryDate: { gt: new Date() },
        status: "ACTIVE",
        quantityRemaining: { gt: 0 },
      },
      orderBy: { expiryDate: "asc" },
    });

    const totalAvailable = batches.reduce(
      (sum, b) => sum + b.quantityRemaining,
      0,
    );
    if (totalAvailable < qty)
      return res.status(400).json({
        success: false,
        message: `Insufficient stock. Available: ${totalAvailable}, Requested: ${qty}`,
      });

    // Deduct from batches using FEFO
    let remaining = qty;
    const transactions = [];

    for (const batch of batches) {
      if (remaining <= 0) break;
      const deduct = Math.min(remaining, batch.quantityRemaining);
      const newQty = batch.quantityRemaining - deduct;

      await prisma.drugBatch.update({
        where: { id: batch.id },
        data: {
          quantityRemaining: newQty,
          status: newQty === 0 ? "DEPLETED" : "ACTIVE",
        },
      });

      const tx = await prisma.drugTransaction.create({
        data: {
          batchId: batch.id,
          facilityId,
          transactionType: "OUT",
          quantity: deduct,
          quantityBefore: batch.quantityRemaining,
          quantityAfter: newQty,
          patientName,
          patientId: patientId || null,
          requestId: requestId || null,
          performedById: req.user.id,
          notes: notes || null,
        },
      });

      transactions.push(tx);
      remaining -= deduct;
    }

    res.status(201).json({ success: true, data: transactions });
  } catch (err) {
    next(err);
  }
};

// ─── ADJUSTMENTS ─────────────────────────────────────────────────────────────

// POST /api/pharmacy/adjustments — record stock adjustment
export const recordAdjustment = async (req, res, next) => {
  try {
    const facilityId = req.user.facility?.id;
    if (!facilityId)
      return res
        .status(403)
        .json({ success: false, message: "No facility assigned." });

    const { batchId, quantity, reason, notes } = req.body;

    if (!batchId || !quantity || !reason)
      return res.status(400).json({
        success: false,
        message: "batchId, quantity and reason are required.",
      });

    const batch = await prisma.drugBatch.findUnique({ where: { id: batchId } });
    if (!batch)
      return res
        .status(404)
        .json({ success: false, message: "Batch not found." });

    const qty = parseInt(quantity);
    const newQty = Math.max(0, batch.quantityRemaining + qty);

    await prisma.drugBatch.update({
      where: { id: batchId },
      data: {
        quantityRemaining: newQty,
        status: newQty === 0 ? "DEPLETED" : "ACTIVE",
      },
    });

    const tx = await prisma.drugTransaction.create({
      data: {
        batchId,
        facilityId,
        transactionType: "ADJUSTMENT",
        quantity: Math.abs(qty),
        quantityBefore: batch.quantityRemaining,
        quantityAfter: newQty,
        reason,
        performedById: req.user.id,
        notes: notes || null,
      },
    });

    res.status(201).json({ success: true, data: tx });
  } catch (err) {
    next(err);
  }
};

// ─── PHARMACY REQUESTS ───────────────────────────────────────────────────────

// GET /api/pharmacy/requests — list all requests for this facility
export const getRequests = async (req, res, next) => {
  try {
    const facilityId = req.user.facility?.id;
    if (!facilityId)
      return res
        .status(403)
        .json({ success: false, message: "No facility assigned." });

    const { status } = req.query;
    const requests = await prisma.pharmacyRequest.findMany({
      where: {
        facilityId,
        ...(status ? { status } : {}),
      },
      include: {
        items: true,
        requestedBy: {
          select: { firstName: true, lastName: true, role: true },
        },
        fulfilledBy: { select: { firstName: true, lastName: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    // PharmacyRequest.referralId has no Prisma relation — attach manually
    const referralIds = [
      ...new Set(requests.map((r) => r.referralId).filter(Boolean)),
    ];
    const referrals = referralIds.length
      ? await prisma.referral.findMany({
          where: { id: { in: referralIds } },
          select: {
            id: true,
            reason: true,
            urgency: true,
            status: true,
            destinationFacility: { select: { name: true } },
          },
        })
      : [];
    const referralById = Object.fromEntries(referrals.map((f) => [f.id, f]));

    res.json({
      success: true,
      data: requests.map((r) => ({
        ...r,
        referral: r.referralId ? referralById[r.referralId] || null : null,
      })),
    });
  } catch (err) {
    next(err);
  }
};

// POST /api/pharmacy/requests — create a new pharmacy request
export const createRequest = async (req, res, next) => {
  try {
    const facilityId = req.user.facility?.id;
    if (!facilityId)
      return res
        .status(403)
        .json({ success: false, message: "No facility assigned." });

    const {
      patientName,
      patientAge,
      diagnosis,
      referralId,
      memberId,
      visitId,
      notes,
      items,
    } = req.body;

    if (!patientName || !items || items.length === 0)
      return res.status(400).json({
        success: false,
        message: "patientName and at least one item are required.",
      });

    const request = await prisma.pharmacyRequest.create({
      data: {
        facilityId,
        patientName,
        patientAge: patientAge ? parseInt(patientAge) : null,
        diagnosis: diagnosis || null,
        referralId: referralId || null,
        memberId: memberId || null,
        visitId: visitId || null,
        requestedById: req.user.id,
        prescribedAt: new Date(),
        notes: notes || null,
        items: {
          create: items.map((item) => ({
            drugName: item.drugName,
            quantityRequested: parseInt(item.quantityRequested),
            dosage: item.dosage || null,
            frequency: item.frequency || null,
            duration: item.duration || null,
            notes: item.notes || null,
          })),
        },
      },
      include: { items: true },
    });

    res.status(201).json({ success: true, data: request });
  } catch (err) {
    next(err);
  }
};

// PATCH /api/pharmacy/requests/:id/reject — pharmacist declines a prescription
// (wrong drug, no stock, contraindication) and sends it back to the prescriber.
export const rejectRequest = async (req, res, next) => {
  try {
    const facilityId = req.user.facility?.id;
    if (!facilityId)
      return res
        .status(403)
        .json({ success: false, message: "No facility assigned." });

    const { reason } = req.body;
    if (!reason || !reason.trim())
      return res.status(400).json({
        success: false,
        message: "A reason is required so the prescriber can act on it.",
      });

    const existing = await prisma.pharmacyRequest.findFirst({
      where: { id: req.params.id, facilityId },
    });
    if (!existing)
      return res
        .status(404)
        .json({ success: false, message: "Prescription not found." });
    if (existing.status === "FULFILLED")
      return res.status(409).json({
        success: false,
        message: "Already fulfilled — cannot reject.",
      });

    const updated = await prisma.pharmacyRequest.update({
      where: { id: req.params.id },
      data: {
        status: "REJECTED",
        rejectedAt: new Date(),
        rejectReason: reason.trim(),
        fulfilledById: req.user.id,
      },
    });

    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
};

// PATCH /api/pharmacy/requests/:id/fulfill — fulfill a pharmacy request
export const fulfillRequest = async (req, res, next) => {
  try {
    const facilityId = req.user.facility?.id;
    if (!facilityId)
      return res
        .status(403)
        .json({ success: false, message: "No facility assigned." });

    const request = await prisma.pharmacyRequest.findUnique({
      where: { id: req.params.id },
      include: { items: true },
    });

    if (!request || request.facilityId !== facilityId)
      return res
        .status(404)
        .json({ success: false, message: "Request not found." });

    // Block re-dispense once fully done; allow continuing a partial fill
    if (request.status === "FULFILLED" || request.status === "REJECTED")
      return res.status(409).json({
        success: false,
        message: "This request has already been processed.",
      });
    if (!["PENDING", "PARTIALLY_FULFILLED"].includes(request.status))
      return res.status(409).json({
        success: false,
        message: "This request has already been processed.",
      });

    const { fulfilledItems, notes } = req.body;
    // fulfilledItems: [{ itemId, quantityFulfilled }] — quantityFulfilled is
    // the TOTAL desired for this attempt (capped at remaining - already given)
    if (!Array.isArray(fulfilledItems) || fulfilledItems.length === 0)
      return res
        .status(400)
        .json({ success: false, message: "fulfilledItems is required." });

    // Check stock for every item first, so nothing is half-dispensed.
    // The pharmacist may substitute a different in-stock drug per item.
    for (const fi of fulfilledItems) {
      const item = request.items.find((i) => i.id === fi.itemId);
      if (!item) continue;
      const override = fi.drugName ? String(fi.drugName).trim() : "";
      if (override && override !== item.drugName) {
        await prisma.pharmacyRequestItem.update({
          where: { id: item.id },
          data: { drugName: override },
        });
        item.drugName = override;
      }
      const desiredTotal = Math.max(parseInt(fi.quantityFulfilled) || 0, 0);
      const already = item.quantityFulfilled || 0;
      const remainingAllowed = Math.max(0, item.quantityRequested - already);
      // Only the delta is dispensed this round (never re-dispense prior qty)
      const wanted = Math.min(
        Math.max(desiredTotal - already, 0),
        remainingAllowed,
      );
      if (wanted === 0) continue;
      const stock = await prisma.drugBatch.aggregate({
        where: {
          facilityId,
          drugName: { equals: item.drugName, mode: "insensitive" },
          expiryDate: { gt: new Date() },
          status: "ACTIVE",
          quantityRemaining: { gt: 0 },
        },
        _sum: { quantityRemaining: true },
      });
      const available = stock._sum.quantityRemaining || 0;
      if (available < wanted)
        return res.status(400).json({
          success: false,
          message: `Not enough in-date stock of ${item.drugName}. Available: ${available}, needed: ${wanted}.`,
        });
    }

    // Fully fulfilled only when every item's TOTAL reaches quantityRequested
    let allFulfilled = true;
    for (const fi of fulfilledItems) {
      const item = request.items.find((i) => i.id === fi.itemId);
      if (!item) {
        allFulfilled = false;
        continue;
      }

      const desiredTotal = Math.max(parseInt(fi.quantityFulfilled) || 0, 0);
      const already = item.quantityFulfilled || 0;
      const nextTotal = Math.min(
        Math.max(desiredTotal, already),
        item.quantityRequested,
      );
      const qtyDelta = nextTotal - already;

      await prisma.pharmacyRequestItem.update({
        where: { id: fi.itemId },
        data: { quantityFulfilled: nextTotal },
      });

      if (nextTotal < item.quantityRequested) allFulfilled = false;

      // Dispense only this round's delta using FEFO
      if (qtyDelta > 0) {
        const batches = await prisma.drugBatch.findMany({
          where: {
            facilityId,
            drugName: { equals: item.drugName, mode: "insensitive" },
            expiryDate: { gt: new Date() },
            status: "ACTIVE",
            quantityRemaining: { gt: 0 },
          },
          orderBy: { expiryDate: "asc" },
        });

        let remaining = qtyDelta;
        for (const batch of batches) {
          if (remaining <= 0) break;
          const deduct = Math.min(remaining, batch.quantityRemaining);
          const newQty = batch.quantityRemaining - deduct;

          await prisma.drugBatch.update({
            where: { id: batch.id },
            data: {
              quantityRemaining: newQty,
              status: newQty === 0 ? "DEPLETED" : "ACTIVE",
            },
          });

          await prisma.drugTransaction.create({
            data: {
              batchId: batch.id,
              facilityId,
              transactionType: "OUT",
              quantity: deduct,
              quantityBefore: batch.quantityRemaining,
              quantityAfter: newQty,
              patientName: request.patientName,
              patientId: request.memberId || null,
              memberId: request.memberId || null,
              visitId: request.visitId || null,
              referralId: request.referralId || null,
              requestId: request.id,
              performedById: req.user.id,
            },
          });

          remaining -= deduct;
        }
      }
    }

    // Items not listed in this attempt keep their prior totals; only mark
    // FULFILLED when every requested item is fully given
    if (allFulfilled) {
      allFulfilled = request.items.every(
        (i) =>
          (i.quantityFulfilled || 0) >= i.quantityRequested ||
          fulfilledItems.some((f) => f.itemId === i.id),
      );
      for (const i of request.items) {
        const sent = fulfilledItems.find((f) => f.itemId === i.id);
        if (!sent) {
          allFulfilled = false;
          break;
        }
        const desired = Math.max(parseInt(sent.quantityFulfilled) || 0, 0);
        if (Math.min(desired, i.quantityRequested) < i.quantityRequested) {
          allFulfilled = false;
          break;
        }
      }
    }

    const updated = await prisma.pharmacyRequest.update({
      where: { id: req.params.id },
      data: {
        status: allFulfilled ? "FULFILLED" : "PARTIALLY_FULFILLED",
        fulfilledById: req.user.id,
        fulfilledAt: new Date(),
        notes: notes || request.notes,
      },
    });
    // Closing the loop: the pharmacist handing over the drugs IS the
    // treatment — the referral flips to TREATED automatically (never
    // silently COMPLETED; the feedback/closure step still belongs to
    // the nurse and the CCW).
    if (request.referralId && updated.status === "FULFILLED") {
      await prisma.referral.updateMany({
        where: {
          id: request.referralId,
          status: { notIn: ["COMPLETED", "MISSED"] },
        },
        data: { status: "TREATED", treatedAt: new Date() },
      });
    }
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
};

// ─── ALERTS & REPORTS ────────────────────────────────────────────────────────

// GET /api/pharmacy/alerts — expiry and low stock alerts
export const getAlerts = async (req, res, next) => {
  try {
    const facilityId = req.user.facility?.id;
    if (!facilityId)
      return res
        .status(403)
        .json({ success: false, message: "No facility assigned." });

    const in90Days = new Date();
    in90Days.setDate(in90Days.getDate() + 90);

    const expiringBatches = await prisma.drugBatch.findMany({
      where: {
        facilityId,
        status: "ACTIVE",
        expiryDate: { lte: in90Days },
      },
      orderBy: { expiryDate: "asc" },
    });

    // Low stock: quantity <= reorderPoint
    const lowStock = await prisma.$queryRaw`
      SELECT * FROM drug_batches
      WHERE facility_id = ${facilityId}
        AND status = 'ACTIVE'
        AND quantity_remaining <= reorder_point
      ORDER BY quantity_remaining ASC
    `;

    res.json({
      success: true,
      data: {
        expiring: expiringBatches,
        lowStock,
      },
    });
  } catch (err) {
    next(err);
  }
};

// GET /api/pharmacy/analytics — the numbers a DHO asks for
// Covers the whole staged flow: prescribed → fulfilled, dispensing volume,
// top drugs, stock health and expiry losses.
export const getAnalytics = async (req, res, next) => {
  try {
    const facilityId = req.user.facility?.id;
    if (!facilityId)
      return res
        .status(403)
        .json({ success: false, message: "No facility assigned." });

    const days = Math.min(Math.max(parseInt(req.query.days) || 30, 7), 180);
    const since = new Date();
    since.setDate(since.getDate() - days);

    const [
      requestsInRange,
      fulfilledInRange,
      outTransactions,
      statusCounts,
      batches,
      expiringSoon,
      expired,
      lowStock,
    ] = await Promise.all([
      prisma.pharmacyRequest.count({
        where: { facilityId, createdAt: { gte: since } },
      }),
      prisma.pharmacyRequest.findMany({
        where: {
          facilityId,
          status: { in: ["FULFILLED", "PARTIALLY_FULFILLED"] },
          fulfilledAt: { gte: since },
        },
        select: { prescribedAt: true, fulfilledAt: true, status: true },
      }),
      prisma.drugTransaction.findMany({
        where: {
          facilityId,
          transactionType: "OUT",
          createdAt: { gte: since },
        },
        select: {
          quantity: true,
          createdAt: true,
          batch: { select: { drugName: true, unit: true } },
        },
      }),
      prisma.pharmacyRequest.groupBy({
        by: ["status"],
        where: { facilityId, createdAt: { gte: since } },
        _count: { _all: true },
      }),
      prisma.drugBatch.findMany({
        where: { facilityId, status: "ACTIVE" },
        select: { quantityRemaining: true, expiryDate: true },
      }),
      prisma.drugBatch.findMany({
        where: {
          facilityId,
          status: "ACTIVE",
          expiryDate: { gt: new Date(), lte: new Date(Date.now() + 30 * 864e5) },
        },
        select: { id: true, drugName: true, batchNumber: true, quantityRemaining: true, expiryDate: true },
        orderBy: { expiryDate: "asc" },
        take: 20,
      }),
      prisma.drugBatch.findMany({
        where: {
          facilityId,
          status: "ACTIVE",
          expiryDate: { lte: new Date() },
        },
        select: { id: true, drugName: true, batchNumber: true, quantityRemaining: true, expiryDate: true },
        orderBy: { expiryDate: "asc" },
        take: 20,
      }),
      prisma.$queryRaw`
        SELECT drug_name, batch_number, quantity_remaining, reorder_point, expiry_date
        FROM drug_batches
        WHERE facility_id = ${facilityId}
          AND status = 'ACTIVE'
          AND quantity_remaining <= reorder_point
          AND expiry_date > NOW()
        ORDER BY quantity_remaining ASC
        LIMIT 20
      `,
    ]);

    // Prescription fill rate
    const fillRate = requestsInRange > 0 ? fulfilledInRange.length / requestsInRange : 0;

    // Turnaround: prescribed → fulfilled (hours)
    const turnarounds = fulfilledInRange
      .filter((r) => r.prescribedAt && r.fulfilledAt)
      .map(
        (r) =>
          (new Date(r.fulfilledAt) - new Date(r.prescribedAt)) /
          (1000 * 60 * 60),
      );
    const avgTurnaroundHours = turnarounds.length
      ? Math.round((turnarounds.reduce((a, b) => a + b, 0) / turnarounds.length) * 10) / 10
      : null;

    // Units dispensed per day
    const perDay = {};
    for (let i = 0; i < days; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      perDay[d.toISOString().slice(0, 10)] = 0;
    }
    outTransactions.forEach((tx) => {
      const key = new Date(tx.createdAt).toISOString().slice(0, 10);
      if (key in perDay) perDay[key] += tx.quantity;
    });
    const daily = Object.entries(perDay)
      .map(([date, units]) => ({ date, units }))
      .reverse();

    // Top drugs by units dispensed
    const byDrug = {};
    outTransactions.forEach((tx) => {
      const name = tx.batch?.drugName || "Unknown";
      byDrug[name] = (byDrug[name] || 0) + tx.quantity;
    });
    const topDrugs = Object.entries(byDrug)
      .map(([name, units]) => ({ name, units }))
      .sort((a, b) => b.units - a.units)
      .slice(0, 10);

    // Stock health
    const activeUnits = batches.reduce((sum, b) => sum + b.quantityRemaining, 0);
    const expiringUnits = expiringSoon.reduce((s, b) => s + b.quantityRemaining, 0);
    const expiredUnits = expired.reduce((s, b) => s + b.quantityRemaining, 0);

    // Wastage: units in batches already past expiry
    res.json({
      success: true,
      data: {
        periodDays: days,
        prescriptions: {
          created: requestsInRange,
          fulfilled: fulfilledInRange.length,
          fillRate: Math.round(fillRate * 1000) / 10,
          avgTurnaroundHours,
          byStatus: statusCounts.map((s) => ({
            status: s.status,
            count: s._count._all,
          })),
        },
        dispensing: {
          totalUnits: outTransactions.reduce((s, t) => s + t.quantity, 0),
          transactions: outTransactions.length,
          daily,
          topDrugs,
        },
        stock: {
          activeBatches: batches.length,
          activeUnits,
          lowStockCount: Array.isArray(lowStock) ? lowStock.length : 0,
          lowStock: Array.isArray(lowStock)
            ? lowStock.map((b) => ({
                drugName: b.drug_name,
                batchNumber: b.batch_number,
                quantityRemaining: Number(b.quantity_remaining),
                reorderPoint: Number(b.reorder_point),
                expiryDate: b.expiry_date,
              }))
            : [],
          expiringSoonCount: expiringSoon.length,
          expiringSoonUnits: expiringUnits,
          expiringSoon: expiringSoon.map((b) => ({
            id: b.id,
            drugName: b.drugName,
            batchNumber: b.batchNumber,
            quantityRemaining: b.quantityRemaining,
            expiryDate: b.expiryDate,
          })),
          expiredCount: expired.length,
          expiredUnits,
          expired: expired.map((b) => ({
            id: b.id,
            drugName: b.drugName,
            batchNumber: b.batchNumber,
            quantityRemaining: b.quantityRemaining,
            expiryDate: b.expiryDate,
          })),
        },
      },
    });
  } catch (err) {
    next(err);
  }
};

// GET /api/pharmacy/transactions — transaction log
export const getTransactions = async (req, res, next) => {
  try {
    const facilityId = req.user.facility?.id;
    if (!facilityId)
      return res
        .status(403)
        .json({ success: false, message: "No facility assigned." });

    const { from, to, type, drugName } = req.query;

    const transactions = await prisma.drugTransaction.findMany({
      where: {
        facilityId,
        ...(type ? { transactionType: type } : {}),
        ...(from || to
          ? {
              createdAt: {
                ...(from ? { gte: new Date(from) } : {}),
                ...(to ? { lte: new Date(to) } : {}),
              },
            }
          : {}),
        ...(drugName
          ? { batch: { drugName: { contains: drugName, mode: "insensitive" } } }
          : {}),
      },
      include: {
        batch: { select: { drugName: true, batchNumber: true, unit: true } },
        performedBy: {
          select: { firstName: true, lastName: true, role: true },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 500,
    });

    res.json({ success: true, data: transactions });
  } catch (err) {
    next(err);
  }
};

// GET /api/pharmacy/suppliers — list suppliers visible to this user.
// SUPER_ADMIN sees everything (and creates global ones); facility staff see
// global suppliers plus their own facility's.
export const getSuppliers = async (req, res, next) => {
  try {
    const facilityId = req.user.facility?.id;
    const isSuper = req.user.role === "SUPER_ADMIN";
    const suppliers = await prisma.drugSupplier.findMany({
      where: {
        isActive: true,
        ...(isSuper
          ? {}
          : {
              OR: [
                { facilityId: null },
                ...(facilityId ? [{ facilityId }] : []),
              ],
            }),
      },
      include: { facility: { select: { name: true } } },
      orderBy: { name: "asc" },
    });
    res.json({ success: true, data: suppliers });
  } catch (err) {
    next(err);
  }
};

const SUPPLIER_TYPES = ["CMST", "NGO", "PRIVATE", "DONATION"];

// POST /api/pharmacy/suppliers — create supplier.
// SUPER_ADMIN → global (every facility sees it); anyone else → only their
// own hospital/clinic.
export const createSupplier = async (req, res, next) => {
  try {
    const { name, type, contactName, phone, email } = req.body;
    if (!name?.trim() || !type)
      return res
        .status(400)
        .json({ success: false, message: "name and type are required." });
    if (!SUPPLIER_TYPES.includes(type))
      return res
        .status(400)
        .json({ success: false, message: "Unknown supplier type." });

    const isSuper = req.user.role === "SUPER_ADMIN";
    const facilityId = isSuper ? null : req.user.facility?.id;
    if (!isSuper && !facilityId)
      return res
        .status(403)
        .json({ success: false, message: "No facility assigned." });

    const clash = await prisma.drugSupplier.findFirst({
      where: {
        name: { equals: name.trim(), mode: "insensitive" },
        facilityId,
        isActive: true,
      },
    });
    if (clash)
      return res.status(409).json({
        success: false,
        message: isSuper
          ? "That supplier already exists globally."
          : "That supplier already exists for this facility.",
      });

    const supplier = await prisma.drugSupplier.create({
      data: {
        name: name.trim(),
        type,
        contactName: contactName || null,
        phone: phone || null,
        email: email || null,
        facilityId,
      },
      include: { facility: { select: { name: true } } },
    });
    res.status(201).json({ success: true, data: supplier });
  } catch (err) {
    next(err);
  }
};
