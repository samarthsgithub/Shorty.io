import { Router } from "express";
import { postLink } from "../controllers/link.controller";
import { createLinkLimiter } from "../middleware/rateLimit";

export const linkRouter = Router();

linkRouter.post("/", createLinkLimiter, postLink);
