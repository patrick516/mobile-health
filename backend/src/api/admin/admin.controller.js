import bcrypt from "bcryptjs";
import { randomInt } from "node:crypto";
import prisma from "../../config/db.js";
import {
  sendSms,
  APP_DOWNLOAD_LINK,
  PORTAL_LINK,
} from "../../utils/smsService.js";
import { sendEmail, buildEmail, infoBox } from "../../utils/emailService.js";

// ─── USERS
export const getUsers = async (req, res, next) => {
  try {
    const { role, isActive } = req.query;

    // Base filter
    let whereClause = {
      ...(isActive !== undefined ? { isActive: isActive === "true" } : {}),
    };

    // Role Scoping
    if (req.user.role === "SUPER_ADMIN") {
      // Super Admin can filter by ADMIN or SUPER_ADMIN. If they try to filter by anything else, default to both.
      whereClause.role =
        role && ["ADMIN", "SUPER_ADMIN"].includes(role)
          ? role
          : { in: ["ADMIN", "SUPER_ADMIN"] };
    } else if (["ADMIN", "NURSE", "PHARMACIST"].includes(req.user.role)) {
      // Facility staff only see staff in their facility. They can filter by CCW, NURSE, or PHARMACIST.
      whereClause.facilityId = req.user.facilityId;
      whereClause.role =
        role && ["CCW", "NURSE", "PHARMACIST"].includes(role)
          ? role
          : { notIn: ["SUPER_ADMIN", "ADMIN"] };
    }

    const users = await prisma.user.findMany({
      where: whereClause,
      select: {
        id: true,
        title: true,
        firstName: true,
        lastName: true,
        phoneNumber: true,
        phone: true,
        email: true,
        role: true,
        isActive: true,
        createdAt: true,
        facility: {
          select: {
            id: true,
            name: true,
            facilityType: true,
            district: { select: { name: true } },
            ta: { select: { name: true } },
          },
        },
        zoneAllocations: { select: { zone: { include: { ta: true } } } },
        taAllocations: { select: { ta: true } },
      },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    });

    res.json({ success: true, data: users });
  } catch (err) {
    next(err);
  }
};

export const createUser = async (req, res, next) => {
  try {
    const {
      title,
      firstName,
      lastName,
      phoneNumber,
      email,
      phone,
      role,
      facilityId,
      pin,
      zoneIds,
      taIds,
    } = req.body;

    if (!firstName || !lastName || !phoneNumber || !role) {
      return res.status(400).json({
        success: false,
        message: "Names, phone, and role are required.",
      });
    }

    // ─── SECURITY GUARD: Role Hierarchy Enforcement ───
    if (req.user.role === "SUPER_ADMIN" && role !== "ADMIN") {
      return res.status(403).json({
        success: false,
        message:
          "Super Admin can only create Facility Admins. Hospital staff must be added by the Admin.",
      });
    }

    if (req.user.role === "ADMIN") {
      const allowedRoles = ["CCW", "NURSE", "DISTRICT_OFFICER", "PHARMACIST"];
      if (!allowedRoles.includes(role)) {
        return res.status(403).json({
          success: false,
          message: "You are not authorized to create this role.",
        });
      }
    }

    const isWebUser = [
      "NURSE",
      "DISTRICT_OFFICER",
      "PHARMACIST",
      "ADMIN",
    ].includes(role);
    let tempPassword = null;
    let passwordHash = null;

    if (isWebUser) {
      if (!email)
        return res.status(400).json({
          success: false,
          message: "Email is required for web portal users.",
        });
      tempPassword = Math.random().toString(36).slice(-8);
      passwordHash = await bcrypt.hash(tempPassword, 12);
    }

    const plainPin = String(pin || "1234");
    const pinHash = await bcrypt.hash(plainPin, 12);

    // ─── FACILITY ASSIGNMENT LOGIC ───
    let assignedFacilityId = null;

    if (req.user.role === "SUPER_ADMIN") {
      // Super Admin creates ADMINs, so they MUST specify the facility
      assignedFacilityId = facilityId || null;
      if (!assignedFacilityId) {
        return res.status(400).json({
          success: false,
          message: "A facility must be selected for the Admin.",
        });
      }
    } else if (req.user.role === "ADMIN") {
      assignedFacilityId = facilityId || req.user.facilityId;
    }
    // ─── LIMIT: maximum 2 admins per facility ───
    if (role === "ADMIN") {
      const adminCount = await prisma.user.count({
        where: { role: "ADMIN", facilityId: assignedFacilityId },
      });
      if (adminCount >= 2) {
        return res.status(409).json({
          success: false,
          message:
            "This facility already has 2 admins. Remove one before adding another.",
        });
      }
    }

    const user = await prisma.user.create({
      data: {
        title: title || null,
        firstName,
        lastName,
        phoneNumber,
        phone: phone || null,
        email: email ? email.toLowerCase().trim() : null,
        passwordHash,
        pinHash,
        role,
        facilityId: assignedFacilityId,
        mustChangePin: true,
      },
    });

    // Handle Allocations directly in the create flow
    if (role === "CCW" && zoneIds && zoneIds.length > 0) {
      await prisma.userZoneAllocation.createMany({
        data: zoneIds.map((zoneId) => ({
          userId: user.id,
          zoneId,
          allocatedById: req.user.id,
        })),
        skipDuplicates: true,
      });
    }

    if (["NURSE"].includes(role) && taIds && taIds.length > 0) {
      await prisma.userTaAllocation.createMany({
        data: taIds.map((taId) => ({
          userId: user.id,
          taId,
          allocatedById: req.user.id,
        })),
        skipDuplicates: true,
      });
    }

    // Notify User
    try {
      if (isWebUser) {
        await sendEmail(
          user.email,
          "Welcome to MobileHealth Malawi - Your Account Details",
          buildEmail({
            heading: `Hello ${firstName},`,
            bodyHtml: `
              <p>Your account has been created. Use the credentials below to log in:</p>
              ${infoBox([
                ["Email", user.email],
                ["Temporary password", tempPassword],
              ])}
              <p>You will be asked to change this password on your first login.</p>`,
            buttonText: "Go to Portal",
            buttonLink:
              process.env.PORTAL_LINK || "https://mob-health.vercel.app",
          }),
        );
        console.log(`📧 Welcome email sent to ${user.email}`);
      } else {
        await sendSms(
          user.phoneNumber,
          `MobileHealth Malawi\n\nHello ${firstName}, your account has been created.\nRole: ${role}\nYour PIN: ${plainPin}\nYou will be asked to change it after your first login.${
            APP_DOWNLOAD_LINK
              ? `\n\nDownload the app: ${APP_DOWNLOAD_LINK}`
              : ""
          }`,
        );
      }
    } catch (notifyErr) {
      console.error("Notification failed:", notifyErr.message);
    }

    res.status(201).json({
      success: true,
      data: { id: user.id, firstName, lastName, role },
    });
  } catch (err) {
    if (err.code === "P2002") {
      const target = err.meta?.target || [];
      if (target.includes("email"))
        return res.status(409).json({
          success: false,
          message: "This email address is already registered.",
        });
      if (target.includes("phone_number"))
        return res.status(409).json({
          success: false,
          message: "This phone number is already registered.",
        });
      return res.status(409).json({
        success: false,
        message: "A user with these details already exists.",
      });
    }
    next(err);
  }
};

export const updateUser = async (req, res, next) => {
  try {
    const {
      title,
      firstName,
      lastName,
      phoneNumber,
      phone,
      email,
      role,
      facilityId,
    } = req.body;

    // ─── LIMIT: maximum 2 admins per facility ───
    const existing = await prisma.user.findUnique({
      where: { id: req.params.id },
      select: { role: true, facilityId: true },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, message: "User not found." });
    }

    const finalRole = role || existing.role;
    const finalFacilityId =
      facilityId !== undefined ? facilityId || null : existing.facilityId;

    if (finalRole === "ADMIN" && finalFacilityId) {
      const otherAdmins = await prisma.user.count({
        where: {
          role: "ADMIN",
          facilityId: finalFacilityId,
          id: { not: req.params.id },
        },
      });
      if (otherAdmins >= 2) {
        return res.status(409).json({
          success: false,
          message: "That facility already has 2 admins.",
        });
      }
    }

    const user = await prisma.user.update({
      where: { id: req.params.id },
      data: {
        ...(title !== undefined ? { title } : {}),
        ...(firstName ? { firstName } : {}),
        ...(lastName ? { lastName } : {}),
        ...(phoneNumber ? { phoneNumber } : {}),
        ...(phone !== undefined ? { phone } : {}),
        ...(email !== undefined
          ? { email: email ? email.toLowerCase().trim() : null }
          : {}),
        ...(role ? { role } : {}),
        ...(facilityId !== undefined ? { facilityId: facilityId || null } : {}),
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        phoneNumber: true,
        phone: true,
        email: true,
        role: true,
        isActive: true,
        facility: { select: { id: true, name: true, facilityType: true } },
      },
    });
    res.json({ success: true, data: user });
  } catch (err) {
    next(err);
  }
};

export const deactivateUser = async (req, res, next) => {
  try {
    // 1. Prevent self-deactivation
    if (req.params.id === req.user.id) {
      return res.status(403).json({
        success: false,
        message: "You cannot deactivate your own account.",
      });
    }

    // 2. Prevent deactivating a Super Admin
    const targetUser = await prisma.user.findUnique({
      where: { id: req.params.id },
      select: { role: true },
    });

    if (targetUser?.role === "SUPER_ADMIN") {
      return res.status(403).json({
        success: false,
        message: "Super Admin accounts cannot be deactivated.",
      });
    }

    const user = await prisma.user.update({
      where: { id: req.params.id },
      data: { isActive: false },
      select: { id: true, firstName: true, lastName: true, isActive: true },
    });
    res.json({ success: true, data: user });
  } catch (err) {
    next(err);
  }
};

export const reactivateUser = async (req, res, next) => {
  try {
    const user = await prisma.user.update({
      where: { id: req.params.id },
      data: { isActive: true },
      select: { id: true, firstName: true, lastName: true, isActive: true },
    });
    res.json({ success: true, data: user });
  } catch (err) {
    next(err);
  }
};

// PATCH /api/admin/users/:id/reset-pin
export const resetUserPin = async (req, res, next) => {
  try {
    const targetUser = await prisma.user.findUnique({
      where: { id: req.params.id },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        role: true,
        facilityId: true,
        email: true,
        phoneNumber: true,
      },
    });

    if (!targetUser) {
      return res
        .status(404)
        .json({ success: false, message: "User not found." });
    }

    // ── Role scoping ──
    if (req.user.role === "ADMIN") {
      const allowedRoles = ["CCW", "NURSE", "DISTRICT_OFFICER", "PHARMACIST"];
      if (!allowedRoles.includes(targetUser.role)) {
        return res.status(403).json({
          success: false,
          message: "You are not permitted to reset this account.",
        });
      }
      if (
        !req.user.facilityId ||
        targetUser.facilityId !== req.user.facilityId
      ) {
        return res.status(403).json({
          success: false,
          message: "This user does not belong to your facility.",
        });
      }
    } else if (req.user.role !== "SUPER_ADMIN") {
      return res.status(403).json({
        success: false,
        message: "You are not permitted to reset accounts.",
      });
    }

    const isWebUser = [
      "NURSE",
      "DISTRICT_OFFICER",
      "PHARMACIST",
      "ADMIN",
      "SUPER_ADMIN",
    ].includes(targetUser.role);

    if (isWebUser) {
      // ── WEB USER FLOW: Generate Password & Email ──
      if (!targetUser.email) {
        return res.status(400).json({
          success: false,
          message:
            "This user does not have an email address on file. Cannot send password.",
        });
      }

      const tempPassword = Math.random().toString(36).slice(-8);
      const passwordHash = await bcrypt.hash(tempPassword, 12);

      await prisma.user.update({
        where: { id: targetUser.id },
        data: {
          passwordHash,
          mustChangePin: true,
          pinResetAt: new Date(),
          pinResetById: req.user.id,
        },
      });

      await prisma.auditLog.create({
        data: {
          userId: req.user.id,
          action: "PASSWORD_RESET",
          recordType: "USER",
          recordId: targetUser.id,
          newValue: { resetBy: req.user.id, resetAt: new Date().toISOString() },
        },
      });

      await sendEmail(
        targetUser.email,
        "MobileHealth Malawi - Password Reset",
        buildEmail({
          heading: `Hello ${targetUser.firstName},`,
          bodyHtml: `
            <p>Your password has been reset by an administrator.</p>
            <p>Use the temporary password below to log in. You will be prompted to change it immediately.</p>
            ${infoBox([["Temporary password", tempPassword]])}`,
          buttonText: "Go to Portal",
          buttonLink:
            process.env.PORTAL_LINK || "https://mob-health.vercel.app",
        }),
      );
      return res.json({
        success: true,
        message: `Temporary password generated and emailed to ${targetUser.email}.`,
        data: { isWebUser: true },
      });
    } else {
      // ── CCW FLOW: Generate PIN ──
      const tempPin = String(Math.floor(1000 + Math.random() * 9000));
      const pinHash = await bcrypt.hash(tempPin, 12);

      await prisma.user.update({
        where: { id: targetUser.id },
        data: {
          pinHash,
          mustChangePin: true,
          pinResetAt: new Date(),
          pinResetById: req.user.id,
        },
      });

      await prisma.auditLog.create({
        data: {
          userId: req.user.id,
          action: "PIN_RESET",
          recordType: "USER",
          recordId: targetUser.id,
          newValue: { resetBy: req.user.id, resetAt: new Date().toISOString() },
        },
      });

      if (targetUser.phoneNumber) {
        try {
          await sendSms(
            targetUser.phoneNumber,
            `MobileHealth Malawi\n\nHello ${targetUser.firstName}, your PIN has been reset.\nNew PIN: ${tempPin}\nYou will be asked to change it after you log in.${
              APP_DOWNLOAD_LINK
                ? `\n\nDownload the app: ${APP_DOWNLOAD_LINK}`
                : ""
            }`,
          );
        } catch (smsErr) {
          console.error("SMS notification failed:", smsErr.message);
        }
      }

      return res.json({
        success: true,
        message: `Temporary PIN generated for ${targetUser.firstName} ${targetUser.lastName}. Relay it to them now.`,
        data: { tempPin },
      });
    }
  } catch (err) {
    next(err);
  }
};

// Roles that sign in to the web portal with a password rather than a PIN.
const WEB_LOGIN_ROLES = [
  "NURSE",
  "DISTRICT_OFFICER",
  "PHARMACIST",
  "ADMIN",
  "SUPER_ADMIN",
];

// No O/0, I/l/1 — the super admin reads these out over the phone.
const TEMP_PASSWORD_ALPHABET =
  "ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";

const generateTempPassword = (length = 12) => {
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += TEMP_PASSWORD_ALPHABET[randomInt(TEMP_PASSWORD_ALPHABET.length)];
  }
  return out;
};

/**
 * SUPER_ADMIN only: set a new portal password for another account.
 *
 * Split out from resetUserPin on purpose. resetUserPin does double duty —
 * it resets a CCW's mobile PIN (which an ADMIN legitimately manages within
 * their facility) and it resets a portal password. Passwords are the keys to
 * the whole district's data, so this one is deliberately narrower.
 *
 * The plaintext is returned once, in the response, rather than only being
 * emailed: the Brevo key is not configured everywhere and an admin who cannot
 * read the new password has only locked the account out.
 */
export const resetUserPassword = async (req, res, next) => {
  try {
    if (req.user.role !== "SUPER_ADMIN") {
      return res.status(403).json({
        success: false,
        message: "Only a super admin can reset portal passwords.",
      });
    }

    const { password } = req.body || {};

    const targetUser = await prisma.user.findUnique({
      where: { id: req.params.id },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        role: true,
        email: true,
      },
    });

    if (!targetUser) {
      return res
        .status(404)
        .json({ success: false, message: "User not found." });
    }

    if (!WEB_LOGIN_ROLES.includes(targetUser.role)) {
      return res.status(400).json({
        success: false,
        message:
          "This account signs in with a PIN on the mobile app. Use Reset PIN instead.",
      });
    }

    const supplied =
      typeof password === "string" && password.trim().length > 0
        ? password
        : null;

    if (supplied) {
      if (supplied.length < 6) {
        return res.status(400).json({
          success: false,
          message: "Password must be at least 6 characters.",
        });
      }
      if (supplied.length > 128) {
        return res.status(400).json({
          success: false,
          message: "Password must be 128 characters or fewer.",
        });
      }
    }

    const tempPassword = supplied ? null : generateTempPassword();
    const plain = supplied ?? tempPassword;
    const passwordHash = await bcrypt.hash(plain, 12);

    await prisma.user.update({
      where: { id: targetUser.id },
      data: {
        passwordHash,
        mustChangePin: true,
        pinResetAt: new Date(),
        pinResetById: req.user.id,
      },
    });

    // Never put the password itself in the audit trail.
    await prisma.auditLog.create({
      data: {
        userId: req.user.id,
        action: "PASSWORD_RESET",
        recordType: "USER",
        recordId: targetUser.id,
        newValue: {
          resetBy: req.user.id,
          resetAt: new Date().toISOString(),
          method: supplied ? "supplied" : "generated",
        },
      },
    });

    let emailed = false;
    if (tempPassword && targetUser.email) {
      const sent = await sendEmail(
        targetUser.email,
        "MobileHealth Malawi - Password Reset",
        buildEmail({
          heading: `Hello ${targetUser.firstName},`,
          bodyHtml: `
            <p>Your password has been reset by a super administrator.</p>
            <p>Use the temporary password below to sign in. You will be asked to change it immediately.</p>
            ${infoBox([["Temporary password", tempPassword]])}`,
          buttonText: "Go to Portal",
          buttonLink:
            process.env.PORTAL_LINK || "https://mob-health.vercel.app",
        }),
      );
      emailed = sent?.success === true;
    }

    return res.json({
      success: true,
      message: supplied
        ? `Password updated for ${targetUser.firstName} ${targetUser.lastName}. They will be asked to change it on next sign-in.`
        : emailed
          ? `Temporary password generated and emailed to ${targetUser.email}.`
          : `Temporary password generated for ${targetUser.firstName} ${targetUser.lastName}. Relay it to them now.`,
      data: {
        isWebUser: true,
        tempPassword,
        emailed,
        email: targetUser.email,
        mustChange: true,
      },
    });
  } catch (err) {
    next(err);
  }
};

// ─── Helper: resolve the district an ADMIN is allowed to manage ───
const getAdminDistrictId = async (req) => {
  if (!req.user.facilityId) return null;
  const facility = await prisma.facility.findUnique({
    where: { id: req.user.facilityId },
    select: { districtId: true, ta: { select: { districtId: true } } },
  });
  return facility?.districtId ?? facility?.ta?.districtId ?? null;
};

// ─── GEOGRAPHY
export const createRegion = async (req, res, next) => {
  try {
    if (req.user.role !== "SUPER_ADMIN") {
      return res.status(403).json({
        success: false,
        message: "Only the Super Admin can create regions.",
      });
    }
    const { name } = req.body;
    if (!name)
      return res
        .status(400)
        .json({ success: false, message: "Name is required." });
    const region = await prisma.region.create({ data: { name } });
    res.status(201).json({ success: true, data: region });
  } catch (err) {
    if (err.code === "P2002")
      return res.status(409).json({
        success: false,
        message: `Region "${req.body.name}" already exists.`,
      });
    next(err);
  }
};

export const createDistrict = async (req, res, next) => {
  try {
    if (req.user.role !== "SUPER_ADMIN") {
      return res.status(403).json({
        success: false,
        message: "Only the Super Admin can create districts.",
      });
    }
    const { name, regionId } = req.body;
    if (!name || !regionId)
      return res
        .status(400)
        .json({ success: false, message: "name and regionId are required." });
    const district = await prisma.district.create({ data: { name, regionId } });
    res.status(201).json({ success: true, data: district });
  } catch (err) {
    if (err.code === "P2002")
      return res.status(409).json({
        success: false,
        message: `District "${req.body.name}" already exists in this region.`,
      });
    next(err);
  }
};

export const createTA = async (req, res, next) => {
  try {
    if (req.user.role !== "ADMIN") {
      return res.status(403).json({
        success: false,
        message: "Only facility admins can create Traditional Authorities.",
      });
    }
    const { name, districtId } = req.body;
    if (!name || !districtId)
      return res
        .status(400)
        .json({ success: false, message: "name and districtId are required." });

    if (req.user.role === "ADMIN") {
      const adminDistrictId = await getAdminDistrictId(req);
      if (!adminDistrictId || adminDistrictId !== districtId) {
        return res.status(403).json({
          success: false,
          message: "You can only add TAs to your own facility's district.",
        });
      }
    }
    const ta = await prisma.traditionalAuthority.create({
      data: { name, districtId },
    });
    res.status(201).json({ success: true, data: ta });
  } catch (err) {
    if (err.code === "P2002")
      return res.status(409).json({
        success: false,
        message: `TA "${req.body.name}" already exists in this district.`,
      });
    next(err);
  }
};

export const createZone = async (req, res, next) => {
  try {
    if (req.user.role !== "ADMIN") {
      return res.status(403).json({
        success: false,
        message: "Only facility admins can create Zones.",
      });
    }
    const { name, taId } = req.body;
    if (!name || !taId)
      return res
        .status(400)
        .json({ success: false, message: "name and taId are required." });
    if (req.user.role === "ADMIN") {
      const adminDistrictId = await getAdminDistrictId(req);
      const ta = await prisma.traditionalAuthority.findUnique({
        where: { id: taId },
        select: { districtId: true },
      });
      if (!ta || !adminDistrictId || ta.districtId !== adminDistrictId) {
        return res.status(403).json({
          success: false,
          message: "You can only add zones to TAs in your own district.",
        });
      }
    }
    const zone = await prisma.zone.create({ data: { name, taId } });
    res.status(201).json({ success: true, data: zone });
  } catch (err) {
    if (err.code === "P2002")
      return res.status(409).json({
        success: false,
        message: `Zone "${req.body.name}" already exists in this TA.`,
      });
    next(err);
  }
};

// ─── ALLOCATIONS
export const allocateUserToZone = async (req, res, next) => {
  try {
    const { userId, zoneId } = req.body;
    if (!userId || !zoneId)
      return res
        .status(400)
        .json({ success: false, message: "userId and zoneId are required." });

    const existing = await prisma.userZoneAllocation.findUnique({
      where: { userId_zoneId: { userId, zoneId } },
      include: { zone: true, user: true },
    });
    if (existing)
      return res.status(409).json({
        success: false,
        message: `${existing.user.firstName} ${existing.user.lastName} is already allocated to ${existing.zone.name}.`,
      });

    const targetUser = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        role: true,
        facilityId: true,
      },
    });
    if (!targetUser) {
      return res
        .status(404)
        .json({ success: false, message: "User not found." });
    }
    if (targetUser.role !== "CCW") {
      return res.status(400).json({
        success: false,
        message: "Only CCW users can be allocated to a zone.",
      });
    }

    const allocation = await prisma.userZoneAllocation.create({
      data: { userId, zoneId, allocatedById: req.user.id },
    });

    let facilityAssigned = false;
    if (req.user.role === "ADMIN" && req.user.facilityId) {
      if (targetUser.facilityId !== req.user.facilityId) {
        await prisma.user.update({
          where: { id: userId },
          data: { facilityId: req.user.facilityId },
        });
        facilityAssigned = true;

        await prisma.auditLog.create({
          data: {
            userId: req.user.id,
            action: "FACILITY_AUTO_ASSIGNED",
            recordType: "USER",
            recordId: userId,
            oldValue: { facilityId: targetUser.facilityId ?? null },
            newValue: {
              facilityId: req.user.facilityId,
              reason: "Auto-assigned during zone allocation",
              zoneId,
            },
          },
        });
      }
    }

    res.status(201).json({
      success: true,
      data: allocation,
      facilityAssigned,
    });
  } catch (err) {
    next(err);
  }
};

export const allocateUserToTA = async (req, res, next) => {
  try {
    const { userId, taId } = req.body;
    if (!userId || !taId)
      return res
        .status(400)
        .json({ success: false, message: "userId and taId are required." });

    const existing = await prisma.userTaAllocation.findUnique({
      where: { userId_taId: { userId, taId } },
      include: { ta: true, user: true },
    });
    if (existing)
      return res.status(409).json({
        success: false,
        message: `${existing.user.firstName} ${existing.user.lastName} is already allocated to ${existing.ta.name}.`,
      });

    const allocation = await prisma.userTaAllocation.create({
      data: { userId, taId, allocatedById: req.user.id },
    });
    res.status(201).json({ success: true, data: allocation });
  } catch (err) {
    next(err);
  }
};

// Resolve the district an ADMIN is allocated to (via their facility, or its TA)
const resolveAdminDistrict = async (facilityId) => {
  const facility = await prisma.facility.findUnique({
    where: { id: facilityId },
    select: { id: true, districtId: true, taId: true },
  });
  if (!facility) return null;
  if (facility.districtId) return facility.districtId;
  if (facility.taId) {
    const ta = await prisma.traditionalAuthority.findUnique({
      where: { id: facility.taId },
      select: { districtId: true },
    });
    if (ta?.districtId) return ta.districtId;
  }
  return null;
};

export const getFacilities = async (req, res, next) => {
  try {
    const { facilityType, districtId, taId } = req.query;

    // ADMIN: fail-closed — only facilities in their allocated district
    let scopeFilter = {};
    if (req.user.role === "ADMIN") {
      const adminDistrictId = req.user.facilityId
        ? await resolveAdminDistrict(req.user.facilityId)
        : null;
      scopeFilter = adminDistrictId
        ? { districtId: adminDistrictId }
        : { id: "__no_match__" };
    }

    const facilities = await prisma.facility.findMany({
      where: {
        ...(facilityType ? { facilityType } : {}),
        ...(districtId ? { districtId } : {}),
        ...(taId ? { taId } : {}),
        ...scopeFilter,
      },
      include: {
        district: { select: { id: true, name: true } },
        ta: { select: { id: true, name: true, districtId: true } },
        parentDistrictHospital: {
          select: { id: true, name: true },
        },
      },
      orderBy: { name: "asc" },
    });
    res.json({ success: true, data: facilities });
  } catch (err) {
    next(err);
  }
};

export const createFacility = async (req, res, next) => {
  try {
    const {
      name,
      facilityType,
      districtId,
      taId,
      gpsLat,
      gpsLng,
      parentDistrictHospitalId,
    } = req.body;

    if (!name || !facilityType) {
      return res.status(400).json({
        success: false,
        message: "Facility name and type are required.",
      });
    }

    // ── Scope: an ADMIN works only inside their allocated district ──
    const isSuper = req.user.role === "SUPER_ADMIN";
    let adminDistrictId = null;
    if (!isSuper) {
      if (!req.user.facilityId) {
        return res.status(403).json({
          success: false,
          message:
            "Your account has no facility allocation. A Super Admin must assign your district before you can add facilities.",
        });
      }
      if (facilityType === "DISTRICT_HOSPITAL") {
        return res.status(403).json({
          success: false,
          message:
            "District Hospitals are created by the Super Admin. You can add TA Hospitals and Clinics in your own district.",
        });
      }
      adminDistrictId = await resolveAdminDistrict(req.user.facilityId);
      if (!adminDistrictId) {
        return res.status(403).json({
          success: false,
          message:
            "Your allocated facility has no district — ask the Super Admin to fix your facility.",
        });
      }
    }

    if (facilityType === "DISTRICT_HOSPITAL") {
      if (!districtId) {
        return res.status(400).json({
          success: false,
          message: "District is required for a District Hospital.",
        });
      }
      const facility = await prisma.facility.create({
        data: {
          name,
          facilityType,
          districtId,
          taId: null,
          gpsLat: gpsLat || null,
          gpsLng: gpsLng || null,
        },
      });
      return res.status(201).json({ success: true, data: facility });
    }

    if (facilityType === "TA_HOSPITAL") {
      if (!parentDistrictHospitalId) {
        return res.status(400).json({
          success: false,
          message: "TA Hospital must be tied to a District Hospital.",
        });
      }

      const parent = await prisma.facility.findUnique({
        where: { id: parentDistrictHospitalId },
        select: { facilityType: true, districtId: true },
      });
      if (!parent) {
        return res.status(404).json({
          success: false,
          message: "District Hospital not found.",
        });
      }
      if (parent.facilityType !== "DISTRICT_HOSPITAL") {
        return res.status(400).json({
          success: false,
          message: "Parent facility must be a District Hospital.",
        });
      }
      if (adminDistrictId && parent.districtId !== adminDistrictId) {
        return res.status(403).json({
          success: false,
          message:
            "You can only attach TA Hospitals to a District Hospital in your own district.",
        });
      }

      if (!taId) {
        return res.status(400).json({
          success: false,
          message: "Traditional Authority is required for a TA Hospital.",
        });
      }

      const ta = await prisma.traditionalAuthority.findUnique({
        where: { id: taId },
        select: { districtId: true },
      });
      if (!ta) {
        return res.status(404).json({
          success: false,
          message: "Traditional Authority not found.",
        });
      }
      if (ta.districtId !== parent.districtId) {
        return res.status(400).json({
          success: false,
          message:
            "The selected TA must be in the same district as the parent District Hospital.",
        });
      }

      const facility = await prisma.facility.create({
        data: {
          name,
          facilityType,
          districtId: parent.districtId,
          taId,
          gpsLat: gpsLat || null,
          gpsLng: gpsLng || null,
          parentDistrictHospitalId,
        },
      });
      return res.status(201).json({ success: true, data: facility });
    }

    if (facilityType === "CLINIC") {
      if (!taId) {
        return res.status(400).json({
          success: false,
          message: "Traditional Authority is required for a Clinic.",
        });
      }

      const ta = await prisma.traditionalAuthority.findUnique({
        where: { id: taId },
        select: { districtId: true },
      });
      if (!ta) {
        return res.status(404).json({
          success: false,
          message: "Traditional Authority not found.",
        });
      }
      if (adminDistrictId && ta.districtId !== adminDistrictId) {
        return res.status(403).json({
          success: false,
          message: "You can only add Clinics in your own district.",
        });
      }

      // Auto-attach: ADMIN clinics link to the District Hospital of their district
      let linkedHospitalId = parentDistrictHospitalId || null;
      if (adminDistrictId) {
        const dh = await prisma.facility.findFirst({
          where: {
            facilityType: "DISTRICT_HOSPITAL",
            districtId: adminDistrictId,
          },
          select: { id: true },
        });
        linkedHospitalId = dh?.id || null;
      }

      const facility = await prisma.facility.create({
        data: {
          name,
          facilityType,
          districtId: ta.districtId,
          taId,
          gpsLat: gpsLat || null,
          gpsLng: gpsLng || null,
          parentDistrictHospitalId: linkedHospitalId, // Auto-linked!
        },
      });
      return res.status(201).json({ success: true, data: facility });
    }
    return res.status(400).json({
      success: false,
      message: "Invalid facility type.",
    });
  } catch (err) {
    next(err);
  }
};

// ─── DRUGS
export const createDrug = async (req, res, next) => {
  try {
    const { drugCode, nameEnglish, nameChichewa, unit, minimumThreshold } =
      req.body;
    if (
      !drugCode ||
      !nameEnglish ||
      !nameChichewa ||
      !unit ||
      !minimumThreshold
    ) {
      return res
        .status(400)
        .json({ success: false, message: "All drug fields are required." });
    }
    const drug = await prisma.drug.create({
      data: {
        drugCode,
        nameEnglish,
        nameChichewa,
        unit,
        minimumThreshold: parseInt(minimumThreshold),
      },
    });
    res.status(201).json({ success: true, data: drug });
  } catch (err) {
    next(err);
  }
};

// ─── SECURITY ────────────────────────────────────────────────────────────────

export const getSecurityAlerts = async (req, res, next) => {
  try {
    console.log("📊 Fetching security alerts...");

    const lockedUsers = await prisma.loginLockout.findMany({
      where: {
        isPermanent: true,
        lockedUntil: {
          gt: new Date(),
        },
      },
      orderBy: {
        lockedUntil: "desc",
      },
    });

    const phoneNumbers = lockedUsers.map((l) => l.phoneNumber);

    let userData = [];
    if (phoneNumbers.length > 0) {
      userData = await prisma.user.findMany({
        where: {
          phoneNumber: {
            in: phoneNumbers,
          },
        },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          phoneNumber: true,
          role: true,
          isActive: true,
          zoneAllocations: {
            select: {
              zone: { select: { name: true } },
            },
          },
        },
      });
    }

    const formattedLockedUsers = lockedUsers.map((lockout) => {
      const user = userData.find((u) => u.phoneNumber === lockout.phoneNumber);
      const isShadowUser = user?.id?.startsWith("shadow_") || false;

      return {
        id: user?.id || lockout.phoneNumber,
        firstName: user?.firstName || "Unknown",
        lastName: user?.lastName || `(${lockout.phoneNumber})`,
        phoneNumber: lockout.phoneNumber,
        role: user?.role || "UNKNOWN",
        isActive: user?.isActive || false,
        isShadowUser: isShadowUser,
        lockoutReason: "48 hour lockout",
        lockoutUntil: lockout.lockedUntil,
        zoneAllocations: user?.zoneAllocations || [],
      };
    });

    const unknownAttempts = await prisma.unknownLoginAttempt.findMany({
      where: {
        attemptCount: {
          gte: 3,
        },
      },
      orderBy: {
        lastAttemptAt: "desc",
      },
      take: 20,
    });

    const alerts = await prisma.auditLog.findMany({
      where: {
        action: {
          in: ["ACCOUNT_LOCKED", "ACCOUNT_LOCKED_48H", "ACCOUNT_UNLOCKED"],
        },
      },
      include: {
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            phoneNumber: true,
            role: true,
            isActive: true,
          },
        },
      },
      orderBy: { loggedAt: "desc" },
      take: 50,
    });

    const formattedAlerts = alerts.map((alert) => ({
      ...alert,
      isShadowUser: alert.user?.id?.startsWith("shadow_") || false,
    }));

    console.log(
      `📊 Found ${lockedUsers.length} locked users, ${unknownAttempts.length} unknown attempts`,
    );

    res.json({
      success: true,
      data: {
        alerts: formattedAlerts,
        lockedUsers: formattedLockedUsers,
        unknownAttempts: unknownAttempts,
      },
    });
  } catch (err) {
    console.error(" Error in getSecurityAlerts:", err);
    next(err);
  }
};

export const unlockUser = async (req, res, next) => {
  try {
    const { id } = req.params;

    const user = await prisma.user.findUnique({
      where: { id },
      select: { id: true, phoneNumber: true, firstName: true, lastName: true },
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    await prisma.loginLockout.update({
      where: { phoneNumber: user.phoneNumber },
      data: {
        lockedUntil: null,
        unlockedAt: new Date(),
        unlockedById: req.user.id,
        isPermanent: false,
      },
    });

    const updatedUser = await prisma.user.update({
      where: { id },
      data: { isActive: true },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        phoneNumber: true,
        isActive: true,
      },
    });

    await prisma.auditLog.create({
      data: {
        userId: req.user.id,
        action: "ACCOUNT_UNLOCKED",
        recordType: "USER",
        recordId: user.id,
        newValue: {
          unlockedBy: req.user.id,
          unlockedAt: new Date().toISOString(),
          phoneNumber: user.phoneNumber,
        },
      },
    });

    console.log(" User unlocked:", user.phoneNumber);

    res.json({ success: true, data: updatedUser });
  } catch (err) {
    next(err);
  }
};

export const updateDrug = async (req, res, next) => {
  try {
    const drug = await prisma.drug.update({
      where: { id: req.params.id },
      data: req.body,
    });
    res.json({ success: true, data: drug });
  } catch (err) {
    next(err);
  }
};
