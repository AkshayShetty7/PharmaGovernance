import { Router } from "express";
import {
  getComponentList,
  getComponentImpactView,
} from "../controllers/componentDependencyController.js";

/** Component-centric dependency view (where-used across products, from the BOMs). */
export const componentRoutes = Router();

componentRoutes.get("/", getComponentList);
componentRoutes.get("/:partNumber/impact", getComponentImpactView);
