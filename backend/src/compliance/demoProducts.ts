import type { DeviceCharacteristics } from "./rules.js";

export interface DemoProduct {
  name: string;
  model: string;
  version: string;
  productLine: string;
  riskClass: "Class I" | "Class II" | "Class III";
  fdaProductCode: string;
  regulation: string; // e.g. "880.5725"
  deviceType: string;
  characteristics: DeviceCharacteristics;
  intendedUse: string;
  indications: string;
  population: string;
  contraindications: string;
  environment: string;
  description: string;
  principle: string;
  materials: string;
  specs: string[];
  power?: string;
  software?: {
    name: string;
    version: string;
    level: string;
    functions: string;
  };
  connectivity?: string;
  sterilization?: {
    method: string;
    sal: string;
    standard: string;
    shelfLife: string;
  };
  hazards: [hazard: string, cause: string, control: string][];
  tests: [test: string, standard: string, result: string][];
  clinical?: string;
  authorization: {
    type: "FDA 510(k) clearance" | "FDA PMA approval";
    number: string;
    issuedOn: string;
  };
  iso13485: {
    number: string;
    issuedOn: string;
    expiresOn: string;
    status: string;
  };
  /** Deliberate gaps (see file header). */
  quirks?: { outdatedIso14971?: boolean; ifuWithoutStorage?: boolean };
}

const C = (o: Partial<DeviceCharacteristics>): DeviceCharacteristics => ({
  hasSoftware: false,
  connected: false,
  electrical: false,
  patientContact: true,
  isSterile: false,
  isImplant: false,
  isPrescription: true,
  ...o,
});

export const DEMO_MANUFACTURER =
  "Demo Medical Devices Inc., 100 Example Way, Springfield, USA";

export const DEMO_PRODUCTS: DemoProduct[] = [
  {
    name: "ClearFlow Infusion Pump (Compliance Demo)",
    model: "CF-200",
    version: "2.1",
    productLine: "Infusion Systems",
    riskClass: "Class II",
    fdaProductCode: "FRN",
    regulation: "880.5725",
    deviceType: "infusion pump",
    characteristics: C({
      hasSoftware: true,
      connected: true,
      electrical: true,
    }),
    intendedUse:
      "Controlled delivery of fluids and medications into a patient through intravenous routes.",
    indications:
      "Intermittent or continuous intravenous delivery of parenteral fluids, medications, blood and blood products to adult and paediatric patients in hospital settings.",
    population: "Adult and paediatric patients (≥ 10 kg)",
    contraindications: "Not for epidural, enteral or arterial delivery.",
    environment:
      "Hospital wards, intensive care units, operating rooms; used by trained clinicians.",
    description:
      "Single-channel volumetric infusion pump with touchscreen, drug library and dedicated administration set.",
    principle:
      "A linear peristaltic mechanism compresses the administration set tubing to deliver programmed volumes; upstream and downstream pressure sensors detect occlusions; an ultrasonic sensor detects air-in-line.",
    materials:
      "Housing PC/ABS; fluid-path materials are part of the separately cleared administration set.",
    specs: [
      "Flow rate 0.1–999 mL/h",
      "Accuracy ±5%",
      "Occlusion alarm 300–900 mmHg (3 levels)",
      "Air-in-line detection ≥ 50 µL",
      "IP33",
    ],
    power: "100–240 V AC; Li-ion battery, 8 h at 25 mL/h",
    software: {
      name: "CF-OS",
      version: "4.2.0",
      level: "Enhanced documentation",
      functions:
        "Dose calculation, drug library limits, alarm management, event log",
    },
    connectivity:
      "Wi-Fi (WPA2-Enterprise) to the hospital pump server for drug library updates and event-log export",
    hazards: [
      [
        "Over-infusion",
        "Pumping mechanism failure or programming error",
        "Dual-processor rate monitoring; drug library hard limits; confirmation screen",
      ],
      [
        "Air embolism",
        "Air in line not detected",
        "Ultrasonic air sensor with self-test at start-up",
      ],
      [
        "Delayed therapy",
        "Undetected occlusion",
        "Downstream pressure sensor; audible and visual alarm",
      ],
      [
        "Unauthorized drug library change",
        "Network attack",
        "Signed library packages; TLS 1.2; role-based access",
      ],
    ],
    tests: [
      ["Flow-rate accuracy", "IEC 60601-2-24:2012", "Pass — ±3.8% worst case"],
      ["Basic safety", "IEC 60601-1:2005+A1:2012", "Pass"],
      ["EMC", "IEC 60601-1-2:2014", "Pass"],
      ["Alarms", "IEC 60601-1-8:2006+A1:2012", "Pass"],
      [
        "Software verification",
        "IEC 62304:2006+A1:2015",
        "Pass — 1,214 test cases, 0 open critical anomalies",
      ],
      [
        "Penetration test",
        "FDA premarket cybersecurity guidance",
        "Pass — 2 low findings mitigated",
      ],
    ],
    authorization: {
      type: "FDA 510(k) clearance",
      number: "K-DEMO-001",
      issuedOn: "2024-03-12",
    },
    iso13485: {
      number: "Q-DEMO-13485-001",
      issuedOn: "2024-06-01",
      expiresOn: "2027-05-31",
      status: "Active",
    },
  },
  {
    name: "VitalCheck Blood Pressure Monitor (Compliance Demo)",
    model: "BP-50",
    version: "1.4",
    productLine: "Patient Monitoring",
    riskClass: "Class II",
    fdaProductCode: "DXN",
    regulation: "870.1130",
    deviceType: "non-invasive blood pressure measurement system",
    characteristics: C({
      hasSoftware: true,
      connected: true,
      electrical: true,
      isPrescription: false,
    }),
    intendedUse:
      "Non-invasive measurement of systolic and diastolic blood pressure and pulse rate.",
    indications:
      "Home measurement of blood pressure and pulse rate in adults with an upper-arm circumference of 22–42 cm.",
    population: "Adults (≥ 18 years)",
    contraindications:
      "Not for neonates, pregnant women with pre-eclampsia, or patients with arrhythmia where readings may be unreliable.",
    environment: "Home use by lay users.",
    description:
      "Automatic oscillometric upper-arm monitor with cuff, LCD display, memory for 2×100 readings and Bluetooth Low Energy app connection.",
    principle:
      "Oscillometric method: the cuff is inflated above systolic pressure and deflated stepwise while a pressure sensor records oscillation amplitudes.",
    materials: "Cuff: nylon outer, PVC bladder; housing ABS.",
    specs: [
      "Pressure range 0–299 mmHg",
      "Accuracy ±3 mmHg",
      "Pulse 40–180 bpm, ±5%",
      "Cuff 22–42 cm",
    ],
    power: "4 × AA batteries or 6 V DC adaptor",
    software: {
      name: "BP-FW",
      version: "1.4.3",
      level: "Basic documentation",
      functions: "Measurement algorithm, memory, BLE data transfer",
    },
    connectivity: "Bluetooth Low Energy 5.0 to companion mobile app",
    hazards: [
      [
        "Incorrect reading leading to wrong treatment decision",
        "Algorithm error, wrong cuff size",
        "Clinical validation to ISO 81060-2; cuff-size indicator; IFU instructions",
      ],
      [
        "Skin injury",
        "Prolonged cuff pressure",
        "Over-pressure cut-off at 300 mmHg; max inflation time 180 s",
      ],
      [
        "Data tampering",
        "BLE interception",
        "BLE pairing with passkey; encrypted link",
      ],
    ],
    tests: [
      [
        "Clinical accuracy",
        "ISO 81060-2:2018",
        "Pass — mean difference 1.2 ± 6.1 mmHg",
      ],
      ["Basic safety", "IEC 60601-1:2005+A1:2012", "Pass"],
      ["Home-use", "IEC 60601-1-11:2015", "Pass"],
      ["EMC", "IEC 60601-1-2:2014", "Pass"],
      ["Software verification", "IEC 62304:2006+A1:2015", "Pass"],
    ],
    authorization: {
      type: "FDA 510(k) clearance",
      number: "K-DEMO-002",
      issuedOn: "2023-09-20",
    },
    iso13485: {
      number: "Q-DEMO-13485-002",
      issuedOn: "2024-06-01",
      expiresOn: "2027-05-31",
      status: "Active",
    },
  },
  {
    name: "OxiSense Pulse Oximeter (Compliance Demo)",
    model: "OX-10",
    version: "3.0",
    productLine: "Patient Monitoring",
    riskClass: "Class II",
    fdaProductCode: "DQA",
    regulation: "870.2700",
    deviceType: "oximeter",
    characteristics: C({ hasSoftware: true, electrical: true }),
    intendedUse:
      "Non-invasive spot-check and continuous monitoring of functional oxygen saturation (SpO2) and pulse rate.",
    indications:
      "Spot-check or continuous monitoring of SpO2 and pulse rate in adult and paediatric patients in hospitals and clinics.",
    population: "Adult and paediatric patients (≥ 10 kg)",
    contraindications: "Not for use during MRI scanning.",
    environment: "Hospitals, clinics, used by healthcare professionals.",
    description:
      "Handheld pulse oximeter with reusable finger sensor and colour display.",
    principle:
      "Two-wavelength (660 nm / 905 nm) transmission photoplethysmography; SpO2 computed from the ratio of pulsatile absorbances using an empirical calibration curve.",
    materials: "Sensor pad medical-grade silicone; housing PC.",
    specs: [
      "SpO2 range 70–100%, Arms ≤ 2%",
      "Pulse 25–250 bpm, ±3 bpm",
      "Low-perfusion performance to 0.3% PI",
    ],
    power: "2 × AA batteries, 30 h",
    software: {
      name: "OX-FW",
      version: "3.0.1",
      level: "Basic documentation",
      functions: "SpO2 algorithm, alarms, display",
    },
    hazards: [
      [
        "Missed hypoxaemia",
        "Inaccurate SpO2 (motion, low perfusion, skin pigmentation)",
        "Accuracy study across skin pigmentation; signal quality indicator; IFU warnings",
      ],
      [
        "Skin irritation",
        "Sensor material",
        "Biocompatible silicone (ISO 10993)",
      ],
    ],
    tests: [
      ["SpO2 accuracy", "ISO 80601-2-61:2017", "Pass — Arms 1.8%"],
      ["Basic safety", "IEC 60601-1:2005+A1:2012", "Pass"],
      ["EMC", "IEC 60601-1-2:2014", "Pass"],
      [
        "Biocompatibility",
        "ISO 10993-1:2018",
        "Pass — cytotoxicity, sensitization, irritation",
      ],
      ["Software verification", "IEC 62304:2006+A1:2015", "Pass"],
    ],
    authorization: {
      type: "FDA 510(k) clearance",
      number: "K-DEMO-003",
      issuedOn: "2022-11-03",
    },
    iso13485: {
      number: "Q-DEMO-13485-003",
      issuedOn: "2024-06-01",
      expiresOn: "2027-05-31",
      status: "Active",
    },
    quirks: { outdatedIso14971: true },
  },
  {
    name: "GlucoTrack Blood Glucose Meter (Compliance Demo)",
    model: "GT-3",
    version: "1.2",
    productLine: "Diabetes Care",
    riskClass: "Class II",
    fdaProductCode: "NBW",
    regulation: "862.1345",
    deviceType: "over-the-counter blood glucose test system",
    characteristics: C({
      hasSoftware: true,
      connected: true,
      electrical: true,
      isPrescription: false,
    }),
    intendedUse:
      "Quantitative measurement of glucose in fresh capillary whole blood from the fingertip.",
    indications:
      "Self-testing by people with diabetes at home as an aid to monitoring the effectiveness of diabetes control. Not for diagnosis of diabetes or for neonates.",
    population: "People with diabetes (≥ 12 years)",
    contraindications:
      "Not for critically ill patients, neonates, or arterial/venous blood.",
    environment: "Home use by lay users.",
    description:
      "Handheld meter used with GT-3 test strips; Bluetooth connection to companion app.",
    principle:
      "Electrochemical glucose dehydrogenase (FAD-GDH) biosensor; current proportional to glucose concentration.",
    materials: "Housing ABS; test strip PET substrate with carbon electrodes.",
    specs: [
      "Range 20–600 mg/dL",
      "Sample 0.6 µL",
      "Result in 5 s",
      "Accuracy: 95% within ±15% (≥100 mg/dL) / ±15 mg/dL (<100 mg/dL)",
    ],
    power: "CR2032 coin cell, ~1,000 tests",
    software: {
      name: "GT-FW",
      version: "1.2.5",
      level: "Basic documentation",
      functions: "Glucose calculation, error codes, memory, BLE",
    },
    connectivity: "Bluetooth Low Energy 4.2 to companion app",
    hazards: [
      [
        "Wrong insulin dose",
        "Inaccurate result (interference, haematocrit)",
        "Interference study; haematocrit compensation; error codes",
      ],
      [
        "Infection",
        "Shared meter / lancing device",
        "IFU: single-patient use; cleaning and disinfection instructions validated",
      ],
      ["Data manipulation", "BLE attack", "Encrypted BLE; app authentication"],
    ],
    tests: [
      ["System accuracy", "ISO 15197:2013", "Pass — 98.6% within limits"],
      ["Basic safety", "IEC 61010-1:2010", "Pass"],
      ["EMC", "IEC 61326-2-6", "Pass"],
      ["Cleaning/disinfection", "FDA guidance on SMBG", "Pass — 10,000 cycles"],
      ["Software verification", "IEC 62304:2006+A1:2015", "Pass"],
    ],
    authorization: {
      type: "FDA 510(k) clearance",
      number: "K-DEMO-004",
      issuedOn: "2024-01-15",
    },
    iso13485: {
      number: "Q-DEMO-13485-004",
      issuedOn: "2024-06-01",
      expiresOn: "2027-05-31",
      status: "Active",
    },
  },
  {
    name: "BreathEase Nebulizer (Compliance Demo)",
    model: "NB-7",
    version: "1.0",
    productLine: "Respiratory Care",
    riskClass: "Class II",
    fdaProductCode: "CAF",
    regulation: "868.5630",
    deviceType: "nebulizer",
    characteristics: C({ electrical: true }),
    intendedUse:
      "Aerosolization of physician-prescribed inhalation solutions for delivery to the respiratory tract.",
    indications:
      "Delivery of prescribed nebulized medication to adults and children (≥ 2 years) at home or in clinics.",
    population: "Adults and children ≥ 2 years",
    contraindications:
      "Not for use with anaesthetic gases or in ventilator circuits.",
    environment: "Home and clinic.",
    description:
      "Compressor nebulizer with reusable nebulizer cup, mouthpiece, adult and paediatric masks.",
    principle:
      "An oil-free piston compressor drives air through a Venturi nebulizer cup to generate aerosol.",
    materials: "Nebulizer cup PP; masks PVC (DEHP-free); tubing PVC.",
    specs: [
      "Particle size MMAD 3.2 µm",
      "Nebulization rate 0.3 mL/min",
      "Residual volume ≤ 0.8 mL",
      "Noise ≤ 58 dB(A)",
    ],
    power: "120 V AC, 60 Hz",
    hazards: [
      [
        "Under-dosing",
        "Low aerosol output",
        "Aerosol characterisation per ISO 27427; filter change interval in IFU",
      ],
      [
        "Infection",
        "Contaminated cup",
        "Validated cleaning and disinfection instructions",
      ],
      [
        "Electric shock",
        "Insulation failure",
        "Class II double insulation; IEC 60601-1",
      ],
    ],
    tests: [
      ["Aerosol characterisation", "ISO 27427", "Pass"],
      ["Basic safety", "IEC 60601-1:2005+A1:2012", "Pass"],
      ["EMC", "IEC 60601-1-2:2014", "Pass"],
      ["Biocompatibility (gas pathway)", "ISO 18562-1:2017", "Pass"],
      ["Biocompatibility (mask)", "ISO 10993-1:2018", "Pass"],
    ],
    authorization: {
      type: "FDA 510(k) clearance",
      number: "K-DEMO-005",
      issuedOn: "2023-05-08",
    },
    iso13485: {
      number: "Q-DEMO-13485-005",
      issuedOn: "2024-06-01",
      expiresOn: "2027-05-31",
      status: "Active",
    },
  },
  {
    name: "CutPro Electrosurgical Generator (Compliance Demo)",
    model: "ES-400",
    version: "5.0",
    productLine: "Surgical Energy",
    riskClass: "Class II",
    fdaProductCode: "GEI",
    regulation: "878.4400",
    deviceType: "electrosurgical cutting and coagulation device",
    characteristics: C({ hasSoftware: true, electrical: true }),
    intendedUse:
      "Delivery of high-frequency electrical current for cutting and coagulation of tissue during surgery.",
    indications:
      "Monopolar and bipolar cutting and coagulation in general, gynaecological, urological and orthopaedic surgery.",
    population: "Adult and paediatric surgical patients",
    contraindications:
      "Not for use on patients with implanted active devices without manufacturer guidance; not in the presence of flammable anaesthetics.",
    environment: "Operating room; used by trained surgeons.",
    description:
      "400 W generator with monopolar and bipolar outputs, return-electrode contact quality monitoring and footswitch.",
    principle:
      "Generates RF current (470 kHz) at selectable waveforms; return electrode monitoring measures split-pad impedance.",
    materials:
      "Housing aluminium; patient-contacting accessories are separately cleared.",
    specs: [
      "Monopolar cut 0–300 W",
      "Coag 0–120 W",
      "Bipolar 0–70 W",
      "REM alarm at > 135 Ω",
    ],
    power: "100–240 V AC",
    software: {
      name: "ES-OS",
      version: "5.0.2",
      level: "Enhanced documentation",
      functions: "Power control loop, REM monitoring, alarms",
    },
    hazards: [
      [
        "Patient burn at return electrode",
        "Poor pad contact",
        "Return electrode contact quality monitoring with output inhibit",
      ],
      [
        "Unintended activation",
        "Footswitch fault",
        "Dual-channel activation detection; activation tone",
      ],
      [
        "Excess power",
        "Control loop failure",
        "Independent power monitor; output shutdown",
      ],
    ],
    tests: [
      ["HF surgical equipment", "IEC 60601-2-2:2017", "Pass"],
      ["Basic safety", "IEC 60601-1:2005+A1:2012", "Pass"],
      ["EMC", "IEC 60601-1-2:2014", "Pass"],
      ["Software verification", "IEC 62304:2006+A1:2015", "Pass"],
      [
        "Thermal effect on tissue",
        "FDA guidance on electrosurgical devices",
        "Pass",
      ],
    ],
    authorization: {
      type: "FDA 510(k) clearance",
      number: "K-DEMO-006",
      issuedOn: "2021-07-30",
    },
    iso13485: {
      number: "Q-DEMO-13485-006",
      issuedOn: "2022-03-01",
      expiresOn: "2025-02-28",
      status: "Active",
    }, // expired on purpose
  },
  {
    name: "TempQuick Clinical Thermometer (Compliance Demo)",
    model: "TQ-1",
    version: "2.0",
    productLine: "Patient Monitoring",
    riskClass: "Class II",
    fdaProductCode: "FLL",
    regulation: "880.2910",
    deviceType: "clinical electronic thermometer",
    characteristics: C({
      hasSoftware: true,
      electrical: true,
      isPrescription: false,
    }),
    intendedUse: "Intermittent measurement of human body temperature.",
    indications:
      "Oral, axillary and rectal temperature measurement in people of all ages at home and in clinics.",
    population: "All ages",
    contraindications:
      "Do not use rectally after oral use without disinfection.",
    environment: "Home and clinic.",
    description:
      "Digital stick thermometer with flexible tip, LCD and fever alarm.",
    principle: "NTC thermistor with predictive algorithm.",
    materials: "Tip stainless steel; body ABS.",
    specs: [
      "Range 32.0–42.9 °C",
      "Accuracy ±0.1 °C (35.5–42.0 °C)",
      "Measurement time ≈ 10 s (predictive)",
    ],
    power: "LR41 button cell",
    software: {
      name: "TQ-FW",
      version: "2.0.0",
      level: "Basic documentation",
      functions: "Predictive algorithm, fever alarm",
    },
    hazards: [
      [
        "Missed fever",
        "Measurement error",
        "Clinical accuracy study per ISO 80601-2-56",
      ],
      [
        "Cross-infection",
        "Re-use without cleaning",
        "Validated cleaning instructions; probe covers",
      ],
    ],
    tests: [
      ["Clinical thermometer", "ISO 80601-2-56:2017", "Pass"],
      ["Basic safety", "IEC 60601-1:2005+A1:2012", "Pass"],
      ["EMC", "IEC 60601-1-2:2014", "Pass"],
      ["Biocompatibility", "ISO 10993-1:2018", "Pass"],
      ["Software verification", "IEC 62304:2006+A1:2015", "Pass"],
    ],
    authorization: {
      type: "FDA 510(k) clearance",
      number: "K-DEMO-007",
      issuedOn: "2023-02-14",
    },
    iso13485: {
      number: "Q-DEMO-13485-007",
      issuedOn: "2024-06-01",
      expiresOn: "2027-05-31",
      status: "Active",
    },
  },
  {
    name: "SafeDose Piston Syringe (Compliance Demo)",
    model: "SD-10",
    version: "1.0",
    productLine: "Drug Delivery",
    riskClass: "Class II",
    fdaProductCode: "FMF",
    regulation: "880.5860",
    deviceType: "piston syringe",
    characteristics: C({ isSterile: true }),
    intendedUse:
      "Injection of fluids into, or withdrawal of fluids from, the body.",
    indications:
      "General-purpose hypodermic injection and aspiration by healthcare professionals.",
    population: "All patients",
    contraindications: "Single use only; not for use with power injectors.",
    environment: "Hospitals and clinics.",
    description:
      "Sterile, single-use 10 mL three-part piston syringe with Luer-lock tip.",
    principle:
      "Manual plunger displacement draws or expels fluid through a Luer-lock connector.",
    materials:
      "Barrel and plunger PP; gasket synthetic polyisoprene (latex-free); lubricant silicone oil.",
    specs: [
      "Nominal capacity 10 mL",
      "Graduation 0.2 mL",
      "Luer lock per ISO 80369-7",
    ],
    sterilization: {
      method: "Ethylene oxide",
      sal: "10⁻⁶",
      standard: "ISO 11135:2014",
      shelfLife: "5 years",
    },
    hazards: [
      [
        "Infection",
        "Loss of sterility",
        "Validated EO sterilization; sterile barrier per ISO 11607-1",
      ],
      ["Dosing error", "Graduation illegible", "Print durability test"],
      ["Toxicity", "EO residuals", "Residuals per ISO 10993-7"],
    ],
    tests: [
      ["Syringe performance", "ISO 7886-1:2017", "Pass"],
      ["Luer connector", "ISO 80369-7:2021", "Pass"],
      ["Biocompatibility", "ISO 10993-1:2018", "Pass"],
      ["EO residuals", "ISO 10993-7:2008", "Pass"],
      ["Packaging integrity", "ISO 11607-1:2019", "Pass"],
    ],
    authorization: {
      type: "FDA 510(k) clearance",
      number: "K-DEMO-008",
      issuedOn: "2022-08-22",
    },
    iso13485: {
      number: "Q-DEMO-13485-008",
      issuedOn: "2024-06-01",
      expiresOn: "2027-05-31",
      status: "Active",
    },
  },
  {
    name: "CardioTrace ECG Electrode (Compliance Demo)",
    model: "CT-E5",
    version: "1.1",
    productLine: "Cardiology Consumables",
    riskClass: "Class II",
    fdaProductCode: "DRX",
    regulation: "870.2360",
    deviceType: "electrocardiograph electrode",
    characteristics: C({}),
    intendedUse:
      "Transmission of electrocardiographic signals from the skin to an ECG monitor or recorder.",
    indications:
      "Short-term (≤ 72 h) resting and monitoring ECG in adults and children.",
    population: "Adults and children",
    contraindications: "Do not apply to broken or irritated skin.",
    environment: "Hospitals, clinics, ambulances.",
    description:
      "Single-use, non-sterile foam electrode with Ag/AgCl sensor and solid hydrogel.",
    principle:
      "Ag/AgCl sensor converts ionic current at the skin into electronic current in the lead wire.",
    materials:
      "Foam backing PE; sensor Ag/AgCl-coated ABS; hydrogel; adhesive acrylic.",
    specs: [
      "AC impedance ≤ 2 kΩ",
      "DC offset ≤ 100 mV",
      "Defibrillation recovery per ANSI/AAMI EC12",
    ],
    hazards: [
      [
        "Skin irritation",
        "Hydrogel / adhesive",
        "Biocompatibility testing; wear-time limit",
      ],
      ["Poor signal", "Gel dry-out", "Pouch packaging; expiry date on pouch"],
    ],
    tests: [
      ["Disposable ECG electrodes", "ANSI/AAMI EC12:2000/(R)2015", "Pass"],
      [
        "Biocompatibility",
        "ISO 10993-1:2018",
        "Pass — cytotoxicity, sensitization, irritation",
      ],
    ],
    authorization: {
      type: "FDA 510(k) clearance",
      number: "K-DEMO-009",
      issuedOn: "2020-10-05",
    },
    iso13485: {
      number: "Q-DEMO-13485-009",
      issuedOn: "2024-06-01",
      expiresOn: "2027-05-31",
      status: "Active",
    },
    quirks: { ifuWithoutStorage: true },
  },
  {
    name: "RhythmGuard Pacemaker (Compliance Demo)",
    model: "RG-1",
    version: "1.0",
    productLine: "Cardiac Rhythm Management",
    riskClass: "Class III",
    fdaProductCode: "DXY",
    regulation: "870.3610",
    deviceType: "implantable pacemaker pulse generator",
    characteristics: C({
      hasSoftware: true,
      connected: true,
      electrical: true,
      isSterile: true,
      isImplant: true,
    }),
    intendedUse:
      "Treatment of bradyarrhythmias by delivering pacing pulses to the heart.",
    indications:
      "Symptomatic bradycardia due to sinus node dysfunction or atrioventricular block in adults.",
    population: "Adults",
    contraindications:
      "Contraindicated with unipolar pacing and implanted cardioverter-defibrillators; not MR-conditional.",
    environment:
      "Implanted by cardiologists in a catheterisation lab; follow-up in clinic and remotely.",
    description:
      "Dual-chamber implantable pulse generator with rate response and wireless telemetry for programming and remote monitoring.",
    principle:
      "Senses intrinsic cardiac activity through implanted leads and delivers programmed pacing pulses when needed; accelerometer-based rate response.",
    materials:
      "Titanium can; epoxy header with silicone seals; lithium-iodine battery.",
    specs: [
      "Pacing rate 30–175 ppm",
      "Amplitude 0.1–7.5 V",
      "Pulse width 0.1–1.5 ms",
      "Longevity ≈ 10 years",
    ],
    power: "Lithium-iodine primary cell",
    software: {
      name: "RG-FW",
      version: "1.0.4",
      level: "Enhanced documentation",
      functions: "Sensing, pacing algorithms, rate response, telemetry",
    },
    connectivity:
      "MICS-band (402–405 MHz) telemetry to programmer and bedside remote monitor",
    sterilization: {
      method: "Ethylene oxide",
      sal: "10⁻⁶",
      standard: "ISO 11135:2014",
      shelfLife: "18 months",
    },
    hazards: [
      [
        "Loss of pacing",
        "Battery depletion or circuit failure",
        "Elective replacement indicator; redundant pacing circuit",
      ],
      [
        "Inappropriate pacing",
        "Oversensing / EMI",
        "Noise reversion mode; EMI testing",
      ],
      [
        "Unauthorized reprogramming",
        "Telemetry attack",
        "Authenticated, encrypted telemetry; proximity wake-up",
      ],
      [
        "Infection",
        "Loss of sterility",
        "Validated EO sterilization; double sterile barrier",
      ],
    ],
    tests: [
      ["Active implantable devices — pacemakers", "ISO 14708-2:2019", "Pass"],
      [
        "Biocompatibility (long-term implant)",
        "ISO 10993-1:2018",
        "Pass — full endpoint set incl. chronic toxicity and carcinogenicity assessment",
      ],
      ["Software verification", "IEC 62304:2006+A1:2015", "Pass"],
      ["EMC / EMI", "ISO 14117:2019", "Pass"],
      ["Packaging integrity", "ISO 11607-1:2019", "Pass"],
      [
        "Cybersecurity penetration test",
        "FDA premarket cybersecurity guidance",
        "Pass",
      ],
    ],
    clinical:
      "Prospective, multi-centre IDE study (n = 412, 12-month follow-up). Primary safety endpoint: complication-free rate 96.8% (performance goal 90%). Primary effectiveness endpoint: capture threshold ≤ 2.0 V at 3 months in 98.1% of patients.",
    authorization: {
      type: "FDA PMA approval",
      number: "P-DEMO-010",
      issuedOn: "2025-04-18",
    },
    iso13485: {
      number: "Q-DEMO-13485-010",
      issuedOn: "2024-06-01",
      expiresOn: "2027-05-31",
      status: "Active",
    },
  },
];

// ---------------- Document text ----------------

const list = (items: string[]) => items.map((i) => `- ${i}`).join("\n");
const header = (p: DemoProduct, title: string, docNo: string) =>
  `${title}\n${p.name.replace(" (Compliance Demo)", "")} — Model ${p.model}, version ${p.version}\nDocument ${docNo} · Rev B · ${DEMO_MANUFACTURER}\nFICTIONAL DEMO DOCUMENT FOR TESTING ONLY.\n`;

export interface DemoDocument {
  docType: string;
  fileName: string;
  text: string;
}

export function documentsFor(p: DemoProduct): DemoDocument[] {
  const c = p.characteristics;
  const iso14971 = p.quirks?.outdatedIso14971
    ? "ISO 14971:2007"
    : "ISO 14971:2019";
  const docs: DemoDocument[] = [];
  const add = (docType: string, slug: string, text: string) =>
    docs.push({ docType, fileName: `${p.model}_${slug}.txt`, text });

  add(
    "Device description",
    "Device_Description",
    `${header(p, "DEVICE DESCRIPTION AND SPECIFICATION", `${p.model}-DD-001`)}
1. Device identification
Device type: ${p.deviceType}. FDA product code ${p.fdaProductCode}, classification regulation 21 CFR ${p.regulation}, ${p.riskClass}.

2. Device description
${p.description}

3. Principle of operation
${p.principle}

4. Materials
${p.materials}

5. Technical specifications
${list(p.specs)}
${p.power ? `Power: ${p.power}` : "Power: not applicable (non-powered device)."}
${p.software ? `\n6. Software\n${p.software.name} version ${p.software.version}. Functions: ${p.software.functions}.` : ""}
${p.connectivity ? `\n7. Connectivity\n${p.connectivity}.` : ""}
${p.sterilization ? `\n8. Sterility\nSupplied sterile (${p.sterilization.method}, SAL ${p.sterilization.sal}). Shelf life ${p.sterilization.shelfLife}.` : ""}
`,
  );

  add(
    "Indications for use",
    "Indications_for_Use",
    `${header(p, "INDICATIONS FOR USE STATEMENT", `${p.model}-IFUS-001`)}
Intended use: ${p.intendedUse}

Indications for use: ${p.indications}

Patient population: ${p.population}
Intended users and use environment: ${p.environment}
Contraindications: ${p.contraindications}
Type of use: ${c.isPrescription ? "Prescription use (21 CFR Part 801 Subpart D)" : "Over-the-counter use (21 CFR Part 801 Subpart C)"}
`,
  );

  add(
    "Labeling",
    "Labeling",
    `${header(p, "DEVICE AND PACKAGE LABELING SPECIFICATION", `${p.model}-LBL-001`)}
1. Device label content
- Device name and model: ${p.name.replace(" (Compliance Demo)", "")}, ${p.model}
- Manufacturer name and place of business: ${DEMO_MANUFACTURER} (21 CFR 801.1)
- Unique Device Identifier (UDI) in plain text and AutoID (GS1 DataMatrix) on the device label and each package level (21 CFR 801.20, 21 CFR Part 830)
- Lot / serial number and date of manufacture${p.sterilization ? `\n- "STERILE EO" symbol, single-use symbol and use-by date (shelf life ${p.sterilization.shelfLife})` : ""}
${c.isPrescription ? '- Prescription statement: "Caution: Federal law restricts this device to sale by or on the order of a physician" or "Rx only" (21 CFR 801.109)' : "- Over-the-counter labeling with adequate directions for lay users (21 CFR 801.5)"}
- Symbols per ISO 15223-1:2021, with a symbols glossary in the IFU
- Electronic and paper IFU reference per ISO 20417:2021

2. Package label
Carton shows device name, model, quantity, UDI, lot, manufacturer and storage conditions.

3. Labeling review
Labeling reviewed against 21 CFR Part 801 by Regulatory Affairs on 2025-11-04 (record LBL-REV-${p.model}).
`,
  );

  const storage = p.quirks?.ifuWithoutStorage
    ? ""
    : `\n7. Storage and handling\nStore at 5–40 °C, 15–90% RH, away from direct sunlight.${p.sterilization ? ` Do not use if the sterile package is damaged or after the use-by date (${p.sterilization.shelfLife} from manufacture).` : ""}`;
  add(
    "Instructions for use (IFU)",
    "Instructions_for_Use",
    `${header(p, "INSTRUCTIONS FOR USE", `${p.model}-IFU-001`)}
1. Intended use and indications
${p.indications}

2. Contraindications
${p.contraindications}

3. Warnings and precautions
- Read all instructions before use.
- Use only accessories specified by the manufacturer.
${p.hazards.map(([h, , ctl]) => `- ${h}: ${ctl}.`).join("\n")}

4. Directions for use
Step-by-step set-up, operation and shut-down for the ${p.deviceType}, with illustrations (sections 4.1–4.6).

5. Cleaning, disinfection and maintenance
${p.sterilization ? "Single use only — do not reprocess." : "Validated cleaning and disinfection instructions are provided in section 5.2. Inspect before each use."}

6. Troubleshooting and alarms
Table of messages, causes and actions.
${storage}
8. Specifications
${list(p.specs)}

9. Symbols glossary (ISO 15223-1:2021) and manufacturer contact details.
`,
  );

  add(
    "Risk management file",
    "Risk_Management_File",
    `${header(p, "RISK MANAGEMENT FILE", `${p.model}-RMF-001`)}
1. Scope and standard
This file follows ${iso14971} and covers the ${p.deviceType} through its life cycle. Risk management activities are part of the QMS (ISO 13485:2016 clause 7.1).

2. Risk acceptability criteria
Severity (1–5) × probability (1–5) matrix; risks scoring ≥ 12 are unacceptable without further control.

3. Hazard analysis
${p.hazards.map(([h, cause, ctl], i) => `H${i + 1}. Hazard: ${h}. Cause: ${cause}. Risk control: ${ctl}. Residual risk: acceptable.`).join("\n")}

4. Verification of risk controls
Each risk control is verified in the design verification report ${p.model}-VV-001.

5. Overall residual risk and benefit-risk
The overall residual risk is acceptable; the medical benefits outweigh the residual risks.

6. Production and post-production information
Complaints, MDR reports (21 CFR Part 803) and recalls (21 CFR Part 806) are reviewed quarterly and fed back into this file.
`,
  );

  if (p.riskClass !== "Class I") {
    add(
      "Verification & validation report",
      "Design_VV_Report",
      `${header(p, "DESIGN VERIFICATION AND VALIDATION SUMMARY REPORT", `${p.model}-VV-001`)}
1. Scope
Summary of design verification and design validation under the design and development controls of ISO 13485:2016 clause 7.3, incorporated by 21 CFR 820.10.

2. Verification tests
${p.tests.map(([t, s, r]) => `- ${t} — ${s} — ${r}`).join("\n")}

3. Risk-control verification
All risk controls in ${p.model}-RMF-001 (${iso14971}) verified effective.

4. Design validation
Validation under simulated use with representative users confirmed the device meets user needs and intended use.

5. Conclusion
All acceptance criteria met. No open critical or major anomalies.
`,
    );

    add(
      "Usability engineering file",
      "Usability_Engineering_File",
      `${header(p, "USABILITY / HUMAN FACTORS ENGINEERING FILE", `${p.model}-HF-001`)}
Process per IEC 62366-1:2015+A1:2020 and FDA guidance "Applying Human Factors and Usability Engineering to Medical Devices".
1. Use specification: ${p.environment}
2. Critical tasks identified from the use-related risk analysis: set-up, operation, responding to alarms or messages, cleaning.
3. Formative evaluations: 2 rounds (n = 8, n = 10).
4. Summative (HF validation) test: 15 representative users per user group; no use errors on critical tasks resulting in harm; residual use-related risk acceptable.
`,
    );
  }

  if (c.patientContact) {
    add(
      "Biocompatibility report",
      "Biocompatibility_Evaluation",
      `${header(p, "BIOLOGICAL EVALUATION REPORT", `${p.model}-BIO-001`)}
Biological evaluation per ISO 10993-1:2018 and FDA guidance "Use of International Standard ISO 10993-1".
Patient-contacting materials: ${p.materials}
Contact category: ${c.isImplant ? "implant device, tissue/blood, permanent (> 30 days)" : "surface device, intact skin or mucosal, limited to prolonged duration"}.
Endpoints evaluated: cytotoxicity (ISO 10993-5), sensitization and irritation (ISO 10993-10 / ISO 10993-23)${c.isImplant ? ", acute and chronic systemic toxicity, genotoxicity, implantation, haemocompatibility (ISO 10993-4)" : ""}.
Results: all endpoints passed; materials are biocompatible for the intended contact.
`,
    );
  }

  if (c.electrical) {
    add(
      "Electrical safety & EMC report",
      "Electrical_Safety_EMC",
      `${header(p, "ELECTRICAL SAFETY AND EMC TEST SUMMARY", `${p.model}-ES-001`)}
Basic safety and essential performance: IEC 60601-1:2005+A1:2012 — Pass (test report ES-${p.model}-01, accredited test laboratory).
Electromagnetic compatibility: IEC 60601-1-2:2014 — Pass (emissions CISPR 11 Group 1 Class B; immunity at professional/home levels).
${p.tests
  .filter(([, s]) => /60601-2|80601|14708|14117|61010|61326/.test(s))
  .map(([t, s, r]) => `${t}: ${s} — ${r}`)
  .join("\n")}
Essential performance identified: ${p.specs[0]}.
`,
    );
  }

  if (p.software) {
    add(
      "Software documentation",
      "Software_Documentation",
      `${header(p, "SOFTWARE DOCUMENTATION SUMMARY", `${p.model}-SW-001`)}
Software: ${p.software.name} ${p.software.version}. Documentation level: ${p.software.level} (FDA guidance "Content of Premarket Submissions for Device Software Functions", 2023).
Life cycle per IEC 62304:2006+A1:2015, software safety class ${p.software.level.startsWith("Enhanced") ? "C" : "B"}.
1. Software description and functions: ${p.software.functions}.
2. Software requirements specification: SRS-${p.model} (412 requirements), traced to risk controls.
3. Architecture design chart and software design specification: SDS-${p.model}.
4. Software verification and validation: unit, integration and system testing; all requirements verified.
5. Unresolved anomalies: none affecting safety or effectiveness.
6. Revision level history and configuration management per SOP-SW-004.
`,
    );
  }

  if (c.connected) {
    add(
      "Cybersecurity documentation",
      "Cybersecurity_Documentation",
      `${header(p, "CYBERSECURITY DOCUMENTATION", `${p.model}-CYB-001`)}
Prepared per section 524B of the FD&C Act and the FDA guidance "Cybersecurity in Medical Devices: Quality System Considerations and Content of Premarket Submissions".
Connectivity: ${p.connectivity}.
1. Threat model (STRIDE) with ${p.hazards.length + 6} threats; security risk assessment linked to the risk management file.
2. Software bill of materials (SBOM): ${p.model}-SBOM.json (SPDX), 38 components, no known exploitable vulnerabilities at release.
3. Security controls: authentication, encryption in transit, signed firmware updates, audit logging.
4. Penetration test: independent test, all high findings fixed.
5. Post-market plan: coordinated vulnerability disclosure, patch within 60 days for critical vulnerabilities.
`,
    );
  }

  if (p.sterilization) {
    add(
      "Sterilization validation",
      "Sterilization_Validation",
      `${header(p, "STERILIZATION VALIDATION SUMMARY", `${p.model}-STER-001`)}
Method: ${p.sterilization.method}, validated per ${p.sterilization.standard} (overkill half-cycle approach).
Sterility assurance level: ${p.sterilization.sal}.
EO residuals within ISO 10993-7:2008 limits.
Requalification annually.
`,
    );
    add(
      "Shelf life / packaging validation",
      "Shelf_Life_Packaging",
      `${header(p, "PACKAGING AND SHELF-LIFE VALIDATION", `${p.model}-PKG-001`)}
Sterile barrier system per ISO 11607-1:2019 and ISO 11607-2:2019.
Shelf life: ${p.sterilization.shelfLife}, supported by accelerated aging (ASTM F1980) and real-time aging in progress.
Tests after aging and distribution simulation (ASTM D4169): seal strength (ASTM F88), dye penetration (ASTM F1929), bubble leak — all passed.
`,
    );
  }

  if (p.clinical) {
    add(
      "Clinical evaluation",
      "Clinical_Evidence",
      `${header(p, "CLINICAL EVIDENCE SUMMARY", `${p.model}-CLIN-001`)}
${p.clinical}
The study was conducted under an approved IDE (21 CFR Part 812) and supports the PMA application content required by 21 CFR 814.20.
`,
    );
  }

  add(
    "Quality management system (QMS) procedures",
    "QMS_Summary",
    `${header(p, "QUALITY MANAGEMENT SYSTEM SUMMARY", `QMS-${p.model}`)}
The manufacturer operates a QMS conforming to ISO 13485:2016, as incorporated by the FDA Quality Management System Regulation (21 CFR Part 820).
Key procedures: design and development (SOP-DD-001), risk management (SOP-RM-001, ${iso14971}), document and record control (SOP-DC-001, 21 CFR 820.35), labeling and packaging control (SOP-LB-001, 21 CFR 820.45), complaint handling (SOP-CH-001), CAPA (SOP-CAPA-001), supplier control (SOP-SC-001).
Management review held 2025-12-10.
`,
  );

  return docs;
}

export function certificatesFor(p: DemoProduct) {
  return [
    {
      certType: p.authorization.type,
      authority: "US FDA (demo)",
      certNumber: p.authorization.number,
      issuedOn: p.authorization.issuedOn,
      expiresOn: null,
      status: "Active",
      notes: "Fictional demo record — not a real FDA submission number.",
    },
    {
      certType: "ISO 13485 certificate",
      authority: "Demo Certification Body",
      certNumber: p.iso13485.number,
      issuedOn: p.iso13485.issuedOn,
      expiresOn: p.iso13485.expiresOn,
      status: p.iso13485.status,
      notes: "Fictional demo certificate.",
    },
  ];
}
