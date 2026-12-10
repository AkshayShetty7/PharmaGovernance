/**
 * Seeds Postgres with sample products, change requests, and one full report —
 * mirroring frontend/src/data/mockData.ts — so GET endpoints return realistic
 * data immediately, without waiting for the LLM pipeline to run.
 */
import { pool, query } from "../src/db.js";
import { logger } from "../src/utils/logger.js";
import type { ChangeRequestDetail } from "../src/types.js";

interface SeedProduct {
  name: string;
  model: string;
  version: string;
  productLine: string;
  riskClass: string;
  markets: string;
}

const products: SeedProduct[] = [
  { name: "Cardiac Monitor", model: "CM-220", version: "v2.2.1", productLine: "Patient Monitoring", riskClass: "Class II", markets: "6 regions" },
  { name: "Infusion Pump", model: "IP-410", version: "v1.4.0", productLine: "Infusion Therapy", riskClass: "Class II", markets: "5 regions" },
  { name: "Ventilator", model: "VT-900", version: "v3.0.2", productLine: "Respiratory", riskClass: "Class III", markets: "8 regions" },
  { name: "Patient Monitor", model: "PM-150", version: "v1.1.0", productLine: "Patient Monitoring", riskClass: "Class II", markets: "4 regions" },
];

const changeRequestsSeed = [
  { product: "Cardiac Monitor", changeType: "Material Change", risk: "High", status: "Regulatory Review", displayId: "CHG-1023" },
  { product: "Infusion Pump", changeType: "Software Update", risk: "Medium", status: "Assessment Complete", displayId: "CHG-1024" },
  { product: "Ventilator", changeType: "Design Change", risk: "High", status: "Engineering Review", displayId: "CHG-1025" },
  { product: "Patient Monitor", changeType: "Labeling Update", risk: "Low", status: "Approved", displayId: "CHG-1026" },
  { product: "Cardiac Monitor", changeType: "Supplier Change", risk: "Medium", status: "Analysis", displayId: "CHG-1027" },
  { product: "Infusion Pump", changeType: "Packaging Change", risk: "Low", status: "Submit", displayId: "CHG-1028" },
];

async function seed() {
  const productIdByName = new Map<string, string>();

  for (const p of products) {
    const existing = await query<{ id: string }>("SELECT id FROM products WHERE name = $1", [p.name]);
    if (existing.rows[0]) {
      productIdByName.set(p.name, existing.rows[0].id);
      continue;
    }
    const res = await query<{ id: string }>(
      `INSERT INTO products (name, model, version, product_line, risk_class, markets)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [p.name, p.model, p.version, p.productLine, p.riskClass, p.markets]
    );
    productIdByName.set(p.name, res.rows[0].id);
  }
  logger.info(`Seeded ${productIdByName.size} products`);

  const changeIdByDisplayId = new Map<string, string>();

  for (const c of changeRequestsSeed) {
    const productId = productIdByName.get(c.product);
    const res = await query<{ id: string }>(
      `INSERT INTO changes (display_id, product_id, change_type, description, status, risk)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (display_id) DO UPDATE SET status = EXCLUDED.status
       RETURNING id`,
      [c.displayId, productId, c.changeType, `${c.changeType} for ${c.product}`, c.status, c.risk]
    );
    changeIdByDisplayId.set(c.displayId, res.rows[0].id);
  }
  logger.info(`Seeded ${changeIdByDisplayId.size} change requests`);

  const flagshipChangeId = changeIdByDisplayId.get("CHG-1023")!;
  const detail: ChangeRequestDetail = buildFlagshipDetail();

  await query(
    `INSERT INTO reports (change_id, output, standards_flags, cited_guidance)
     VALUES ($1, $2, '[]', '[]')`,
    [flagshipChangeId, JSON.stringify(detail)]
  );
  logger.info("Seeded flagship report for CHG-1023");
}

function buildFlagshipDetail(): ChangeRequestDetail {
  return {
    id: "CHG-1023",
    title: "Cardiac Monitor Battery Supplier Change",
    product: "Cardiac Monitor",
    model: "CM-220",
    version: "v2.2.1",
    productLine: "Patient Monitoring",
    riskClass: "Class II",
    markets: "6 regions",
    dataSources: [
      { name: "PLM System", connected: true },
      { name: "Regulatory Repository", connected: true },
      { name: "Technical Documentation", connected: true },
      { name: "Risk Management Files", connected: true },
      { name: "Test Reports", connected: true },
    ],
    productInfo: [
      {
        key: "specifications",
        title: "Specifications",
        body: "Battery: Lithium-ion, 7.4V, 2200 mAh. Runtime: 8 hrs continuous monitoring. Charging: USB-C, 3 hr full charge. Supplier B cell shares identical electrical specifications; chemistry and casing differ from Supplier A.",
      },
      {
        key: "bom",
        title: "Bill of Materials (BOM)",
        body: "142 line items on file. 3 components affected by this change: battery cell, connector housing, thermal fuse.",
      },
    ],
    impactScore: 87,
    aiConfidence: 92,
    impactLevel: "High",
    analysisSummary:
      "The proposed battery supplier change touches 4 key components of the product record and will require updates to device specifications, the risk management file and 3 regulatory submissions.",
    categoryImpacts: [
      { name: "Product Design", level: "High", facts: [{ label: "Affected components", value: "3" }] },
      { name: "Regulatory", level: "High", facts: [{ label: "Submission updates", value: "Yes" }] },
    ],
    authorities: [
      { authority: "FDA", region: "United States", impact: "High", action: "New submission review", status: "Pending" },
      { authority: "EU MDR", region: "European Union", impact: "Medium", action: "Technical file update", status: "In progress" },
    ],
    aiInsight:
      "The material change impacts specifications previously referenced in FDA submission K-12345, and typically triggers a Special 510(k) review.",
    affectedDocuments: [
      {
        key: "technical-file",
        title: "Technical File",
        children: [
          { key: "device-description", title: "Device Description" },
          { key: "risk-management", title: "Risk Management File" },
        ],
      },
    ],
    requiredActivities: ["Verification testing", "Supplier qualification", "Risk assessment update"],
    missingDocuments: ["Validation report", "Updated BOM sign-off"],
    complianceRisks: ["FDA submission impact", "EU MDR impact"],
    topRisks: [
      { name: "FDA submission delay", severity: "High" },
      { name: "MDR technical file update", severity: "Medium" },
    ],
    immediateActions: [
      "Update BOM with the new supplier part number",
      "Run electrical safety and validation testing",
    ],
    regulatoryActions: ["FDA review and Special 510(k) submission", "EU MDR technical documentation update"],
    effortEstimate: [
      { task: "Validation", owner: "QA", duration: "5 days" },
      { task: "Regulatory Review", owner: "RA", duration: "7 days" },
    ],
    workflow: [
      { step: 1, name: "Submitted", status: "done", date: "Apr 14, 2025" },
      { step: 2, name: "AI Assessment", status: "done", date: "Apr 14, 2025" },
      { step: 3, name: "Engineering Review", status: "active", meta: "In Progress" },
      { step: 4, name: "Quality Review", status: "pending", meta: "Pending" },
    ],
    approvers: [
      { role: "Engineering", reviewer: "Rahul K.", status: "Approved" },
      { role: "Quality", reviewer: "Anjali R.", status: "Pending" },
    ],
    submittedDate: "14 Apr 2025",
    owner: "Priya S.",
  };
}

seed()
  .then(() => logger.info("Seed complete"))
  .catch((err) => {
    logger.error("Seed failed", err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
