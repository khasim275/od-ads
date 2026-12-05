import { Router } from "express";
import { googleOAuthCallback, startGoogleOAuth } from "../controllers/google-auth.controller.js";

const router = Router();
router.get("/google", startGoogleOAuth);
router.get("/google/callback", googleOAuthCallback);

export default router;
