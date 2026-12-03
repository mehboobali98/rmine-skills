import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  FPS, snapJoin, frameSeconds, stillClip, footageClip, moveClip, overlayBand, xfadeChain,
} from './clips.mjs';

let work;
const file = (name) => path.join(work, name);
const png = (name, size, colour) => {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=${colour}:size=${size}`, '-frames:v', '1', file(name)]);
  return file(name);
};
const pixel = (video, seconds, x, y) => [...execFileSync('ffmpeg', ['-v', 'error', '-ss', String(seconds), '-i', video, '-frames:v', '1',
  '-vf', `crop=2:2:${x}:${y},scale=1:1`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])];

before(() => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-clips-'));
});

test('snapJoin keeps joins at least 0.1 s and on the frame grid', () => {
  assert.equal(snapJoin(1 / 30), 0.1);
  assert.equal(snapJoin(0.25), Math.round(0.25 * FPS) / FPS);
  assert.equal(snapJoin(0.5), 0.5);
});

test('stillClip and moveClip last exactly their frames', () => {
  const still = png('still.png', '640x400', 'red');
  assert.equal(frameSeconds(stillClip(still, 2.5, file('still.mp4'))), 2.5);
  const view = { width: 640, height: 400 };
  const move = moveClip(still, { x: 0, y: 0, width: 640, height: 400 }, { x: 320, y: 200, width: 320, height: 200 }, view,
    { seconds: 0.8, padStart: 0.3, padEnd: 0.35 }, file('move.mp4'));
  assert.equal(frameSeconds(move), Math.round((0.8 + 0.3 + 0.35) * FPS) / FPS);
});

test('footageClip cuts the take between two times', () => {
  const raw = file('raw.webm');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x400:rate=25:duration=6', '-c:v', 'libvpx', '-b:v', '1M', raw]);
  assert.ok(Math.abs(frameSeconds(footageClip(raw, 1.5, 4, file('foot.mp4'))) - 2.5) < 0.05);
});

test('xfadeChain overlaps each join and returns the total', () => {
  const a = stillClip(png('a.png', '640x400', 'red'), 2, file('a.mp4'));
  const b = stillClip(png('b.png', '640x400', 'blue'), 3, file('b.mp4'));
  const c = stillClip(png('c.png', '640x400', 'green'), 1, file('c.mp4'));
  const total = xfadeChain([a, b, c], [0.5, 1 / 30], file('chain.mp4'));
  assert.ok(Math.abs(total - (2 + 3 + 1 - 0.5 - 0.1)) < 0.001, `total ${total}`);
  assert.ok(Math.abs(frameSeconds(file('chain.mp4')) - total) < 0.05);
  assert.ok(pixel(file('chain.mp4'), 3, 300, 200)[2] > 180, 'blue in the middle');
});

test('overlayBand lays the band over the stage, which shows through its hole', () => {
  const stage = stillClip(png('stage.png', '640x400', 'blue'), 1, file('stage.mp4'));
  const band = file('band.png');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=red@1:size=720x600,format=rgba', '-frames:v', '1',
    '-vf', "geq=r=255:g=0:b=0:a='if(between(X,40,679)*between(Y,40,439),0,255)'", band]);
  const out = overlayBand(band, stage, { width: 720, height: 600, x: 40, y: 40 }, file('framed.mp4'));
  assert.ok(pixel(out, 0.5, 300, 200)[2] > 180, 'stage shows through');
  assert.ok(pixel(out, 0.5, 300, 560)[0] > 180, 'band below the stage');
  assert.equal(frameSeconds(out), 1);
});
