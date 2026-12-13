/*
 * status.verifrax.net: what this host does.
 *
 * It measures. On request, and once when the page opens, it asks every host of the system for its front
 * page and for the scene file it draws the world from, from the visitor's own device, and reports what
 * answered, how fast, and whether each host draws the same world byte for byte.
 * It also shows the last measurement this host published on its own schedule.
 *
 * It claims nothing beyond what it measured. A green row means: this host answered this device just now.
 */
import { start } from "../system/system.js";

/* Where a host keeps the scene file, newest arrangement first. The first one that answers is hashed. */
const SCENE_PATHS = ["assets/system/assets/scene.js", "assets/instrument/assets/scene.js", "next/assets/scene.js"];
const OWN_SCENE = new URL("../system/assets/scene.js", import.meta.url).href;
const TIMEOUT_MS = 12000;

async function timed(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const started = performance.now();
  try {
    const response = await fetch(url, { cache: "no-store", signal: controller.signal });
    const bytes = new Uint8Array(await response.arrayBuffer());
    return { ok: response.ok, status: response.status, ms: Math.round(performance.now() - started), bytes };
  } catch (error) {
    return { ok: false, status: 0, ms: Math.round(performance.now() - started), bytes: null, error: error && error.name === "AbortError" ? "no answer in time" : "not reachable from this device" };
  } finally {
    clearTimeout(timer);
  }
}

start({
  name: "status.verifrax.net",
  role: "status",
  async instrument({ ui, Proof, controls, system, world, home }) {
    const { h } = ui;
    let running = false;
    const measure = ui.button("Measure now", () => run(), { primary: true, id: "measure" });
    const published = h("p", { class: "fine", id: "published" }, "Reading the last published measurement.");
    controls.append(ui.row(measure), published);

    /* The measurement this host published on its own schedule, if there is one. It is shown, never mixed into the live result. */
    ui.readJson("perimeter/status.json").then(({ json }) => {
      const total = json.summary ? json.summary.total : (json.hosts || []).length;
      const green = json.summary ? json.summary.green : (json.hosts || []).filter((x) => x.ok).length;
      published.replaceChildren("Last published measurement: ", h("a", { href: "perimeter/" }, `${green} of ${total} green`),
        `, taken ${ui.fmtTime(json.generated_at)} by this host's own schedule.`);
      published.dataset.generated = json.generated_at || "";
    }).catch(() => { published.textContent = "No published measurement could be read."; });

    const snapshot = await system;
    const hosts = snapshot.manifest
      ? snapshot.manifest.hosts.filter((x) => /^https:\/\/[a-z0-9.-]+\.verifrax\.net\/?$/i.test(String(x.url || "")))
      : [];
    if (!hosts.length) {
      ui.showError("The list of hosts comes from the signed snapshot, and that could not be read here. Nothing can be measured.");
      measure.disabled = true;
      return;
    }

    async function run() {
      if (running) return;
      running = true;
      measure.disabled = true;
      ui.showError("");
      const measuredAt = new Date().toISOString();
      const own = await timed(OWN_SCENE);
      const ownHash = own.ok ? await Proof.sha256Hex(own.bytes) : null;
      const results = [];
      for (let i = 0; i < hosts.length; i += 1) {
        const entry = hosts[i];
        ui.progress(i / hosts.length);
        const marker = world().find("host", entry.id);
        if (marker) world().select(marker);
        const base = entry.url.replace(/\/?$/, "/");
        const front = await timed(`${base}?probe=${Date.now()}`);
        let same = "not measured";
        let sceneHash = null;
        if (front.ok && ownHash) {
          same = "no scene file found";
          for (const path of SCENE_PATHS) {
            const scene = await timed(base + path);
            if (!scene.ok) continue;
            sceneHash = await Proof.sha256Hex(scene.bytes);
            same = sceneHash === ownHash ? "same world" : "a different world";
            break;
          }
        }
        results.push({ id: entry.id, host: entry.host, label: entry.label, role: entry.role, url: base, ok: front.ok, status: front.status, ms: front.ms, error: front.error || null, world: same, scene_sha256: sceneHash });
      }
      ui.progress(null);
      home();
      const answering = results.filter((x) => x.ok).length;
      const one = results.filter((x) => x.world === "same world").length;
      const report = { measured_at: measuredAt, from: "this device", scene_sha256: ownHash, hosts: results, answering, total: results.length, same_world: one };
      ui.setResult([
        ui.verdict({
          kicker: `Measured ${ui.fmtTime(measuredAt)} from this device`,
          word: `${answering} OF ${results.length} ANSWERING`,
          tone: answering === results.length ? "proven" : answering ? "self" : "failed",
          line: `${one} of ${results.length} draw the one world, byte for byte the scene file this page uses.`
        }),
        ui.rows(results.map((x) => ({
          state: !x.ok ? "failed" : x.world === "same world" ? "proven" : "self",
          name: x.host,
          href: x.url,
          value: x.ok ? `${x.status} · ${x.ms} ms` : x.status ? `HTTP ${x.status}` : "NO ANSWER",
          text: x.ok ? `${x.role}. ${x.world.charAt(0).toUpperCase()}${x.world.slice(1)}.` : `${x.role}. ${x.error || "It did not answer with a page."}`
        }))),
        h("div", { class: "actions" },
          ui.copyButton("Copy as JSON", () => JSON.stringify(report, null, 2), "copy-measurement"),
          ui.button("Download", () => ui.download(`verifrax-measurement-${measuredAt.replace(/[:.]/g, "-")}.json`, JSON.stringify(report, null, 2) + "\n"), { small: true, id: "download-measurement" })),
        ui.note("A row is green when the host answered this device and draws the same world. Amber: it answered, with a different page form. Red: no answer here.")
      ], report, { quiet: !userAsked });
      userAsked = true;
      measure.disabled = false;
      running = false;
    }
    /* The first measurement runs on its own and stays where it is. Later ones were asked for and are brought into view. */
    let userAsked = false;
    run();
  }
});
