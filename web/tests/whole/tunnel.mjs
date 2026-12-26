// Stands in for helpers/tunnel. The "public" address is on this very computer, with a certificate made by ourselves, and
// what comes to it is handed over through the door of the service, as the real one does. So is the second port, for the sites of the Mac.
import { readFileSync } from "node:fs";
import { connect } from "node:net";
import { createInterface } from "node:readline";
import { createServer } from "node:tls";

const [, , , door, sites] = process.argv;
const { OUTSIDE_KEY, OUTSIDE_CERTIFICATE, OUTSIDE_PORT } = process.env;
const say = (said) => process.stdout.write(`${JSON.stringify(said)}\n`);
const seal = { key: readFileSync(OUTSIDE_KEY), cert: readFileSync(OUTSIDE_CERTIFICATE) };

/** Whoever comes is led to a door of the service. */
const leads = (door, more = {}) =>
  createServer({ ...seal, ...more }, (outside) => {
    const inside = connect(door);
    outside.pipe(inside).pipe(outside);
    outside.on("error", () => inside.destroy());
    inside.on("error", () => outside.destroy());
  }).on("tlsClientError", () => {});

say({ step: "starting" });
leads(door).listen(Number(OUTSIDE_PORT), "127.0.0.1", () => {
  const address = `https://localhost:${OUTSIDE_PORT}`;
  say({ step: "opening", address });
  say({ step: "open", address });
});

let second;
createInterface(process.stdin)
  .on("line", (word) => {
    if (word === "sites" && second) say({ sites: true });
    else if (word === "sites") {
      second = leads(sites, { ALPNProtocols: ["h2", "http/1.1"] });
      second.on("error", ({ message }) => say({ sites: false, problem: message }));
      second.listen(8443, "127.0.0.1", () => say({ sites: true }));
    } else if (word === "no sites") {
      second?.close();
      second = undefined;
      say({ sites: false });
    }
  })
  .on("close", () => process.exit(0));
