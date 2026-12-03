#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import {
  validateScript, syncTimes, findSync, isPasswordVisible, storyOf, cellCaptures,
} from './lib.mjs';

const TIMEOUT_MS = 5000;
const SETTLE_MS = 10000;
const PACE = { warmUp: 500, lead: 1200, move: 1000, drag: 2000, after: 800, hold: 1800, typeDelay: 60 };
const WARM_UP_PAGE = '<body style="margin:0;height:100vh;background:#000">'
  + '<i id="tick" style="position:fixed;left:0;top:0;width:1px;height:1px"></i>'
  + '<script>let n = 0; (function repaint() { tick.style.background = n++ % 2 ? "#010101" : "#020202";'
  + ' requestAnimationFrame(repaint); })();</script>';
const OUTPUTS = /^(raw\.webm|chapters\.json|story\.json|still-\d+\.png|cell-[\w-]+\.png|scene-\d+\.png|failure\.(png|aria\.txt)|look\.(png|aria\.txt))$/;
const HIDE_POINTER = '[data-demo-cursor],[data-demo-halo],[data-demo-ripple]{display:none!important}';

class SceneFailure extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function parseArgs(argv) {
  const [mode, scriptPath, stateDir, outDir, ...rest] = argv;
  const opts = {};
  for (let i = 0; i < rest.length; i += 2) opts[rest[i].replace(/^--/, '')] = Number(rest[i + 1]);
  return { mode, scriptPath, stateDir, outDir, scene: opts.scene, steps: opts.steps };
}

function locate(page, loc) {
  const exact = { exact: loc.exact === true };
  if (loc.role) return page.getByRole(loc.role, loc.name ? { name: loc.name, ...exact } : {});
  if (loc.label) return page.getByLabel(loc.label, exact);
  if (loc.text) return page.getByText(loc.text, exact);
  if (loc.placeholder) return page.getByPlaceholder(loc.placeholder, exact);
  if (loc.testId) return page.getByTestId(loc.testId);
  return page.locator(loc.css);
}

function describe(step) {
  return JSON.stringify(step);
}

async function glide(page, state, x, y, duration = PACE.move) {
  const [fromX, fromY] = state.pointer || [x, y - 120];
  const began = Date.now();
  for (;;) {
    const t = Math.min(1, (Date.now() - began) / duration);
    const ease = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
    await page.mouse.move(fromX + (x - fromX) * ease, fromY + (y - fromY) * ease);
    if (t === 1) break;
    await page.waitForTimeout(40);
  }
  state.pointer = [x, y];
}

async function centre(locator) {
  await locator.waitFor({ state: 'visible', timeout: TIMEOUT_MS });
  const box = await locator.boundingBox();
  return [box.x + box.width / 2, box.y + box.height / 2];
}

async function drag(page, source, target, { filmed, state }) {
  const [fromX, fromY] = await centre(source);
  if (!filmed) await page.mouse.move(fromX, fromY);
  await page.mouse.down();
  const [toX, toY] = await centre(target);
  if (filmed) await glide(page, state, toX, toY, PACE.drag);
  else await page.mouse.move(toX, toY, { steps: 10 });
  await page.mouse.up();
}

async function runStep(page, step, ctx) {
  const { base, filmed, state } = ctx;
  const [verb] = Object.keys(step).filter((k) => k !== 'value' && k !== 'to');
  if (verb === 'goto') return page.goto(base + step.goto, { waitUntil: 'domcontentloaded' });
  if (verb === 'wait') return page.waitForTimeout(step.wait);
  if (verb === 'press') return page.keyboard.press(step.press);

  const target = locate(page, step[verb]);
  await target.waitFor({ state: 'visible', timeout: TIMEOUT_MS });
  if (filmed) {
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    await glide(page, state, box.x + box.width / 2, box.y + box.height / 2);
  }
  if (verb === 'drag') return drag(page, target, locate(page, step.to), ctx);
  if (verb === 'click') return target.click({ timeout: TIMEOUT_MS });
  if (verb === 'hover') return target.hover({ timeout: TIMEOUT_MS });
  if (verb === 'select') return target.selectOption(step.value, { timeout: TIMEOUT_MS });
  if (!filmed) return target.fill(step.value, { timeout: TIMEOUT_MS });
  await target.click({ timeout: TIMEOUT_MS });
  await target.fill('');
  return target.pressSequentially(step.value, { delay: PACE.typeDelay });
}

async function runExpect(page, item) {
  const [kind] = Object.keys(item);
  if (kind === 'visible' || kind === 'hidden') {
    return locate(page, item[kind]).first().waitFor({ state: kind, timeout: TIMEOUT_MS });
  }
  if (kind === 'text') {
    return page.waitForFunction((t) => document.body.innerText.includes(t), item.text, { timeout: TIMEOUT_MS });
  }
  return page.waitForURL((u) => u.href.includes(item.url), { timeout: TIMEOUT_MS, waitUntil: 'commit' });
}

async function settle(page) {
  await page.waitForLoadState('networkidle', { timeout: SETTLE_MS }).catch(() => {});
}

async function guardSignedIn(page) {
  if (await isPasswordVisible(page)) {
    throw new SceneFailure(4, 'the app is showing a sign-in page. Run session.mjs signin again; nothing was recorded.');
  }
}

async function runScene(page, scene, ctx, stopAfter) {
  const { base, filmed } = ctx;
  if (scene.start !== undefined) {
    await page.goto(base + scene.start, { waitUntil: 'domcontentloaded' });
    await settle(page);
  }
  await guardSignedIn(page);
  await cropCells(page, ctx);
  ctx.ready();
  if (filmed) await page.waitForTimeout(PACE.lead);
  const steps = stopAfter === undefined ? scene.steps || [] : (scene.steps || []).slice(0, stopAfter);
  if (filmed && steps.length) await setHalo(page, ctx.state, true);
  for (const [i, step] of steps.entries()) {
    try {
      await runStep(page, step, ctx);
    } catch (err) {
      throw new SceneFailure(1, `step ${i + 1} ${describe(step)} failed: ${err.message.split('\n')[0]}`);
    }
    await page.waitForLoadState('domcontentloaded');
    await guardSignedIn(page);
    if (filmed) await page.waitForTimeout(PACE.after);
  }
  if (stopAfter !== undefined) return;
  for (const item of scene.expect) {
    try {
      await runExpect(page, item);
    } catch {
      throw new SceneFailure(1, `check ${describe(item)} did not pass`);
    }
  }
  if (filmed) {
    await setHalo(page, ctx.state, false);
    await page.waitForTimeout(PACE.hold);
  }
}

async function boxOf(page, locator, what, viewport) {
  let box;
  try {
    box = await locate(page, locator).first().boundingBox({ timeout: TIMEOUT_MS });
  } catch {
    throw new SceneFailure(1, `${what} was not found on the page`);
  }
  const inside = box && box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width && box.y + box.height <= viewport.height;
  if (!inside) throw new SceneFailure(1, `${what} is off screen, so it can't be cropped`);
  return { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) };
}

// Runs before the scene's ready mark, in time assemble cuts out, so the crops never show in the video.
async function cropCells(page, { cells, outDir, viewport }) {
  for (const cell of cells) {
    const clip = await boxOf(page, cell.locator, cell.what, viewport);
    await page.screenshot({ path: path.join(outDir, cell.file), clip, style: HIDE_POINTER });
  }
}

// Runs after the scene's end mark, also in time assemble cuts out.
async function captureEnd(page, scene, n, { outDir, viewport }) {
  const still = `still-${String(n).padStart(2, '0')}.png`;
  await page.screenshot({ path: path.join(outDir, still), style: HIDE_POINTER });
  const boxes = [];
  for (const item of scene.expect.filter((check) => check.label)) {
    boxes.push({ label: item.label, ...await boxOf(page, item.visible, `the box for label "${item.label}"`, viewport) });
  }
  return { still, boxes };
}

async function setHalo(page, state, shown) {
  state.haloHidden = !shown;
  await page.evaluate((show) => (show ? window.__demo.showHalo() : window.__demo.hideHalo()), shown);
}

async function snapshot(page, outDir, name) {
  await page.screenshot({ path: path.join(outDir, `${name}.png`) });
  fs.writeFileSync(path.join(outDir, `${name}.aria.txt`), await page.locator('body').ariaSnapshot());
}

function clearOutputs(outDir) {
  for (const name of fs.readdirSync(outDir)) {
    if (OUTPUTS.test(name)) fs.rmSync(path.join(outDir, name), { force: true });
  }
  fs.rmSync(path.join(outDir, '.video'), { recursive: true, force: true });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!['rehearse', 'record', 'screenshots'].includes(args.mode) || !args.outDir) {
    process.stderr.write('usage: run.mjs <rehearse|record|screenshots> <script.json> <state-dir> <out-dir> [--scene N] [--steps K]\n');
    return 2;
  }
  const script = JSON.parse(fs.readFileSync(args.scriptPath, 'utf8'));
  const errors = validateScript(script);
  if (errors.length) {
    process.stderr.write(`The scene script is not valid:\n${errors.map((e) => `- ${e}`).join('\n')}\n`);
    return 2;
  }
  if ((args.scene !== undefined || args.steps !== undefined) && args.mode !== 'rehearse') {
    process.stderr.write('--scene and --steps are for rehearse only; record and screenshots run every scene.\n');
    return 2;
  }
  if (args.scene !== undefined && !script.scenes[args.scene - 1]) {
    process.stderr.write(`There is no scene ${args.scene}; the script has ${script.scenes.length}.\n`);
    return 2;
  }
  const settings = JSON.parse(fs.readFileSync(path.join(args.stateDir, 'settings.json'), 'utf8'));
  const base = settings.url.replace(/\/$/, '');
  fs.mkdirSync(args.outDir, { recursive: true });
  clearOutputs(args.outDir);

  const filmed = args.mode === 'record';
  const videoDir = path.join(args.outDir, '.video');
  const state = { pointer: null, pointerHidden: args.mode === 'screenshots', haloHidden: false, hide: script.hide || [] };
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: script.viewport,
    storageState: path.join(args.stateDir, 'session.json'),
    ...(filmed ? { recordVideo: { dir: videoDir, size: script.viewport } } : {}),
  });
  await context.exposeBinding('__demoState', () => state);
  await context.addInitScript({ path: new URL('./overlay.js', import.meta.url).pathname });
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  let syncWallMs = null;
  if (filmed) {
    await page.setContent(WARM_UP_PAGE);
    await page.waitForTimeout(PACE.warmUp);
    await page.evaluate(() => { document.body.style.background = '#fff'; });
    syncWallMs = Date.now();
    await page.waitForTimeout(PACE.warmUp);
  }

  const scenes = [...script.scenes.entries()].slice(firstScene(script, args.scene), args.scene || script.scenes.length);
  const marks = [];
  const capturing = args.mode !== 'screenshots';
  const cellPlan = cellCaptures(script);
  const captures = [];
  let failed = null;
  for (const [i, scene] of scenes) {
    const n = i + 1;
    const last = n === scenes[scenes.length - 1][0] + 1;
    const stopAfter = last ? args.steps : undefined;
    const ready = () => marks.push(Date.now());
    const where = { outDir: args.outDir, viewport: script.viewport };
    try {
      await runScene(page, scene, { base, filmed, state, ready, ...where, cells: capturing ? cellPlan.get(i) || [] : [] }, stopAfter);
      marks.push(Date.now());
      if (stopAfter !== undefined) {
        process.stdout.write(`STOPPED ${n} ${scene.caption} after step ${args.steps}\n`);
      } else {
        if (capturing) captures[i] = await captureEnd(page, scene, n, where);
        if (args.mode === 'screenshots') {
          await page.evaluate(() => window.__demo.hidePointer());
          await page.screenshot({ path: path.join(args.outDir, `scene-${String(n).padStart(2, '0')}.png`) });
        }
        process.stdout.write(`PASS ${n} ${scene.caption}\n`);
      }
    } catch (err) {
      if (!(err instanceof SceneFailure)) throw err;
      failed = err;
      process.stdout.write(`FAIL ${n} ${scene.caption}\n`);
      process.stderr.write(`scene ${n} (${scene.caption}): ${err.message}\n`);
      await snapshot(page, args.outDir, 'failure');
      process.stderr.write(`On screen: ${path.join(args.outDir, 'failure.png')} and failure.aria.txt\n`);
      break;
    }
  }
  if (!failed && args.mode === 'rehearse') {
    await snapshot(page, args.outDir, 'look');
    process.stdout.write(`look: ${path.join(args.outDir, 'look.png')}\nlook: ${path.join(args.outDir, 'look.aria.txt')}\n`);
  }

  const video = page.video();
  await context.close();

  if (filmed) {
    const raw = path.join(args.outDir, 'raw.webm');
    if (!failed) {
      fs.renameSync(await video.path(), raw);
      try {
        const times = syncTimes({ marks, syncWallMs, syncVideoSec: findSync(raw) });
        writeChapters(args.outDir, script, times, captures);
      } catch (err) {
        fs.rmSync(raw, { force: true });
        failed = new SceneFailure(1, err.message);
        process.stderr.write(`${err.message}\n`);
      }
    }
    fs.rmSync(videoDir, { recursive: true, force: true });
    if (!failed) process.stdout.write(`video: ${raw}\n`);
  } else if (!failed && args.mode === 'screenshots') {
    writeChapters(args.outDir, script, null, captures);
  }
  await browser.close();
  return failed ? failed.code : 0;
}

function firstScene(script, scene) {
  if (!scene) return 0;
  let first = scene - 1;
  while (script.scenes[first].start === undefined) first -= 1;
  return first;
}

function writeChapters(outDir, script, times, captures) {
  const chapters = script.scenes.map((scene, i) => ({
    scene: i + 1,
    caption: scene.caption,
    why: scene.why || '',
    case: scene.case || null,
    criterion: scene.criterion || '',
    start: times ? times[i * 2] : null,
    end: times ? times[i * 2 + 1] : null,
    expect: scene.expect,
    still: captures[i]?.still || null,
    boxes: captures[i]?.boxes || [],
  }));
  fs.writeFileSync(path.join(outDir, 'chapters.json'), `${JSON.stringify(chapters, null, 2)}\n`);
  fs.writeFileSync(path.join(outDir, 'story.json'), `${JSON.stringify(storyOf(script), null, 2)}\n`);
  return chapters;
}

process.exitCode = await main();
