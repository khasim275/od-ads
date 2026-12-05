import { Router } from "express";
import { requireAdminMutationHeader, requireAuth, requireRole } from "../middleware/auth.js";
import {
  acceptQuote,
  createQuote,
  getAdminQuote,
  getCustomer,
  getPublicQuote,
  listCustomers,
  rejectQuote,
  sendQuote
} from "../controllers/quote.controller.js";

export const adminQuoteRoutes = Router();
adminQuoteRoutes.use(requireAuth, requireRole("admin", "staff"));
adminQuoteRoutes.get("/customers", listCustomers);
adminQuoteRoutes.get("/customers/:phone", getCustomer);
adminQuoteRoutes.post("/quotes", requireAdminMutationHeader, createQuote);
adminQuoteRoutes.get("/quotes/:id", getAdminQuote);
adminQuoteRoutes.post("/quotes/:id/send", requireAdminMutationHeader, sendQuote);

export const publicQuoteRoutes = Router();
publicQuoteRoutes.get("/quotes/:token", getPublicQuote);
publicQuoteRoutes.post("/quotes/:token/accept", acceptQuote);
publicQuoteRoutes.post("/quotes/:token/reject", rejectQuote);

export const publicQuoteAliasRoutes = Router();
publicQuoteAliasRoutes.get("/:token", getPublicQuote);
publicQuoteAliasRoutes.post("/:token/accept", acceptQuote);
publicQuoteAliasRoutes.post("/:token/reject", rejectQuote);
