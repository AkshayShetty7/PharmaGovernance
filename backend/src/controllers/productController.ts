import type { Request, Response, NextFunction } from "express";
import {
  createProduct,
  getProductById,
  listProducts,
} from "../repository/productRepository.js";
import { listSnapshotsForProduct } from "../repository/regulatorySnapshotRepository.js";

export async function getProducts(
  _req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    res.json(await listProducts());
  } catch (err) {
    next(err);
  }
}

export async function getProduct(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    res.json(await getProductById(req.params.id));
  } catch (err) {
    next(err);
  }
}

export async function postProduct(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const product = await createProduct(req.body);
    res.status(201).json(product);
  } catch (err) {
    next(err);
  }
}

export async function getProductRegulatorySnapshots(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    res.json(await listSnapshotsForProduct(req.params.id));
  } catch (err) {
    next(err);
  }
}
