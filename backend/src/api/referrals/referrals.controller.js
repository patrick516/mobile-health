import prisma from "../../config/db.js";
import { sendSms } from "../../utils/sms.js";
import { buildVillageScope } from "../../middleware/auth.js";

// GET /api/referrals?status=&urgency=&chwId=&from=&to=&taId=
export const getReferrals = async (req, res, next) => {
  try {
    const {
      status,
      urgency,
      chwId,
      from,
      to,
      taId,
      page = 1,
      limit = 50,
    } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    const villageScope = buildVillageScope(req.user, taId);
    const hasScope = Object.keys(villageScope).length > 0;

    const where = {
      ...(status ? { status } : {}),
      ...(urgency ? { urgency } : {}),
      ...(chwId ? { referringUserId: chwId } : {}),
      ...(from || to
        ? {
            createdAt: {
              ...(from ? { gte: new Date(from) } : {}),
              ...(to ? { lte: new Date(to) } : {}),
            },
          }
        : {}),
      ...(hasScope ? { member: { household: { village: villageScope } } } : {}),
    };

    const [referrals, total] = await Promise.all([
      prisma.referral.findMany({
        where,
        include: {
          member: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              sex: true,
              dateOfBirth: true,
              estimatedAge: true,
            },
          },
          referringUser: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              phoneNumber: true,
            },
          },
          destinationFacility: true,
          visit: {
            select: {
              id: true,
              visitedAt: true,
              symptoms: true,
              muacStatus: true,
            },
          },
        },
        orderBy: [{ urgency: "asc" }, { createdAt: "desc" }],
        skip,
        take: parseInt(limit),
      }),
      prisma.referral.count({ where }),
    ]);

    // Attach linked pharmacy queue entry (no Prisma relation on referralId)
    const ids = referrals.map((r) => r.id);
    const requests = ids.length
      ? await prisma.pharmacyRequest.findMany({
          where: { referralId: { in: ids } },
          select: {
            id: true,
            referralId: true,
            status: true,
            diagnosis: true,
            createdAt: true,
            items: {
              select: {
                id: true,
                drugName: true,
                quantityRequested: true,
                quantityFulfilled: true,
                notes: true,
              },
            },
          },
          orderBy: { createdAt: "desc" },
        })
      : [];
    const byReferral = {};
    for (const req of requests) {
      if (req.referralId && !byReferral[req.referralId])
        byReferral[req.referralId] = req;
    }
    const data = referrals.map((r) => ({
      ...r,
      pharmacyRequest: byReferral[r.id] || null,
    }));

    res.json({
      success: true,
      data,
      pagination: {
        total,
        page: parseInt(page),
        limit: parseInt(limit),
        totalPages: Math.ceil(total / parseInt(limit)),
      },
    });
  } catch (err) {
    next(err);
  }
};

// GET /api/referrals/:id
export const getReferral = async (req, res, next) => {
  try {
    const referral = await prisma.referral.findUnique({
      where: { id: req.params.id },
      include: {
        member: true,
        referringUser: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            phoneNumber: true,
          },
        },
        destinationFacility: true,
        visit: true,
      },
    });
    if (!referral)
      return res
        .status(404)
        .json({ success: false, message: "Referral not found." });

    // ── Enforce zone/TA/district scoping ──
    if (req.user.scopeLevel !== "ALL") {
      const scope = buildVillageScope(req.user);
      const allowed = await prisma.referral.findFirst({
        where: { id: referral.id, member: { household: { village: scope } } },
        select: { id: true },
      });
      if (!allowed) {
        return res.status(403).json({
          success: false,
          message: "You do not have access to this referral.",
        });
      }
    }

    res.json({ success: true, data: referral });
  } catch (err) {
    next(err);
  }
};

// POST /api/referrals
export const createReferral = async (req, res, next) => {
  try {
    const {
      localId,
      visitId,
      memberId,
      destinationFacilityId,
      reason,
      urgency,
      dueBy,
      smsToFamily,
    } = req.body;

    if (!localId || !visitId || !memberId || !reason || !urgency) {
      return res.status(400).json({
        success: false,
        message: "localId, visitId, memberId, reason and urgency are required.",
      });
    }

    const referral = await prisma.referral.create({
      data: {
        localId,
        visitId,
        memberId,
        referringUserId: req.user.id,
        destinationFacilityId: destinationFacilityId || null,
        reason,
        urgency,
        status: "PENDING",
        dueBy: dueBy ? new Date(dueBy) : null,
        syncedAt: new Date(),
      },
      include: {
        member: true,
        destinationFacility: true,
      },
    });

    // SMS to family head if phone available and requested
    if (smsToFamily && referral.member) {
      const household = await prisma.household.findFirst({
        where: { members: { some: { id: memberId } } },
      });
      if (household?.headPhone) {
        const facility =
          referral.destinationFacility?.name || "the nearest health facility";
        const patientName =
          `${referral.member.firstName} ${referral.member.lastName}`.trim();
        await sendSms(
          household.headPhone,
          `MobileHealth Alert: ${patientName} has been referred to ${facility}. Please go as soon as possible.`,
        );
      }
    }

    res.status(201).json({ success: true, data: referral });
  } catch (err) {
    next(err);
  }
};

// PATCH /api/referrals/:id — Nurse updates status + sends feedback to CHW
export const updateReferral = async (req, res, next) => {
  try {
    const { status, diagnosis, treatmentGiven, feedbackNote, medications } =
      req.body;

    // Medication the nurse prescribes (blank rows are ignored)
    const meds = (Array.isArray(medications) ? medications : [])
      .slice(0, 20)
      .map((m) => ({
        drugName: String(m?.drugName || "").trim(),
        quantityRequested: parseInt(m?.quantityRequested),
        dosage: m?.dosage ? String(m.dosage).trim().slice(0, 60) : null,
        frequency: m?.frequency ? String(m.frequency).trim().slice(0, 60) : null,
        duration: m?.duration ? String(m.duration).trim().slice(0, 60) : null,
        notes: m?.notes ? String(m.notes).trim().slice(0, 200) : null,
      }))
      .filter((m) => m.drugName && m.quantityRequested > 0);

    // A prescription is sent the moment the patient arrives (or refined
    // while still ARRIVED) — the pharmacist's queue is the treatment trail
    if (meds.length > 0 && !["ARRIVED", "TREATED"].includes(status))
      return res.status(400).json({
        success: false,
        message:
          "A prescription can only be sent once the patient has arrived.",
      });
    if (meds.length > 0 && !req.user.facilityId)
      return res.status(400).json({
        success: false,
        message:
          "Your account has no facility, so a prescription cannot be sent to a pharmacy.",
      });

    const current = await prisma.referral.findUnique({
      where: { id: req.params.id },
    });
    if (!current)
      return res
        .status(404)
        .json({ success: false, message: "Referral not found." });

    // Scope: the user's area, or the facility the patient was referred to
    if (req.user.scopeLevel !== "ALL") {
      const inScope = await prisma.referral.findFirst({
        where: {
          id: current.id,
          OR: [
            { member: { household: { village: buildVillageScope(req.user) } } },
            ...(req.user.facilityId
              ? [{ destinationFacilityId: req.user.facilityId }]
              : []),
          ],
        },
        select: { id: true },
      });
      if (!inScope) {
        return res.status(403).json({
          success: false,
          message: "You do not have access to this referral.",
        });
      }
    }
    const data = {
      ...(status ? { status } : {}),
      ...(diagnosis ? { diagnosis } : {}),
      ...(treatmentGiven ? { treatmentGiven } : {}),
      ...(feedbackNote ? { feedbackNote } : {}),
      ...(status === "ARRIVED" && !current.arrivedAt
        ? { arrivedAt: new Date() }
        : {}),
      ...(status === "TREATED" && !current.treatedAt
        ? { treatedAt: new Date() }
        : {}),
      ...(status === "FEEDBACK_SENT" ? {} : {}),
      ...(["COMPLETED", "MISSED"].includes(status)
        ? { resolvedAt: new Date() }
        : {}),
    };

    // Referral update + prescription happen together, or not at all
    const referral = await prisma.$transaction(async (tx) => {
      const updated = await tx.referral.update({
        where: { id: req.params.id },
        data,
        include: {
          member: true,
          referringUser: {
            select: { phoneNumber: true, firstName: true, lastName: true },
          },
        },
      });

      if (meds.length > 0) {
        // Latest request for this referral — edit while still open, never
        // reopen a fulfilled one (prevents double-dispense loops)
        const existing = await tx.pharmacyRequest.findFirst({
          where: { referralId: updated.id },
          select: { id: true, status: true },
          orderBy: { createdAt: "desc" },
        });

        if (existing && existing.status === "FULFILLED") {
          throw Object.assign(
            new Error(
              "This patient has already been dispensed. Open a new referral if they need medication again.",
            ),
            { statusCode: 409 },
          );
        }

        if (existing && existing.status === "PENDING") {
          // Prescription edited before the pharmacist acted — replace items
          await tx.pharmacyRequestItem.deleteMany({
            where: { requestId: existing.id },
          });
          await tx.pharmacyRequest.update({
            where: { id: existing.id },
            data: {
              diagnosis: diagnosis || updated.diagnosis || null,
              items: { create: meds },
            },
          });
        } else if (existing && existing.status === "PARTIALLY_FULFILLED") {
          throw Object.assign(
            new Error(
              "Pharmacy has already started dispensing this prescription. Further changes must be made at the pharmacy.",
            ),
            { statusCode: 409 },
          );
        } else {
          const m = updated.member;
          const patientAge = m.dateOfBirth
            ? Math.floor(
                (Date.now() - new Date(m.dateOfBirth).getTime()) /
                  (365.25 * 24 * 60 * 60 * 1000),
              )
            : (m.estimatedAge ?? null);

          await tx.pharmacyRequest.create({
            data: {
              facilityId: req.user.facilityId,
              referralId: updated.id,
              patientName: `${m.firstName} ${m.lastName}`.trim(),
              patientAge,
              diagnosis: diagnosis || updated.diagnosis || null,
              requestedById: req.user.id,
              items: { create: meds },
            },
          });
        }
      }

      return updated;
    });

    res.json({ success: true, data: referral });
  } catch (err) {
    if (err?.statusCode)
      return res
        .status(err.statusCode)
        .json({ success: false, message: err.message });
    next(err);
  }
};

// GET /api/referrals/funnel?days=30 — "Referred vs Arrived" for the DHO
//
// The whole point of the closed loop: how many people we sent to a facility
// actually turned up, and how many were treated before we closed the file.
export const getReferralFunnel = async (req, res, next) => {
  try {
    const days = Math.min(Math.max(parseInt(req.query.days) || 30, 7), 365);
    const now = new Date();
    const since = new Date(now.getTime() - days * 864e5);

    const villageScope = buildVillageScope(req.user);
    const hasScope = Object.keys(villageScope).length > 0;
    const scope = hasScope
      ? { member: { household: { village: villageScope } } }
      : {};

    // Same deadline rule the escalation job applies — see referralEscalation.js
    const pastDeadline = (urgency, hours) => ({
      dueBy: null,
      urgency,
      createdAt: { lt: new Date(now.getTime() - hours * 3600e3) },
    });

    const [
      statusGroups,
      cohort,
      arrivedCohort,
      overdueNow,
      byFacilityGroup,
    ] = await Promise.all([
      prisma.referral.groupBy({
        by: ["status"],
        where: { createdAt: { gte: since }, ...scope },
        _count: { _all: true },
      }),
      prisma.referral.count({
        where: { createdAt: { gte: since }, ...scope },
      }),
      prisma.referral.findMany({
        where: {
          createdAt: { gte: since },
          arrivedAt: { not: null },
          ...scope,
        },
        select: {
          createdAt: true,
          arrivedAt: true,
          treatedAt: true,
          destinationFacilityId: true,
        },
      }),
      prisma.referral.count({
        where: {
          OR: [
            { status: "OVERDUE" },
            { status: "PENDING", dueBy: { lt: now } },
            { status: "PENDING", ...pastDeadline("EMERGENCY", 6) },
            { status: "PENDING", ...pastDeadline("URGENT", 24) },
            { status: "PENDING", ...pastDeadline("ROUTINE", 72) },
          ],
          ...scope,
        },
      }),
      prisma.referral.groupBy({
        by: ["destinationFacilityId"],
        where: { createdAt: { gte: since }, ...scope },
        _count: { _all: true },
      }),
    ]);

    const counts = Object.fromEntries(
      statusGroups.map((g) => [g.status, g._count._all]),
    );

    const arrived = arrivedCohort.length;
    const treated = arrivedCohort.filter((r) => r.treatedAt).length;

    // Median hours from "CHW sends" to "patient walks in" — the number that
    // tells a DHO whether the link is fast enough to save lives
    const hours = arrivedCohort
      .map(
        (r) =>
          (new Date(r.arrivedAt).getTime() -
            new Date(r.createdAt).getTime()) /
          3600e3,
      )
      .sort((a, b) => a - b);
    const medianHoursToArrival = hours.length
      ? hours.length % 2
        ? hours[(hours.length - 1) / 2]
        : (hours[hours.length / 2 - 1] + hours[hours.length / 2]) / 2
      : null;

    const facilityIds = [
      ...new Set(
        byFacilityGroup.map((g) => g.destinationFacilityId).filter(Boolean),
      ),
    ];
    const facilities = facilityIds.length
      ? await prisma.facility.findMany({
          where: { id: { in: facilityIds } },
          select: { id: true, name: true },
        })
      : [];
    const nameById = Object.fromEntries(facilities.map((f) => [f.id, f.name]));
    // Count arrivals in JS so referrals with no destination facility (a real
    // possibility) are still attributed rather than silently dropped
    const arrivedCountById = {};
    for (const r of arrivedCohort) {
      const key = r.destinationFacilityId ?? "__none__";
      arrivedCountById[key] = (arrivedCountById[key] || 0) + 1;
    }

    const byFacility = byFacilityGroup
      .map((g) => {
        const id = g.destinationFacilityId;
        const key = id ?? "__none__";
        const referred = g._count._all;
        const gotThere = arrivedCountById[key] || 0;
        return {
          facilityId: id,
          facility: id
            ? nameById[id] || "Unknown facility"
            : "Not specified",
          referred,
          arrived: gotThere,
          arrivalRate: referred ? Math.round((gotThere / referred) * 100) : 0,
        };
      })
      .sort((a, b) => b.referred - a.referred);

    const pct = (num, den) => (den ? Math.round((num / den) * 100) : 0);

    res.json({
      success: true,
      data: {
        periodDays: days,
        counts,
        overdueNow,
        funnel: {
          referred: cohort,
          arrived,
          treated,
          missed: counts.MISSED || 0,
        },
        rates: {
          arrivalRate: pct(arrived, cohort),
          treatmentRate: pct(treated, cohort),
        },
        medianHoursToArrival:
          medianHoursToArrival == null
            ? null
            : Math.round(medianHoursToArrival * 10) / 10,
        byFacility,
      },
    });
  } catch (err) {
    next(err);
  }
};
