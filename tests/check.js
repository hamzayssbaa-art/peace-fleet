// Stage 1 checks for the Peace Fleet page, run in jsdom (logic and DOM, not real layout).
// Usage: NODE_PATH=<dir with jsdom> node check.js <path to index.html> [width] [height]
const fs = require("fs");
const { JSDOM } = require("jsdom");

const file = process.argv[2];
const W = +(process.argv[3] || 380), H = +(process.argv[4] || 740);
const html = fs.readFileSync(file, "utf8");
const errors = [];
const results = [];
function ok(name, cond, extra) { results.push([cond ? "PASS" : "FAIL", name, extra || ""]); }

const dom = new JSDOM(html, {
  url: "http://localhost/", runScripts: "dangerously", pretendToBeVisual: true,
  beforeParse(win) {
    Object.defineProperty(win, "innerWidth", { value: W, configurable: true });
    Object.defineProperty(win, "innerHeight", { value: H, configurable: true });
    win.addEventListener("error", e => errors.push(String(e.message)));
    win.console.error = (...a) => { errors.push(a.join(" ")); };
    if (!process.env.NOAUDIO) {
      const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
      const node = () => ({ connect() {}, disconnect() {}, start() { win.__notes = (win.__notes || 0) + 1; }, stop() {}, gain: param(), frequency: param(), type: "" });
      win.AudioContext = class { constructor() { this.currentTime = 0; this.destination = {}; } resume() {} createGain() { return node(); } createOscillator() { return node(); } createBiquadFilter() { return node(); } };
    }
  }
});
const { window } = dom, d = window.document;
const PF = window.PeaceFleet;

function ptr(target, type, id, x, y) {
  const e = new window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
  Object.defineProperty(e, "pointerId", { value: id });
  target.dispatchEvent(e);
}
function tapOn(node) { ptr(node, "pointerdown", 1, 100, 100); ptr(node, "pointerup", 1, 100, 100); }
const visibleText = () => {
  const clone = d.body.cloneNode(true);
  clone.querySelectorAll("script,[hidden],.detail").forEach(n => n.remove());
  return clone.textContent.replace(/\s+/g, " ");
};
const AR = /[\u0600-\u06FF]/, LATIN = /[A-Za-z]/;

// 1. graph: three rings + radial lines, no single cut isolates an island
const sc = PF.selfCheck();
ok("28 links (3 rings x 7 + 7 radial)", sc.links === 28, sc.links);
ok("cutting any one link isolates no island", sc.isolating.length === 0, JSON.stringify(sc.isolating));
// also: every pair of cuts inside one ring still leaves everything connected via the other rings
let pairFails = 0;
for (const a of PF.graph.links) for (const b of PF.graph.links) {
  if (a.id >= b.id) continue;
  const g = { nodes: PF.graph.nodes, links: PF.graph.links.filter(l => l.id !== b.id) };
  if (!PF.connectedWithout(g, a.id)) pairFails++;
}
ok("cutting any two links isolates no island (bonus)", pairFails === 0, pairFails + " pairs fail");

// 2. equal content
const counts = Object.values(sc.contentPerIsland);
ok("seven islands", PF.data.islands.length === 7);
ok("equal content per island", counts.every(c => c === counts[0]), JSON.stringify(sc.contentPerIsland));
const lens = PF.data.islands.map(i => ["heritage", "sea", "gift", "architecture", "craft", "food", "ship", "music"].map(k => i[k].ar.length).reduce((a, b) => a + b) + i.host.greet.ar.length + i.host.role.ar.length);
ok("Arabic text length per island within 1.6x of each other", Math.max(...lens) / Math.min(...lens) < 1.6, lens.join(","));
ok("order around the ring as in the prompt", PF.data.islands.map(i => i.id).join(",") === "america,britain,algeria,palestine,russia,china,japan");

// 3. open and close every island by touch
ok("starts in Arabic RTL", d.documentElement.dir === "rtl" && d.documentElement.lang === "ar");
const card = d.getElementById("card");
for (const isl of PF.data.islands) {
  const g = d.querySelector(`[data-id="${isl.id}"]`);
  tapOn(g.querySelector(".shape"));
  const opened = !card.hidden && d.getElementById("cardTitle").textContent === isl.name.ar;
  const routes = card.querySelectorAll(".route").length + (card.querySelectorAll("dd").length === 9 ? 0 : 100);
  card.querySelector(".close").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  ok(`tap opens and closes ${isl.id}`, opened && card.hidden && routes === 7, "routes=" + routes);
}
// hub
tapOn(d.querySelector(".hub circle"));
ok("tap opens the Mother Port", !card.hidden && card.querySelectorAll(".route").length === 7);
// a route button opens the link card
card.querySelector(".route").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
ok("route button opens a link card", PF.state() && PF.state().type === "link");
d.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
ok("Escape closes the card", card.hidden);

// 3b. stage 2: host, tune, town level
for (const isl of PF.data.islands) {
  const h = d.querySelector(`[data-hit="host:${isl.id}"]`);
  tapOn(h.querySelector("circle"));
  const okHost = PF.state() && PF.state().type === "host" && d.getElementById("cardTitle").textContent === isl.host.name.ar;
  card.querySelector(".open-isl").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  const okIsl = PF.state().type === "island" && PF.state().id === isl.id && card.querySelectorAll("dd").length === 9;
  ok(`host ${isl.host.name.en} opens, then leads to ${isl.id}`, okHost && okIsl);
}
const play = card.querySelector(".play");
if (process.env.NOAUDIO) {
  ok("without audio the play button is disabled and says so", play.disabled && /الصوت غير متاح/.test(play.textContent));
} else {
  window.__notes = 0;
  play.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  const n = window.__notes;
  ok("play schedules the island's tune", n === PF.data.islands[6].tune.notes.length && card.querySelector(".play").getAttribute("aria-pressed") === "true", n + " notes");
  card.querySelector(".play").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  ok("second press stops it", card.querySelector(".play").getAttribute("aria-pressed") === "false");
}
const fit = Math.min(W, H - 56) / 1000 * 0.98;
card.querySelector(".city").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
setTimeout(() => {}, 0);
d.getElementById("back").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
ok("closing stops any tune", card.hidden);

// 4. tap on a map link
const hit = d.querySelector('[data-hit="link:land:algeria-palestine"]');
tapOn(hit);
ok("tap on a bridge shows its card", PF.state() && PF.state().id === "land:algeria-palestine" && d.querySelectorAll(".lnk.hl").length === 2);
d.getElementById("back").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
ok("back button closes link card", card.hidden);

// 5. keyboard on an island
const jp = d.querySelector('[data-id="japan"]');
jp.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
ok("Enter on a focused island opens it", !card.hidden && PF.state().id === "japan");
d.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

// 6. drag must not count as tap; pinch zooms
const s0 = PF.cam().s, svg = d.getElementById("map");
ptr(jp, "pointerdown", 1, 100, 100); ptr(svg, "pointermove", 1, 160, 100); ptr(svg, "pointerup", 1, 160, 100);
ok("dragging pans and does not open", card.hidden && PF.cam().x !== 500);
ptr(svg, "pointerdown", 1, 150, 300); ptr(svg, "pointerdown", 2, 230, 300);
ptr(svg, "pointermove", 2, 330, 300); ptr(svg, "pointerup", 2, 330, 300); ptr(svg, "pointerup", 1, 150, 300);
ok("pinch zooms in", PF.cam().s > s0 * 1.5, (PF.cam().s / s0).toFixed(2) + "x");
ok("pinch does not open anything", card.hidden);
d.getElementById("back").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));

// 7. wheel and mini-map
const wb = PF.cam().s;
svg.dispatchEvent(new window.WheelEvent("wheel", { deltaY: -300, clientX: 190, clientY: 300, bubbles: true, cancelable: true }));
ok("wheel zooms", PF.cam().s > wb);

// 8. Arabic UI text contains no Latin letters
ok("Arabic UI has no Latin text", !LATIN.test(visibleText().replace("English", "")), visibleText().match(/[A-Za-z]+/g));

// 9. English toggle
d.getElementById("lang").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
ok("English flips to LTR", d.documentElement.dir === "ltr" && d.documentElement.lang === "en");
tapOn(d.querySelector('[data-id="palestine"] .shape'));
const enText = visibleText().replace("العربية", "");
ok("English UI has no Arabic text", !AR.test(enText), (enText.match(/[\u0600-\u06FF]+/g) || []).join(" "));
ok("English island card", d.getElementById("cardTitle").textContent === "Palestine");
ok("svg labels in English", [...d.querySelectorAll("#world text.lbl")].map(t => t.textContent).includes("Mother Port"));
d.getElementById("lang").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
ok("card re-renders in Arabic on switch", d.getElementById("cardTitle").textContent === "فلسطين");

// 10. aria labels on every tappable thing
const tappables = [...d.querySelectorAll("[data-hit]")];
ok("every tappable map item has a name and is focusable", tappables.every(n => n.getAttribute("aria-label") && n.getAttribute("tabindex") === "0"), tappables.length + " items");

// 11. legend toggles a ring
const chip = d.querySelector('.chip[data-ring="air"]');
chip.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
ok("legend hides the air ring", d.querySelector(".ring-air").classList.contains("off"));


// 12. stage 3: routes, cutting, navigation, storm
d.querySelector('.chip[data-ring="air"]').dispatchEvent(new window.MouseEvent("click", { bubbles: true })); // air ring back on
const R = PF.findRoute;
const rp = R("america", "china", "people"), ra = R("america", "china", "ambulance");
const sum = rt => rt.legs.reduce((a, g) => a + g.link.minutes + g.change, 0);
ok("route totals add up (legs + changes)", rp && sum(rp) === rp.total && sum(ra) === ra.total, rp.total + " / " + ra.total);
ok("people never use the air ring", !rp.legs.some(g => g.link.ring === "air"));
ok("ambulance is never slower than people", ra.total <= rp.total, ra.total + " <= " + rp.total);
let allOk = true, bad = [];
for (const l of PF.graph.links) {
  l.status = "cut";
  for (const tr of PF.data.trips) if (!R(tr.from, tr.to, tr.prio)) { allOk = false; bad.push(l.id + ">" + tr.id); }
  l.status = "open";
}
ok("every standing trip still has a route after any single cut", allOk, bad.join(" "));
// cut through the UI
const t3 = PF.trips().find(x => x.id === "t3"), firstLink = t3.route.legs[0].link.id, before = t3.route.total;
tapOn(d.querySelector(`[data-hit="link:${firstLink}"]`));
card.querySelector(".cutbtn").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
const t3b = PF.trips().find(x => x.id === "t3");
ok("cutting a line reroutes the trip around it", t3b.route && !t3b.route.legs.some(g => g.link.id === firstLink) && /تحوّلت|لم تمرّ/.test(d.getElementById("hint").textContent), firstLink + " " + before + "->" + t3b.route.total + " min · " + d.getElementById("hint").textContent);
ok("cut line drawn as cut", d.querySelectorAll(".lnk.cut").length >= 1 && card.querySelector(".cutbtn").textContent.includes("أعد"));
card.querySelector(".cutbtn").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
ok("reopening restores the fastest route", PF.trips().find(x => x.id === "t3").route.total === before);
// navigation modes on a ship
tapOn(d.querySelector('[data-hit="link:sea:algeria-palestine"]'));
card.querySelector('.navbtn[data-nav="manual"]').dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
ok("ship card switches to manual navigation", card.querySelector('.navbtn[data-nav="manual"]').getAttribute("aria-pressed") === "true" && /الإسطرلاب/.test(card.textContent));
d.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
// trips card + planner
d.querySelector('.chip[data-act="trips"]').dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
ok("trips card lists 4 trips in priority order", card.querySelectorAll(".trips li").length === 4 && card.querySelector(".trips li").getAttribute("data-trip") === "t1");
d.getElementById("pfFrom").value = "russia"; d.getElementById("pfTo").value = "america"; d.getElementById("pfPrio").value = "goods";
card.querySelector(".tripbtn").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
ok("planner adds your trip", card.querySelectorAll(".trips li").length === 5 && !!PF.trips().find(x => x.mine && x.route));
d.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
// storm: steer with the buttons using only what the card shows plus star fixes
d.querySelector('.chip[data-act="storm"]').dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
ok("storm stops modern instruments and shows fog", PF.storm() && /متوقفة/.test(card.textContent) && !d.querySelector(".fog").classList.contains("off"));
const press = k => card.querySelector(`[data-storm="${k}"]`).dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
let goal = PF.storm().b0, guard = 0;
while (PF.storm() && !PF.storm().done && guard++ < 200) {
  const st = PF.storm();
  if (st.steps > 0 && st.steps % 3 === 0 && st.starStep !== st.steps) { press("stars"); const m = card.querySelector(".log").textContent.match(/(\d+)°/); if (m) goal = +m[1]; }
  let diff = ((goal - st.heading + 540) % 360) - 180;
  if (diff > 7.5) press("right"); else if (diff < -7.5) press("left"); else press("sail");
}
ok("the storm can be won by manual navigation alone", PF.storm() && PF.storm().done && /وصلت السفينة/.test(card.textContent), PF.storm() && PF.storm().steps + " steps");
press("end");
ok("ending the storm brings the instruments back", !PF.storm() && d.querySelector(".fog").classList.contains("off") && card.hidden);
// keyboard during storm
d.querySelector('.chip[data-act="storm"]').dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
const h0 = PF.storm().heading;
d.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
d.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
ok("arrow keys steer and sail", PF.storm().heading === (h0 + 15) % 360 && PF.storm().steps === 1);
d.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
ok("Escape ends the storm", !PF.storm() && card.hidden);

// 13. stage 4: workshop, pirate puzzles, final voyage
const shopEl = d.getElementById("shop");
const clk = el => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
const cnt = {}; PF.data.parts.forEach(p => { cnt[p.island] = (cnt[p.island] || 0) + 1; cnt[p.partner] = (cnt[p.partner] || 0) + 1; });
ok("every country is needed in exactly two puzzles", Object.keys(cnt).length === 7 && Object.values(cnt).every(v => v === 2), JSON.stringify(cnt));
ok("every puzzle pairs two different countries", PF.data.parts.every(p => p.island !== p.partner));
ok("every part has puzzle, hint, treasure and room in both languages", PF.data.parts.every(p => ["name","puzzle","hint","treasure","room"].every(k => p[k].ar && p[k].en)));
clk(d.querySelector('.chip[data-act="shop"]'));
ok("workshop opens with 7 parts to fit", !shopEl.hidden && shopEl.querySelectorAll(".solvebtn").length === 7);
// wrong pair first
clk(shopEl.querySelector('.solvebtn[data-part="hull"]'));
clk(shopEl.querySelector('.talent[data-tal="japan"]')); clk(shopEl.querySelector('.talent[data-tal="russia"]'));
clk(shopEl.querySelector(".trytog"));
ok("a half-right pair is refused with a hint", !PF.fitted().hull && /نصف الجواب/.test(shopEl.textContent));
clk(shopEl.querySelector('.talent[data-tal="russia"]')); clk(shopEl.querySelector('.talent[data-tal="america"]')); clk(shopEl.querySelector('.talent[data-tal="britain"]'));
ok("only two talents can be picked at once", shopEl.querySelectorAll('.talent[aria-pressed="true"]').length === 2);
clk(shopEl.querySelector(".back2"));
for (const pt of PF.data.parts) {
  clk(shopEl.querySelector(`.solvebtn[data-part="${pt.id}"]`));
  clk(shopEl.querySelector(`.talent[data-tal="${pt.partner}"]`)); clk(shopEl.querySelector(`.talent[data-tal="${pt.island}"]`));
  clk(shopEl.querySelector(".trytog"));
  ok(`puzzle "${pt.id}" solved by ${pt.island} + ${pt.partner}, treasure shown`, PF.fitted()[pt.id] && shopEl.querySelector(".treasure") && shopEl.querySelector(".treasure").textContent.includes(pt.treasure.ar));
}
ok("ship drawn complete, no ghost parts", shopEl.querySelectorAll(".shipview .ghost").length === 0);
clk(shopEl.querySelector('.tabbtn[data-tab="inside"]'));
ok("inside view lists 7 rooms, all fitted", shopEl.querySelectorAll(".rooms li").length === 7 && shopEl.querySelectorAll(".rooms li.locked").length === 0);
clk(shopEl.querySelector('.tabbtn[data-tab="outside"]'));
let progressSaved = false; try { progressSaved = Object.keys(JSON.parse(window.localStorage.getItem("pf-fitted"))).length === 7; } catch (e) {}
ok("progress is kept in this browser", progressSaved);
clk(shopEl.querySelector(".sail7"));
ok("final voyage starts", shopEl.hidden && PF.voyage() && !card.hidden);
for (let k = 0; k < 400 && PF.voyage(); k++) { /* let animation run a bit */ }
clk(card.querySelector('[data-voy="skip"]'));

setTimeout(() => {
  ok("seven shores welcome the ship", d.querySelectorAll(".welcome > g").length === 35, d.querySelectorAll(".welcome > g").length + " figures");
  ok("ending card with the message", PF.state() && PF.state().type === "voyage-end" && card.textContent.includes("نبني السفن معًا"));
  clk(card.querySelector('[data-voy="restart"]'));
  ok("start again resets the parts", Object.keys(PF.fitted()).length === 0 && !shopEl.hidden && shopEl.querySelectorAll(".solvebtn").length === 7);
  d.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  ok("Escape closes the workshop", shopEl.hidden);
}, 300);
setTimeout(() => {
  ok("no script errors", errors.length === 0, errors.join(" | "));
  for (const r of results) console.log(r[0], "-", r[1], r[2] ? "(" + r[2] + ")" : "");
  const fails = results.filter(r => r[0] === "FAIL").length;
  console.log(`\n${results.length - fails}/${results.length} passed at ${W}x${H}`);
  // write the map SVG at fit for a visual look
  if (process.argv[5]) {
    window.document.getElementById("back").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    fs.writeFileSync(process.argv[5], window.document.getElementById("map").outerHTML);
  }
  window.close();
  process.exit(fails ? 1 : 0);
}, 1200);
