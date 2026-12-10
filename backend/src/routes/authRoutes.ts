import { Router } from "express";
import { loginLimiter, pocLogin } from "../middleware/auth.js";

export const authRoutes = Router();

// POC sign-in: any user name + the shared demo password (see middleware/auth.ts).
authRoutes.post("/login", loginLimiter, pocLogin);