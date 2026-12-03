#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { planEncode, ffmetadata, frameSize, formatTime } from './lib.mjs';
import { renderComment } from './comment.mjs';
import { buildTimeline, placeBeats, splitPoint, stepBand } from './storyboard.mjs';
import {
  resolveTheme, imageOf, pageHtml, changeHtml, casesHtml, closingHtml, heldHtml, shotHtml, renderStill, fontCssLoads,
  IllegibleError,
} from './screens.mjs';
import {
  FPS, snapJoin, frameSeconds, stillClip, footageClip, moveClip, overlayBand, xfadeChain,
} from './clips.mjs';

const MB = 1024 * 1024;
const CRF = 28;
const RETRY_FACTOR = 0.85;
const TILE_WIDTH = 640;
const TEXT_FORMATS = ['textile', 'markdown'];

function parseArgs(argv) {
  const [outDir, ...rest] = argv;
  const opts = { outDir, dirty: false, parts: 1 };
  for (let i = 0; i < rest.length; i += 1) {
    const key = rest[i].replace(/^--/, '');
    if (key === 'dirty') opts.dirty = true;
    else opts[key.replace(/-(\w)/g, (_, c) => c.toUpperCase())] = rest[++i];
  }
  opts.limitBytes = Number(opts.limitMb) * MB;
  opts.parts = Number(opts.parts);
  return opts;
}

const ffmpeg = (args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

function sizeOf(file) {
  const [width, height] = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file])
    .toString().trim().split(',').map(Number);
  return { width, height };
}

function encode(input, out, rate, meta) {
  const quality = rate
    ? ['-b:v', `${rate}k`, '-maxrate', `${rate}k`, '-bufsize', `${rate * 2}k`]
    : ['-crf', String(CRF)];
  ffmpeg(['-i', input, '-i', meta, '-map', '0:v', '-map_chapters', '1',
    '-c:v', 'libx264', '-preset', 'medium', ...quality,
    '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', out]);
  return fs.statSync(out).size;
}

function encodeToFit(input, out, durationSec, opts, meta) {
  if (encode(input, out, null, meta) <= opts.limitBytes) return null;
  const plan = planEncode({ durationSec, limitBytes: opts.limitBytes });
  if (plan.tooBig) {
    fs.rmSync(out, { force: true });
    return `${Math.round(durationSec)} s of video needs at least ${plan.neededKbps} kbps to stay readable, which does not fit ${opts.limitMb} MB.`;
  }
  for (const rate of [plan.bitrateKbps, Math.floor(plan.bitrateKbps * RETRY_FACTOR)]) {
    if (encode(input, out, rate, meta) <= opts.limitBytes) {
      process.stdout.write(`Re-encoded at ${rate} kbps to fit ${opts.limitMb} MB\n`);
      return null;
    }
  }
  fs.rmSync(out, { force: true });
  return `Even at ${Math.floor(plan.bitrateKbps * RETRY_FACTOR)} kbps the video is over ${opts.limitMb} MB.`;
}

function tile(files, out, workDir) {
  const first = sizeOf(files[0]);
  const height = Math.round((TILE_WIDTH * first.height) / first.width);
  const tiles = files.map((file, i) => {
    const tileFile = path.join(workDir, `tile-${String(i).padStart(3, '0')}.png`);
    ffmpeg(['-i', file, '-vf', `scale=${TILE_WIDTH}:${height}:force_original_aspect_ratio=decrease,`
      + `pad=${TILE_WIDTH}:${height}:(ow-iw)/2:(oh-ih)/2:color=white`, tileFile]);
    return tileFile;
  });
  const cols = Math.min(3, files.length);
  ffmpeg(['-i', path.join(workDir, 'tile-%03d.png'), '-vf', `tile=${cols}x${Math.ceil(files.length / cols)}:padding=8:color=white`,
    '-frames:v', '1', out]);
  tiles.forEach((file) => fs.rmSync(file));
}

/**
 * Renders frames and zoom shots into .render/ and builds clips in .clips/. Every rendered screen
 * and shot is kept for screens.png, every step's still under its band for sheet.png.
 */
function makeStudio({ page, theme, story, outDir }, viewport, chapters, { cells }) {
  const renderDir = path.join(outDir, '.render');
  const clipDir = path.join(outDir, '.clips');
  fs.mkdirSync(renderDir, { recursive: true });
  fs.mkdirSync(clipDir, { recursive: true });
  const cellFiles = cells
    ? [story.change?.before.cell, story.change?.now.cell, ...(story.cases?.rows || []).map((row) => row.cell)].filter(Boolean)
    : [];
  const images = Object.fromEntries(cellFiles.map((file) => [file, imageOf(path.join(outDir, file))]));
  const stillFile = (scene) => path.join(outDir, chapters.find((c) => c.scene === scene).still);
  const stillUris = new Map();
  const stillUri = (scene) => {
    if (!stillUris.has(scene)) stillUris.set(scene, imageOf(stillFile(scene)).uri);
    return stillUris.get(scene);
  };
  const screens = [];
  const sheet = [];
  const frame = async (name, stage, band, groups) => {
    const file = path.join(renderDir, `${name}.png`);
    await renderStill(page, pageHtml({ theme, viewport, stage, band, groups, issue: story.issue }), file, frameSize(viewport));
    return file;
  };
  return {
    images, screens, sheet, renderDir, clipDir, stillFile, stillUri, frame,
    clip: (name) => path.join(clipDir, name),
    async screen(name, stage, band, groups) {
      const file = await frame(name, stage, band, groups);
      screens.push(file);
      return file;
    },
    async shot(name, shot, scene) {
      const file = path.join(renderDir, `${name}.png`);
      await renderStill(page, shotHtml({ theme, viewport, still: stillUri(scene), shot }), file, viewport);
      screens.push(file);
      return file;
    },
    clean() {
      fs.rmSync(renderDir, { recursive: true, force: true });
      fs.rmSync(clipDir, { recursive: true, force: true });
    },
  };
}

async function sceneClip(studio, ctx, timeline, beat, name) {
  const { raw, viewport } = ctx;
  const pieces = [];
  for (const [k, part] of beat.parts.entries()) {
    const out = studio.clip(`${name}-${k}.mp4`);
    if (part.kind === 'footage') pieces.push(footageClip(raw, part.start, part.end, out));
    else if (part.kind === 'move') pieces.push(moveClip(studio.stillFile(beat.scene), part.from, part.to, viewport, part, out));
    else pieces.push(stillClip(await studio.shot(`${name}-shot-${part.shot}`, beat.shots[part.shot], beat.scene), part.seconds, out));
  }
  let stage = pieces[0];
  if (pieces.length > 1) {
    stage = studio.clip(`${name}-stage.mp4`);
    xfadeChain(pieces, beat.joins, stage);
  }
  studio.sheet.push(await studio.frame(`${name}-sheet`, heldHtml({ still: studio.stillUri(beat.scene) }), beat.band, timeline.groups));
  const band = await studio.frame(`${name}-band`, null, beat.band, timeline.groups);
  return overlayBand(band, stage, frameSize(viewport), studio.clip(`${name}.mp4`));
}

async function beatClip(studio, ctx, timeline, beat, name) {
  if (beat.kind === 'scene') return sceneClip(studio, ctx, timeline, beat, name);
  const { story } = ctx;
  let png;
  if (beat.kind === 'held') {
    png = await studio.frame(name, heldHtml({ still: studio.stillUri(beat.scene) }), beat.band, timeline.groups);
  } else if (beat.screen === 'blank') {
    png = await studio.frame(name, '', beat.band, timeline.groups);
  } else {
    const stage = beat.screen === 'change'
      ? changeHtml({ story, showNow: beat.showNow, images: studio.images })
      : casesHtml({ story, page: beat.page, images: studio.images });
    png = await studio.screen(name, stage, beat.band, timeline.groups);
  }
  return stillClip(png, beat.seconds, studio.clip(`${name}.mp4`));
}

async function assemblePart(studio, ctx, group, p, total) {
  const { opts, story, viewport, chapters } = ctx;
  const part = total > 1 ? p + 1 : undefined;
  const timeline = buildTimeline({
    chapters: group, story, viewport, steps: chapters.length, opening: p === 0, closing: p === total - 1,
  });
  const clips = [];
  for (const [b, beat] of timeline.beats.entries()) {
    clips.push(beat.screen === 'closing' ? null : await beatClip(studio, ctx, timeline, beat, `p${p + 1}-${String(b).padStart(2, '0')}`));
  }
  const joins = timeline.joins.map(snapJoin);
  const lengths = clips.map((clip, b) => (clip ? frameSeconds(clip) : Math.round(timeline.beats[b].seconds * FPS) / FPS));
  const { starts } = placeBeats(lengths, joins);
  const marks = timeline.beats.flatMap((beat, b) => (beat.chapter ? [{
    title: beat.chapter, start: starts[b], ...(beat.kind === 'scene' ? { scene: beat.scene } : {}), ...(part ? { part } : {}),
  }] : []));

  const closing = timeline.beats.findIndex((beat) => beat.screen === 'closing');
  if (closing >= 0) {
    const lastStep = marks.filter((m) => m.scene !== undefined).pop();
    const example = lastStep ? { time: formatTime(lastStep.start), step: lastStep.scene } : null;
    const beat = timeline.beats[closing];
    const png = await studio.screen(`p${p + 1}-closing`, closingHtml({ story, example }), beat.band, timeline.groups);
    clips[closing] = stillClip(png, beat.seconds, studio.clip(`p${p + 1}-closing.mp4`));
  }

  const joined = studio.clip(`all-${p + 1}.mp4`);
  const length = xfadeChain(clips, joins, joined);
  marks.forEach((mark, i) => { mark.end = i + 1 < marks.length ? marks[i + 1].start : length; });
  const meta = studio.clip(`chapters-${p + 1}.txt`);
  fs.writeFileSync(meta, ffmetadata(marks.map((m) => ({ start: m.start, end: m.end, caption: m.title }))));
  const file = path.join(opts.outDir, total > 1 ? `demo-${p + 1}.mp4` : 'demo.mp4');
  const problem = encodeToFit(joined, file, length, opts, meta);
  return { file, marks, problem };
}

async function assembleVideo(ctx) {
  const { opts, chapters } = ctx;
  for (const name of fs.readdirSync(opts.outDir)) {
    if (/^demo(-\d+)?\.mp4$/.test(name)) fs.rmSync(path.join(opts.outDir, name));
  }
  const raw = path.join(opts.outDir, 'raw.webm');
  const video = { ...ctx, raw, viewport: sizeOf(raw) };
  const studio = makeStudio(ctx, video.viewport, chapters, { cells: true });
  try {
    const cut = opts.parts === 2 ? splitPoint(chapters) : chapters.length;
    const groups = opts.parts === 2 ? [chapters.slice(0, cut), chapters.slice(cut)] : [chapters];
    const files = [];
    const marks = [];
    for (const [p, group] of groups.entries()) {
      const result = await assemblePart(studio, video, group, p, groups.length);
      if (result.problem) {
        files.forEach((file) => fs.rmSync(file, { force: true }));
        return { problem: `${result.problem} Use screenshots instead, or --parts 2.` };
      }
      files.push(result.file);
      marks.push(...result.marks);
    }
    tile(studio.sheet, path.join(opts.outDir, 'sheet.png'), studio.renderDir);
    tile(studio.screens.length ? studio.screens : studio.sheet, path.join(opts.outDir, 'screens.png'), studio.renderDir);
    fs.writeFileSync(path.join(opts.outDir, 'demo-chapters.json'), `${JSON.stringify(marks, null, 2)}\n`);
    return { files, chapters: marks };
  } finally {
    studio.clean();
  }
}

async function assembleScreenshots(ctx) {
  const { opts, story, chapters } = ctx;
  const shot = (c) => path.join(opts.outDir, `scene-${String(c.scene).padStart(2, '0')}.png`);
  const viewport = sizeOf(shot(chapters[0]));
  const studio = makeStudio(ctx, viewport, chapters, { cells: false });
  const size = frameSize(viewport);
  const groups = [{ name: 'Demo', count: chapters.length }];
  try {
    const files = [];
    for (const c of chapters) {
      const band = await studio.frame(`band-${c.scene}`, null, stepBand({ chapter: c, story, steps: chapters.length, group: 0 }), groups);
      const framed = path.join(opts.outDir, `demo-${String(c.scene).padStart(2, '0')}.png`);
      ffmpeg(['-i', shot(c), '-i', band, '-filter_complex', `[0]pad=${size.width}:${size.height}:${size.x}:${size.y}[p];[p][1]overlay=0:0`, framed]);
      files.push(framed);
    }
    const big = files.filter((file) => fs.statSync(file).size > opts.limitBytes);
    if (big.length) return { problem: `Over ${opts.limitMb} MB: ${big.join(', ')}` };
    return { files, chapters: chapters.map((c) => ({ start: null, title: c.caption, scene: c.scene })) };
  } finally {
    studio.clean();
  }
}

function settingsOf(stateDir) {
  const settings = stateDir ? readJson(path.join(stateDir, 'settings.json')) : {};
  const { theme, errors } = resolveTheme(settings.theme);
  const format = settings.text_format || 'textile';
  if (!TEXT_FORMATS.includes(format)) errors.push('text_format must be textile or markdown');
  return { theme, format, errors };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.outDir || !opts.subject || !opts.branch || !opts.sha || !(opts.limitBytes > 0) || ![1, 2].includes(opts.parts)) {
    process.stderr.write('usage: assemble.mjs <out-dir> --subject <s> --branch <b> --sha <sha> [--dirty] --limit-mb <n> [--parts 2] [--state <dir>]\n');
    return 2;
  }
  const chapters = readJson(path.join(opts.outDir, 'chapters.json'));
  const storyFile = path.join(opts.outDir, 'story.json');
  if (!fs.existsSync(storyFile)) {
    process.stderr.write(`No story.json in ${opts.outDir}. Record again with this version of run.mjs.\n`);
    return 2;
  }
  const { theme, format, errors } = settingsOf(opts.state);
  if (errors.length) {
    process.stderr.write(`The settings are not valid:\n${errors.map((e) => `- ${e}`).join('\n')}\n`);
    return 2;
  }
  const screenshots = chapters[0].start === null;
  if (!screenshots && opts.parts === 2 && chapters.length < 2) {
    process.stderr.write('Splitting needs at least two scenes.\n');
    return 2;
  }
  const story = readJson(storyFile);
  if (theme.font_css && !await fontCssLoads(theme.font_css)) {
    process.stderr.write(`theme.font_css did not load in 5 s; using the fallback font.\n`);
    theme.font_css = '';
  }
  const browser = await chromium.launch();
  let result;
  try {
    const ctx = { opts, story, theme, chapters, outDir: opts.outDir, page: await browser.newPage() };
    result = screenshots ? await assembleScreenshots(ctx) : await assembleVideo(ctx);
  } catch (err) {
    if (!(err instanceof IllegibleError)) throw err;
    process.stderr.write(`${err.message}\nShorten it in chapters.json or story.json, then assemble again.\n`);
    return 2;
  } finally {
    await browser.close();
  }
  if (result.problem) {
    process.stderr.write(`${result.problem}\n`);
    return 5;
  }
  const comment = path.join(opts.outDir, 'comment.txt');
  fs.writeFileSync(comment, renderComment({
    subject: opts.subject, branch: opts.branch, sha: opts.sha, dirty: opts.dirty, chapters: result.chapters, story, format,
  }));
  process.stdout.write(`comment: ${comment}\n${result.files.map((f) => `attach: ${f}`).join('\n')}\n`);
  return 0;
}

process.exitCode = await main();
