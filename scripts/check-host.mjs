/*
 * status.verifrax.net: what only this host can check about itself.
 *
 * The page measures other hosts. Here they are played by this file, so that every outcome the page can
 * report is produced on purpose: a host in the same world, one in a different world, one with no scene
 * file, and one that does not answer.
 */
const SILENT = "corpiform";
const DIFFERENT = "proof";
const NO_SCENE = "docs";

export async function answer(url, { bytes }) {
  const u = new URL(url);
  if (!u.hostname.endsWith(".verifrax.net")) return null;
  const host = u.hostname.split(".")[0];
  if (host === SILENT) return { status: 503, contentType: "text/plain", body: "unavailable" };
  if (u.pathname === "/") return { status: 200, contentType: "text/html", body: "<!doctype html><title>stand-in</title>" };
  if (host === DIFFERENT && u.pathname === "/next/assets/scene.js") return { status: 200, contentType: "text/javascript", body: "/* another scene */" };
  if (host !== DIFFERENT && host !== NO_SCENE && u.pathname === "/assets/system/assets/scene.js") return { status: 200, contentType: "text/javascript", body: await bytes("assets/system/assets/scene.js") };
  return { status: 404, contentType: "text/plain", body: "not found" };
}

export async function check({ page, ok, at }) {
  await page.waitForFunction(() => window.verifrax.result() !== null, null, { timeout: 60000 });
  const first = await page.evaluate(() => ({
    report: window.verifrax.result(),
    word: document.querySelector("#result .verdict-word").textContent,
    tone: document.querySelector("#result .verdict").dataset.tone,
    rows: [...document.querySelectorAll("#result .rows li")].map((li) => [li.dataset.name, li.dataset.state]),
    published: document.getElementById("published").textContent
  }));
  const by = Object.fromEntries(first.report.hosts.map((h) => [h.host.split(".")[0], h]));
  ok(`${at}: the measurement covers every host the signed snapshot names`, first.report.total === 11 && first.report.hosts.length === 11 && first.rows.length === 11, String(first.report.total));
  ok(`${at}: a host that answers with the same scene file is counted in the one world`, by.verify.ok && by.verify.world === "same world" && by.verify.scene_sha256 === first.report.scene_sha256);
  ok(`${at}: a host that answers with another scene file is said to draw a different world`, by[DIFFERENT].ok && by[DIFFERENT].world === "a different world");
  ok(`${at}: a host that answers with no scene file is said to have none`, by[NO_SCENE].ok && by[NO_SCENE].world === "no scene file found");
  ok(`${at}: a host that does not answer is not counted as answering`, !by[SILENT].ok && by[SILENT].status === 503 && first.report.answering === 10);
  ok(`${at}: the words on the page are exactly what was counted`, first.word === "10 OF 11 ANSWERING" && first.tone === "self" && first.report.same_world === 8, `${first.word} / ${first.report.same_world}`);
  const state = Object.fromEntries(first.rows.map(([name, s]) => [name.split(".")[0], s]));
  ok(`${at}: each row carries the state of its host`, state.verify === "proven" && state[DIFFERENT] === "self" && state[NO_SCENE] === "self" && state[SILENT] === "failed", JSON.stringify(state));
  ok(`${at}: the last published measurement is shown beside the live one, not mixed into it`, /Last published measurement: \d+ of \d+ green/.test(first.published), first.published);
  await page.click("#measure");
  await page.waitForFunction((before) => { const r = window.verifrax.result(); return r && r.measured_at !== before && !document.getElementById("measure").disabled; }, first.report.measured_at, { timeout: 60000 });
  ok(`${at}: asking again takes a new measurement`, await page.evaluate((before) => window.verifrax.result().measured_at > before, first.report.measured_at));
}
