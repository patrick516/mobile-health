import { Router } from "express";
import * as c from "./shop.controller.js";
import { report } from "./report.controller.js";
import { authenticate } from "../../middleware/auth.js";
import { role } from "../../middleware/role.js";

const router = Router();
router.use(authenticate);
const staff = role("SUPER_ADMIN", "ADMIN", "PHARMACIST");
const owner = role("SUPER_ADMIN", "ADMIN", "PHARMACIST");

router.get("/products", staff, c.listProducts);
router.post("/products", owner, c.createProduct);
router.patch("/products/:id", owner, c.updateProduct);
router.post("/sales", staff, c.createSale);
router.get("/report", owner, report);
router.get("/prescriptions", staff, c.listPrescriptions);
export default router;
