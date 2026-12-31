// Times every drawing step in the running game (development only). In the browser console: (await import("/scripts/bench.js")).start()
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export async function start(hour = 16, weather = 1) {
  if (!window.unpaced) { window.unpaced = true; window.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), 1); } await wait(3500);
  game.career.save = () => {}; document.getElementById("enter").click(); document.getElementById("play").click(); await wait(5000);
  const send = game.net.send.bind(game.net); game.net.send = (m) => { if (m.t !== "s" && m.t !== "cops") send(m); };
  const s = document.getElementById("weather"); s.value = weather; s.dispatchEvent(new Event("change")); game.solo.hour = hour;
  const E = game.engine; E.adaptReal = E.adapt.bind(E); E.adapt = () => {}; E.thrift = 0; E.scale = 0.72; E.resize(); await wait(4000);
}
export async function profile(ms = 3000) {
  const E = game.engine, r = E.renderer, gl = r.getContext(), ext = gl.getExtension("EXT_disjoint_timer_query_webgl2"), names = new Map([[E.main, "scene"], [E.mirror, "mirror"], [E.live, "cube"], [E.farRT, "far"], [E.aoRT, "ao"], [E.fogRT, "fog"], [E.lit, "mix"], [E.past[0], "taa"], [E.past[1], "taa"], [null, "out"]]);
  const cpu = {}, gpu = {}, calls = {}, tris = {}, q = [], gaps = []; let depth = 0, frames = 0, last = 0; const add = (o, k, v) => (o[k] = (o[k] ?? 0) + v), R = r.render.bind(r), ER = E.render.bind(E);
  r.render = (s, c) => { if (depth) return R(s, c); depth++; const n = names.get(r.getRenderTarget()) ?? "bloom", Q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, Q); const c0 = r.info.render.calls, t0 = r.info.render.triangles, a = performance.now(); R(s, c); add(cpu, n, performance.now() - a); add(calls, n, r.info.render.calls - c0); add(tris, n, r.info.render.triangles - t0); gl.endQuery(ext.TIME_ELAPSED_EXT); q.push([n, Q]); depth--; };
  E.render = (t, f) => { const a = performance.now(); if (last) gaps.push(a - last); last = a; ER(t, f); add(cpu, "engine", performance.now() - a); frames++; };
  await wait(ms); r.render = R; E.render = ER; await wait(500);
  for (const [n, Q] of q) { if (gl.getQueryParameter(Q, gl.QUERY_RESULT_AVAILABLE)) add(gpu, n, gl.getQueryParameter(Q, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(Q); }
  const per = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, +(v / frames).toFixed(2)])); gaps.sort((a, b) => a - b); const total = Object.values(per(gpu)).reduce((a, b) => a + b, 0);
  return { frames, med: +gaps[gaps.length >> 1].toFixed(1), p90: +gaps[(gaps.length * 0.9) | 0].toFixed(1), gpuTotal: +total.toFixed(1), cpu: per(cpu), gpu: per(gpu), calls: per(calls), tris: per(tris) };
}
/** What each part of the scene costs: everything is timed again with that part hidden. */
export async function parts() {
  const E = game.engine, S = E.scene, out = {}, q = async (name, on, off) => { on?.(); await wait(250); const p = await profile(1700); off?.(); out[name] = `scene ${p.gpu.scene} mirror ${p.gpu.mirror} cube ${p.gpu.cube} total ${p.gpuTotal} | cpu ${p.cpu.engine} | gap ${p.med} | ktri ${(p.tris.scene / 1000) | 0} calls ${p.calls.scene | 0}`; }, hide = (n, o) => q(n, () => (o.visible = false), () => (o.visible = true));
  await q("base"); await hide("ground", E.ground); await hide("city", E.city.group); await hide("props", E.props.group); await hide("dressing", E.dressing); await hide("crowd", S.children.find((o) => o.constructor.name === "Crowd")); await hide("sky", E.dome);
  await q("no near shadow", () => (E.sun.castShadow = false), () => (E.sun.castShadow = true)); const k = E.scale; await q("tiny picture", () => { E.scale = 0.2; E.resize(); }, () => { E.scale = k; E.resize(); }); await q("base again"); return out;
}
/** The true cost of a picture: the same moment drawn over and over, waiting for the graphics chip at the end. Best of several rounds, so other programs matter less. */
export async function pure(rounds = 6, n = 16) {
  const E = game.engine, gl = E.renderer.getContext(), px = new Uint8Array(4), f = E.shiny?.position ?? E.camera.position, got = [], render = E.render.bind(E); E.render = () => {}; let cpu = 1e9;
  const sync = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }; await wait(100);
  for (let k = 0; k < rounds; k++) { E.renderer.setRenderTarget(null); sync(); const a = performance.now(); for (let i = 0; i < n; i++) render(performance.now() / 1000, f.clone()); cpu = Math.min(cpu, (performance.now() - a) / n); E.renderer.setRenderTarget(null); sync(); got.push((performance.now() - a) / n); await wait(60); }
  E.render = render; got.sort((a, b) => a - b); return { best: +got[0].toFixed(1), middle: +got[rounds >> 1].toFixed(1), cpu: +cpu.toFixed(1) };
}
export async function pureParts() {
  const E = game.engine, S = E.scene, out = {}, q = async (n, on, off) => { on?.(); const p = await pure(4, 12); off?.(); out[n] = `${p.best} (cpu ${p.cpu})`; }, hide = (n, o) => o && q(n, () => (o.visible = false), () => (o.visible = true)), by = (n) => S.children.find((o) => o.constructor.name === n), P = E.pass.bind(E);
  await q("all"); await hide("-ground", E.ground); await hide("-city", E.city.group); await hide("-props", E.props.group); await hide("-dressing", E.dressing); await hide("-crowd", by("Crowd")); await hide("-own car", E.shiny); await hide("-fliers", E.fliers); await hide("-sky", E.dome);
  await q("-near shadow", () => (E.sun.castShadow = false), () => (E.sun.castShadow = true)); const R = E.reflect, M = E.mirrorStreet; await q("-mirror", () => (E.reflect = () => {}), () => (E.reflect = R)); await q("-car reflections", () => (E.mirrorStreet = () => {}), () => (E.mirrorStreet = M));
  for (const [n, m] of [["ao", "aoMat"], ["fog", "fogMat"], ["mix", "mixMat"], ["smooth", "taaMat"], ["out", "outMat"]]) await q("-" + n, () => (E.pass = (a, b) => a !== E[m] && P(a, b)), () => (E.pass = P)); const br = E.bloom.render; await q("-bloom", () => (E.bloom.render = () => {}), () => (E.bloom.render = br));
  const k = E.scale; await q("tiny", () => { E.scale = 0.2; E.resize(); }, () => { E.scale = k; E.resize(); }); await q("all again"); return out;
}
/** Drives along a race route and times every picture. `heat` starts a police chase. */
export async function drive(ms = 9000, v = 35, heat = 0) {
  const c = game.car, L = game.races[6].line, E = game.engine, step = c.step.bind(c); let d = 150; const at = () => { let k = 1; while (k < L.s.length - 1 && L.s[k] < d) k++; const f = (d - L.s[k - 1]) / (L.s[k] - L.s[k - 1] || 1), x = L.x[k - 1] + (L.x[k] - L.x[k - 1]) * f, z = L.z[k - 1] + (L.z[k] - L.z[k - 1]) * f; return [x, z, Math.atan2(L.x[k] - L.x[k - 1], L.z[k] - L.z[k - 1])]; };
  c.set(...at()); c.step = (dt) => { d = (d + v * dt) % (L.s.at(-1) - 20); [c.x, c.z, c.h] = at(); c.vf = v; c.vl = 0; }; if (heat) game.life.alarm(heat); await wait(3500);
  const gaps = [], ER = E.render.bind(E); let last = 0; E.render = (t, f) => { const a = performance.now(); if (last) gaps.push(a - last); last = a; ER(t, f); }; await wait(ms); E.render = ER; c.step = step; game.life.reset?.(); gaps.sort((a, b) => a - b); const p = (q) => +gaps[Math.floor(gaps.length * q)].toFixed(1);
  return { fps: +(1000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length)).toFixed(0), middle: p(0.5), slow10: p(0.9), slow1: p(0.99), worst: p(0.9999), over17: Math.round((gaps.filter((g) => g > 17).length / gaps.length) * 100) + "%" };
}
/** Draws at the pace of a 60 Hz screen, as players see it, and says where the time went in the slow pictures. */
export function pace60() { let next = performance.now(); window.requestAnimationFrame = (cb) => { const now = performance.now(); next = Math.max(next + 1000 / 60, now); if (next - now > 20) next = now + 1000 / 60; const ch = () => { const left = next - performance.now(); if (left > 5) setTimeout(ch, left - 5); else if (left > 0.2) { const m = new MessageChannel(); m.port1.onmessage = ch; m.port2.postMessage(0); } else cb(performance.now()); }; ch(); }; }
export async function trace(ms = 9000, v = 35, heat = 0) {
  const E = game.engine, r = E.renderer, log = [], undo = []; let cur = {}; const wrap = (o, k, n) => { const f = o[k]; o[k] = function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { cur[n] = (cur[n] ?? 0) + performance.now() - t; } }; undo.push(() => (o[k] = f)); };
  wrap(E, "farShadows", "far"); wrap(E, "reflect", "reflect"); wrap(E, "mirrorStreet", "cube"); wrap(E.props, "update", "props"); wrap(E.city, "update", "trims"); wrap(E.dressing, "update", "dressing"); wrap(E.fliers, "update", "fliers"); wrap(E.bloom, "render", "bloom"); wrap(E.pm, "fromScene", "env"); wrap(game.life, "begin", "life.begin"); wrap(game.life, "update", "life.update"); for (const o of E.scene.children) if (o.constructor.name === "Crowd") wrap(o, "update", "crowd"); wrap(r, "render", "allRender");
  const ER = E.render; let last = 0; E.render = function (t, f) { const a = performance.now(); ER.call(this, t, f); const b = performance.now(); cur.engine = b - a; cur.gap = last ? a - last : 0; last = a; log.push(cur); cur = {}; }; undo.push(() => (E.render = ER));
  const res = await drive(ms, v, heat); undo.reverse().forEach((f) => f()); const L = log.slice(20), slow = L.filter((o) => o.gap > 25), mean = (l) => { const s = {}; for (const o of l) for (const k in o) s[k] = (s[k] ?? 0) + o[k] / l.length; for (const k in s) s[k] = +s[k].toFixed(1); return s; };
  return { res, frames: L.length, slow: slow.length, all: mean(L), slowMean: mean(slow), worst: [...slow].sort((a, b) => b.gap - a.gap).slice(0, 3).map((o) => mean([o])), when: L.map((o, i) => (o.gap > 25 ? i : -1)).filter((i) => i >= 0).slice(0, 30).join(" ") };
}
/** Two ways of drawing the same moment, taking turns so that both see the same computer. */
export async function versus(on, off, rounds = 8) { const a = [], b = []; for (let i = 0; i < rounds; i++) { on(); a.push((await pure(1, 14)).best); off(); b.push((await pure(1, 14)).best); } on(); const m = (l) => +l.sort((x, y) => x - y)[l.length >> 1].toFixed(1); return { with: m(a), without: m(b) }; }
export async function goTo(d) { const L = game.races[6].line; let k = 0; while (L.s[k] < d) k++; game.car.set(L.x[k], L.z[k], Math.atan2(L.x[k + 1] - L.x[k], L.z[k + 1] - L.z[k])); await wait(1800); }
