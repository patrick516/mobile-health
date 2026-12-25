import prisma from "../../config/db.js";

const OFFSET = 2 * 3600e3; // Malawi time
const DAY = 864e5;
const day = (d) => new Date(d.getTime() + OFFSET).toISOString().slice(0, 10);
const valid = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || "") && !Number.isNaN(Date.parse(s));

export const report = async (req, res, next) => {
  try {
    const facilityId = req.user.facility?.id;
    if (!facilityId) return res.status(403).json({ success: false, message: "No facility assigned." });

    const q = String(req.query.q || "").trim().toLowerCase();
    const { payment } = req.query;
    const to = valid(req.query.to) ? req.query.to : day(new Date());
    let from = valid(req.query.from) ? req.query.from : null;
    if (!from) {
      const first = await prisma.sale.findFirst({ where: { facilityId }, orderBy: { createdAt: "asc" } });
      from = first ? day(first.createdAt) : to;
    }
    const start = Date.parse(from), end = Date.parse(to) + DAY;
    const length = Math.max(end - start, DAY);
    const span = length / DAY;
    const group = ["day", "month", "year"].includes(req.query.group)
      ? req.query.group : span <= 62 ? "day" : span <= 800 ? "month" : "year";
    const size = { day: 10, month: 7, year: 4 }[group];

    const sales = await prisma.sale.findMany({
      where: {
        facilityId,
        ...(payment ? { paymentMethod: payment } : {}),
        createdAt: { gte: new Date(start - length - OFFSET), lt: new Date(end - OFFSET) },
      },
      include: { items: true },
      orderBy: { createdAt: "desc" },
    });

    const series = {};
    for (let t = start; t < end; t += DAY) {
      const k = new Date(t).toISOString().slice(0, size);
      series[k] ||= { period: k, revenue: 0, profit: 0 };
    }
    const now = { revenue: 0, profit: 0, sales: 0, units: 0 };
    const before = { revenue: 0, profit: 0, sales: 0, units: 0 };
    const drugs = {}, pay = {}, rows = [];

    for (const s of sales) {
      // With a drug search, count only the matching lines
      const items = s.items.filter((i) => !q || i.productName.toLowerCase().includes(q));
      if (!items.length) continue;
      const d = day(s.createdAt);
      const current = Date.parse(d) >= start;
      const total = current ? now : before;
      let revenue = 0, profit = 0;
      for (const i of items) {
        const r = i.quantity * Number(i.unitPrice);
        const p = r - i.quantity * Number(i.unitCost);
        revenue += r; profit += p; total.units += i.quantity;
        if (current) {
          drugs[i.productName] ||= { name: i.productName, units: 0, revenue: 0, profit: 0 };
          drugs[i.productName].units += i.quantity;
          drugs[i.productName].revenue += r;
          drugs[i.productName].profit += p;
        }
      }
      total.revenue += revenue; total.profit += profit; total.sales += 1;
      if (!current) continue;
      const k = d.slice(0, size);
      series[k].revenue += revenue; series[k].profit += profit;
      pay[s.paymentMethod] = (pay[s.paymentMethod] || 0) + revenue;
      rows.push({
        id: s.id, date: s.createdAt, customer: s.customerName || "Walk-in",
        payment: s.paymentMethod.replace("_", " "),
        drugs: items.map((i) => `${i.productName} x ${i.quantity}`).join(", "), revenue, profit,
      });
    }

    res.json({
      success: true,
      data: {
        from, to, group, now, before,
        series: Object.values(series),
        drugs: Object.values(drugs).sort((a, b) => b.revenue - a.revenue),
        payments: Object.entries(pay).map(([method, revenue]) => ({ method: method.replace("_", " "), revenue })),
        rows,
      },
    });
  } catch (err) {
    next(err);
  }
};
