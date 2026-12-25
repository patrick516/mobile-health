import prisma from "../../config/db.js";

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const handle = (fn) => async (req, res, next) => {
  try {
    const facilityId = req.user.facility?.id;
    if (!facilityId) throw fail("No facility assigned.", 403);
    res.json({ success: true, data: await fn(req, facilityId) });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ success: false, message: err.message });
    next(err);
  }
};
const sellable = (facilityId, name) => ({
  facilityId,
  drugName: { equals: name, mode: "insensitive" },
  status: "ACTIVE",
  quantityRemaining: { gt: 0 },
  expiryDate: { gt: new Date() },
});
const findProduct = async (db, id, facilityId) => {
  const p = await db.pharmacyProduct.findFirst({ where: { id, facilityId, isActive: true } });
  if (!p) throw fail("Drug not found.", 404);
  return p;
};
const whole = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw fail("Quantity must be a whole number above 0.");
  return n;
};
const money = (v) => {
  const n = Number(v);
  if (v === "" || v == null || !(n >= 0)) throw fail("Enter a valid price.");
  return n;
};

export const listProducts = handle(async (req, facilityId) => {
  const products = await prisma.pharmacyProduct.findMany({
    where: { facilityId, isActive: true },
    orderBy: { name: "asc" },
  });
  return Promise.all(products.map(async (p) => {
    const s = await prisma.drugBatch.aggregate({
      where: sellable(facilityId, p.name),
      _sum: { quantityRemaining: true },
    });
    const stock = s._sum.quantityRemaining || 0;
    return { ...p, sellingPrice: Number(p.sellingPrice), stock, low: stock <= p.reorderLevel };
  }));
});

export const createProduct = handle(async (req, facilityId) => {
  const { name, category, unit, sellingPrice, reorderLevel } = req.body;
  if (!name?.trim() || !category || !unit) throw fail("name, category and unit are required.");
  const clash = await prisma.pharmacyProduct.findFirst({
    where: { facilityId, name: { equals: name.trim(), mode: "insensitive" } },
  });
  if (clash) throw fail("That drug already exists.", 409);
  return prisma.pharmacyProduct.create({
    data: {
      facilityId, name: name.trim(), category, unit,
      sellingPrice: money(sellingPrice),
      reorderLevel: parseInt(reorderLevel) || 0,
    },
  });
});

export const updateProduct = handle(async (req, facilityId) => {
  const p = await findProduct(prisma, req.params.id, facilityId);
  const { sellingPrice, reorderLevel, isActive } = req.body;
  return prisma.pharmacyProduct.update({
    where: { id: p.id },
    data: {
      ...(sellingPrice !== undefined && { sellingPrice: money(sellingPrice) }),
      ...(reorderLevel !== undefined && { reorderLevel: parseInt(reorderLevel) || 0 }),
      ...(isActive !== undefined && { isActive: Boolean(isActive) }),
    },
  });
});

export const listPrescriptions = handle((req, facilityId) =>
  prisma.pharmacyRequest.findMany({
    where: { facilityId, status: { in: ["PENDING", "PARTIALLY_FULFILLED"] } },
    select: { id: true, patientName: true, items: true },
    orderBy: { createdAt: "asc" },
  }));

export const createSale = handle((req, facilityId) => prisma.$transaction(async (db) => {
  const { items, paymentMethod, customerName, customerPhone } = req.body;
  const { requestId } = req.body;
  const rx = requestId ? await db.pharmacyRequest.findFirst({
    where: { id: requestId, facilityId, status: { in: ["PENDING", "PARTIALLY_FULFILLED"] } },
    include: { items: true },
  }) : null;
  if (requestId && !rx) throw fail("That prescription was already processed.", 409);
  if (!Array.isArray(items) || !items.length) throw fail("Add at least one drug.");
  if (!["CASH", "AIRTEL_MONEY", "TNM_MPAMBA"].includes(paymentMethod)) throw fail("Choose a payment method.");

  const lines = [];
  const moves = [];
  for (const item of items) {
    const p = await findProduct(db, item.productId, facilityId);
    let left = whole(item.quantity);
    // Earliest expiry goes first
    const batches = await db.drugBatch.findMany({
      where: sellable(facilityId, p.name),
      orderBy: { expiryDate: "asc" },
    });
    for (const b of batches) {
      if (!left) break;
      const take = Math.min(left, b.quantityRemaining);
      const after = b.quantityRemaining - take;
      // Fails if another sale changed this batch in the meantime
      const done = await db.drugBatch.updateMany({
        where: { id: b.id, quantityRemaining: b.quantityRemaining },
        data: { quantityRemaining: after, status: after ? "ACTIVE" : "DEPLETED" },
      });
      if (!done.count) throw fail("Stock just changed. Please try again.", 409);
      const cost = await db.batchCost.findUnique({ where: { batchId: b.id } });
      if (!cost) throw fail(`Batch ${b.batchNumber} of ${p.name} has no cost price.`);
      lines.push({
        batchId: b.id, productName: p.name, quantity: take,
        unitPrice: p.sellingPrice, unitCost: cost.unitCost,
      });
      moves.push({
        batchId: b.id, facilityId, transactionType: "OUT", quantity: take,
        quantityBefore: b.quantityRemaining, quantityAfter: after,
        patientName: customerName || "Walk-in", performedById: req.user.id,
      });
      left -= take;
    }
    if (left) throw fail(`Not enough stock of ${p.name}.`);
  }
  const total = lines.reduce((s, l) => s + l.quantity * Number(l.unitPrice), 0);
  const sale = await db.sale.create({
    data: {
      facilityId, soldById: req.user.id, paymentMethod, total,
      customerName: customerName || null, customerPhone: customerPhone || null,
      items: { create: lines },
    },
    include: { items: true },
  });
  await db.drugTransaction.createMany({
    data: moves.map((m) => ({ ...m, notes: `Sale ${sale.id}`, ...(rx && {
      requestId: rx.id, memberId: rx.memberId, referralId: rx.referralId, visitId: rx.visitId, patientName: rx.patientName,
    }) })),
  });
  if (rx) {
    const sold = {};
    for (const l of lines) sold[l.productName.toLowerCase()] = (sold[l.productName.toLowerCase()] || 0) + l.quantity;
    let complete = true;
    for (const item of rx.items) {
      const key = item.drugName.toLowerCase();
      const give = Math.min(sold[key] || 0, item.quantityRequested - item.quantityFulfilled);
      if (give > 0) {
        sold[key] -= give;
        await db.pharmacyRequestItem.update({ where: { id: item.id }, data: { quantityFulfilled: { increment: give } } });
      }
      if (item.quantityFulfilled + give < item.quantityRequested) complete = false;
    }
    const claimed = await db.pharmacyRequest.updateMany({
      where: { id: rx.id, updatedAt: rx.updatedAt },
      data: { status: complete ? "FULFILLED" : "PARTIALLY_FULFILLED", fulfilledById: req.user.id, fulfilledAt: new Date() },
    });
    if (!claimed.count) throw fail("Prescription just changed. Please try again.", 409);
  }
  return sale;
}));
