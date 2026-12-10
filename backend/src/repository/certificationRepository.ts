import { query } from "../db.js";
import { NotFoundError } from "../utils/errors.js";
import {
  dateOnly,
  type ProductCertificate,
  type RenewalPathway,
} from "./productDossierRepository.js";

/** A certificate that is tracked as a market registration (country_code set), with its product. */
export interface TrackedCertificate extends ProductCertificate {
  productId: string;
  productName: string;
  productModel: string;
  productLine: string;
  riskClass: string;
}

function toTracked(r: any): TrackedCertificate {
  const d = dateOnly;
  return {
    id: r.id,
    certType: r.cert_type,
    countryCode: r.country_code ?? null,
    renewalPathway: (r.renewal_pathway ?? null) as RenewalPathway | null,
    authority: r.authority,
    certNumber: r.cert_number,
    issuedOn: d(r.issued_on),
    expiresOn: d(r.expires_on),
    status: r.status,
    notes: r.notes,
    fileName: r.file_name,
    fileHash: r.file_hash,
    source: r.source,
    createdAt: r.created_at,
    productId: r.product_id,
    productName: r.product_name,
    productModel: r.product_model ?? "",
    productLine: r.product_line ?? "",
    riskClass: r.risk_class ?? "",
  };
}

const SELECT = `SELECT c.*, p.name AS product_name, p.model AS product_model,
                       p.product_line, p.risk_class
                FROM product_certificates c JOIN products p ON p.id = c.product_id`;

/** Every certificate with a geography (= tracked registration / certification). */
export async function listTrackedCertificates(): Promise<TrackedCertificate[]> {
  const res = await query<any>(
    `${SELECT} WHERE c.country_code IS NOT NULL
     ORDER BY c.expires_on NULLS LAST, p.name, c.country_code`,
  );
  return res.rows.map(toTracked);
}

export async function getTrackedCertificate(
  certId: string,
): Promise<TrackedCertificate> {
  const res = await query<any>(`${SELECT} WHERE c.id = $1`, [certId]);
  if (!res.rows.length)
    throw new NotFoundError(`Certificate ${certId} not found`);
  return toTracked(res.rows[0]);
}

/**
 * Certification history: the other certificates of the same product in the same
 * geography (e.g. a previous CE certificate), newest first.
 */
export async function certificateHistory(
  productId: string,
  countryCode: string,
  excludeId: string,
): Promise<TrackedCertificate[]> {
  const res = await query<any>(
    `${SELECT} WHERE c.product_id = $1 AND c.country_code = $2 AND c.id <> $3
     ORDER BY c.issued_on DESC NULLS LAST, c.created_at DESC`,
    [productId, countryCode, excludeId],
  );
  return res.rows.map(toTracked);
}
