import { forward } from "../examples/container-forwarding-boundary-v0.1/run.js";
import { mode, destination } from "../fixture-config.js";
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  if (req.method !== "GET") { res.status(405).end(); return; }
  const host = process.env.VERCEL_URL;
  if (!host || req.headers.host !== host || !process.env.FIXTURE_CONTAINER_PRIVATE_KEY) {
    res.status(403).end("Fixture deployment host or test key missing"); return;
  }
  const result = await forward({ origin: "https://" + host, destination, mode }, process.env.FIXTURE_CONTAINER_PRIVATE_KEY);
  // Log only synthetic claim data. Never log browser headers, IPs, cookies or payloads.
  console.log("CONTAINER_FIXTURE " + JSON.stringify(result.receipt));
  res.setHeader("Content-Type", "application/javascript; charset=utf-8");
  res.status(200).end(result.script);
}
