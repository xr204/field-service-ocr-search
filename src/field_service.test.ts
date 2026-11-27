import assert from "node:assert/strict";
import { decideFollowUp, workOrderSchema } from "./field_service.ts";

const order = workOrderSchema.parse({
  workOrderId: "WO-1042",
  technicianId: "tech-17",
  dispatchStatus: "on_site",
  photoPdf: "base64-pdf-content",
  followUpRequested: false
});

assert.equal(decideFollowUp(order), "follow_up");
assert.equal(decideFollowUp({ ...order, dispatchStatus: "assigned", followUpRequested: false }), "archive");
console.log("field-service decision test passed");
