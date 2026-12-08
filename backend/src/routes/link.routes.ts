import { Router } from "express";
import { deleteLink, getLinks, getStats, postLink } from "../controllers/link.controller";
import { optionalAuth, requireAuth } from "../middleware/auth";
import { createLinkLimiter } from "../middleware/rateLimit";

export const linkRouter = Router();

// Anonymous creation is allowed; a valid token attaches the link to the user.
linkRouter.post("/", createLinkLimiter, optionalAuth, postLink);
linkRouter.get("/", requireAuth, getLinks);
linkRouter.get("/:id/stats", requireAuth, getStats);
linkRouter.delete("/:id", requireAuth, deleteLink);
