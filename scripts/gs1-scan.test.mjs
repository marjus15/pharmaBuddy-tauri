import test from "node:test";
import assert from "node:assert/strict";
import { interpretScan, normalizeScanInput, traceabilityLine } from "../src/widget-logic.mjs";

const CODE_NEUROBION = "010800654071810021WEFF0BP6FA11728063010261197";
const CODE_PANADOL = "2802068202024";
const CODE_ZIRCOS = "010521200110208821910507508883351729073110602740";

const GREEK_LAYOUT = {
  E: "3",
  e: "3",
  B: "8",
  b: "8",
  A: "4",
  a: "4",
  W: "W",
};

test("Neurobion DataMatrix keeps the digit that sits against the expiry AI", () => {
  const scan = interpretScan(CODE_NEUROBION);
  assert.equal(scan.ok, true);
  assert.equal(scan.gtin14, "08006540718100");
  assert.equal(scan.barcode, "8006540718100");
  assert.equal(scan.serial, "WEFF0BP6FA1");
  assert.equal(scan.expiry, "2028-06-30");
  assert.equal(scan.lot, "261197");
  assert.equal(scan.nationalEof, false);
  assert.equal(scan.submit, CODE_NEUROBION);
});

test("plain 280 barcode stays the Greek national code", () => {
  const scan = interpretScan(CODE_PANADOL);
  assert.equal(scan.ok, true);
  assert.equal(scan.barcode, "2802068202024");
  assert.equal(scan.nationalEof, true);
  assert.equal(scan.gtin14, "");
  assert.equal(scan.serial, "");
  assert.equal(scan.expiry, "");
  assert.equal(scan.lot, "");
});

test("Zircos DataMatrix matches the printed box", () => {
  const scan = interpretScan(CODE_ZIRCOS);
  assert.equal(scan.ok, true);
  assert.equal(scan.gtin14, "05212001102088");
  assert.equal(scan.barcode, "5212001102088");
  assert.equal(scan.serial, "91050750888335");
  assert.equal(scan.expiry, "2029-07-31");
  assert.equal(scan.lot, "602740");
  assert.equal(
    traceabilityLine(scan),
    "Λήξη 31/07/2029 · Παρτίδα 602740 · SN 91050750888335",
  );
});

test("AIM prefix, dropped bracket, GS, and parentheses still parse", () => {
  for (const raw of [
    `]d2${CODE_ZIRCOS}`,
    `D2${CODE_ZIRCOS}`,
    `\u001d${CODE_ZIRCOS}`,
    "(01)05212001102088(21)91050750888335(17)290731(10)602740",
  ]) {
    const scan = interpretScan(raw);
    assert.equal(scan.barcode, "5212001102088", raw);
    assert.equal(scan.serial, "91050750888335", raw);
    assert.equal(scan.expiry, "2029-07-31", raw);
    assert.equal(scan.lot, "602740", raw);
  }
  const neuro = normalizeScanInput(`]d2${CODE_NEUROBION}`, GREEK_LAYOUT);
  assert.equal(neuro.serial, "WEFF0BP6FA1");
  assert.equal(neuro.barcode, "8006540718100");
});

test("Greek layout map does not rewrite a serial that is already a GS1 scan", () => {
  const scan = normalizeScanInput(CODE_NEUROBION, GREEK_LAYOUT);
  assert.equal(scan.serial, "WEFF0BP6FA1");
  assert.equal(scan.barcode, "8006540718100");
});

test("E0 AIM prefix on a 280 barcode is stripped instead of mapped to a digit", () => {
  for (const raw of ["E02802068202024", "]E02802068202024", "]e02802068202024"]) {
    const scan = normalizeScanInput(raw, GREEK_LAYOUT);
    assert.equal(scan.barcode, CODE_PANADOL, raw);
    assert.equal(scan.nationalEof, true, raw);
  }
});

test("lot before expiry still splits a numeric serial", () => {
  const scan = interpretScan("010521200110208821910507508883351060274017290731");
  assert.equal(scan.barcode, "5212001102088");
  assert.equal(scan.serial, "91050750888335");
  assert.equal(scan.lot, "602740");
  assert.equal(scan.expiry, "2029-07-31");
});

test("an invalid date inside the serial is skipped", () => {
  const scan = interpretScan("010521200110208821ABC179913321728063010LOT99");
  assert.equal(scan.serial, "ABC17991332");
  assert.equal(scan.expiry, "2028-06-30");
  assert.equal(scan.lot, "LOT99");
});

test("a name is not a barcode", () => {
  const scan = interpretScan("Depon");
  assert.equal(scan.ok, false);
  assert.equal(traceabilityLine({}), "");
});
