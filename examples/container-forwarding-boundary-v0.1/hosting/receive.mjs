import { observeDestination, EXPECTED_BODY, CHANGED_BODY } from "../examples/container-forwarding-boundary-v0.1/run.js";
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  if (req.method !== "POST") { res.status(405).end(); return; }
  const id = req.headers["x-fixture-delivery-id"];
  const body = typeof req.body === "string" ? Buffer.from(req.body, "utf8") :
    Buffer.isBuffer(req.body) ? req.body : null;
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/.test(id) || !body ||
    ![EXPECTED_BODY, CHANGED_BODY].includes(body.toString("utf8"))) {
    res.status(400).end("Synthetic fixture inputs only"); return;
  }
  const observation = observeDestination(id, body);
  console.log("DESTINATION_FIXTURE " + JSON.stringify(observation));
  res.status(200).json(observation);
}
