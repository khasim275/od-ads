import { Router } from "express";
import { getPublicProof } from "../controllers/proof.controller.js";
import { getSettings } from "../services/settings.js";

const router = Router();
router.get("/proof/:token", getPublicProof);
router.get("/public/settings", async (_req, res, next) => { try { res.json({ ok: true, settings: await getSettings(["whatsapp_number", "gst_percent", "quote_validity_days"]) }); } catch (error) { next(error); } });
export default router;
