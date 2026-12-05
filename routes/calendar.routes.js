import { Router } from "express";
import { getCalendar } from "../controllers/calendar.controller.js";

const router = Router();
router.get("/calendar/:token.ics", getCalendar);
export default router;
