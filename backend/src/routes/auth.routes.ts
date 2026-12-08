import { Router } from "express";
import { getMe, postLogin, postSignup } from "../controllers/auth.controller";
import { requireAuth } from "../middleware/auth";
import { authLimiter } from "../middleware/rateLimit";

export const authRouter = Router();

authRouter.post("/signup", authLimiter, postSignup);
authRouter.post("/login", authLimiter, postLogin);
authRouter.get("/me", requireAuth, getMe);
