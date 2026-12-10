import { Router } from "express";
import { dashboardRoutes } from "./dashboardRoutes.js";
import { changeRoutes } from "./changeRoutes.js";
import { productRoutes } from "./productRoutes.js";
import { reportRoutes } from "./reportRoutes.js";
import { plmRoutes } from "./plmRoutes.js";
import { documentRoutes } from "./documentRoutes.js";
import { complianceRoutes } from "./complianceRoutes.js";
import { certificationRoutes } from "./certificationRoutes.js";
import { componentRoutes } from "./componentRoutes.js";
import { knowledgeBaseRoutes } from "./knowledgeBaseRoutes.js";
import { regulatorQueryRoutes } from "./regulatorQueryRoutes.js";
import { authRoutes } from "./authRoutes.js";

export const apiRouter = Router();

// POC sign-in (public).
apiRouter.use("/auth", authRoutes);

apiRouter.use("/dashboard", dashboardRoutes);
apiRouter.use("/change-requests", changeRoutes);
apiRouter.use("/products", productRoutes);
apiRouter.use("/reports", reportRoutes);
apiRouter.use("/plm", plmRoutes);
apiRouter.use("/documents", documentRoutes);
apiRouter.use("/compliance", complianceRoutes);
apiRouter.use("/certifications", certificationRoutes);
apiRouter.use("/components", componentRoutes);
apiRouter.use("/kb", knowledgeBaseRoutes);
apiRouter.use("/regulator-queries", regulatorQueryRoutes);