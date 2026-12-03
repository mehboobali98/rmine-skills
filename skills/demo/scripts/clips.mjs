import { execFileSync } from 'node:child_process';

export const FPS = 30;
const MIN_JOIN = 0.1;
const ZOOM_SUPERSAMPLE = 3;
const ENCODE = ['-r', String(FPS), '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-an'];

const ffmpeg = (args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args.map(String)]);
const fixed = (seconds) => seconds.toFixed(3);

/**
 * A cross-fade length ffmpeg can place: at least 0.1 s and a whole number of frames. Shorter joins
 * made ffmpeg drop the rest of a scene without an error.
 * @param {number} seconds
 * @returns {number}
 */
export function snapJoin(seconds) {
  return Math.round(Math.max(seconds, MIN_JOIN) * FPS) / FPS;
}

/**
 * A clip's length from its frame count, which is what xfade offsets have to line up with.
 * @param {string} file
 * @returns {number}
 */
export function frameSeconds(file) {
  const frames = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-count_packets',
    '-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', file]).toString().trim();
  return Number(frames) / FPS;
}

/**
 * @param {string} png
 * @param {number} seconds
 * @param {string} out
 * @returns {string} out
 */
export function stillClip(png, seconds, out) {
  ffmpeg(['-framerate', FPS, '-loop', 1, '-i', png, '-frames:v', Math.round(seconds * FPS), '-vf', 'format=yuv420p', ...ENCODE, out]);
  return out;
}

/**
 * @param {string} raw the recorded take
 * @param {number} start seconds
 * @param {number} end seconds
 * @param {string} out
 * @returns {string} out
 */
export function footageClip(raw, start, end, out) {
  ffmpeg(['-ss', fixed(start), '-t', fixed(end - start), '-i', raw, '-vf', `fps=${FPS},format=yuv420p`, ...ENCODE, out]);
  return out;
}

/**
 * An eased camera move over a still between two windows of the stage, held still before and after.
 * The holds live inside the zoompan expression: tpad after zoompan does not pad.
 * @param {string} png
 * @param {{x: number, y: number, width: number}} from
 * @param {{x: number, y: number, width: number}} to
 * @param {{width: number, height: number}} viewport
 * @param {{seconds: number, padStart: number, padEnd: number}} timing
 * @param {string} out
 * @returns {string} out
 */
export function moveClip(png, from, to, viewport, { seconds, padStart, padEnd }, out) {
  const n = Math.round(seconds * FPS);
  const a = Math.round(padStart * FPS);
  const b = Math.round(padEnd * FPS);
  const s = ZOOM_SUPERSAMPLE;
  const { width: w, height: h } = viewport;
  const q = `clip((on-${a})/${n - 1},0,1)`;
  const p = `(${q})*(${q})*(3-2*(${q}))`;
  const lerp = (start, end) => `(${start}+(${end - start})*${p})`;
  const vf = `scale=${w * s}:${h * s}:flags=lanczos,`
    + `zoompan=z='${w}/${lerp(from.width, to.width)}':x='${lerp(from.x, to.x)}*${s}':y='${lerp(from.y, to.y)}*${s}'`
    + `:d=${n + a + b}:s=${w}x${h}:fps=${FPS},format=yuv420p`;
  ffmpeg(['-i', png, '-vf', vf, ...ENCODE, out]);
  return out;
}

/**
 * The stage clip padded to the frame, under a band PNG whose see-through hole shows the stage.
 * @param {string} bandPng
 * @param {string} stageClip
 * @param {{width: number, height: number, x: number, y: number}} frame
 * @param {string} out
 * @returns {string} out
 */
export function overlayBand(bandPng, stageClip, frame, out) {
  ffmpeg(['-loop', 1, '-i', bandPng, '-i', stageClip, '-filter_complex',
    `[1:v]pad=${frame.width}:${frame.height}:${frame.x}:${frame.y}:color=black[stage];`
    + `[stage][0:v]overlay=0:0:shortest=1,format=yuv420p`, ...ENCODE, out]);
  return out;
}

/**
 * Joins clips with cross-fades, each offset on the frame grid.
 * @param {string[]} clips
 * @param {number[]} joins seconds, one fewer than clips
 * @param {string} out
 * @returns {number} the joined length in seconds
 */
export function xfadeChain(clips, joins, out) {
  const lengths = clips.map(frameSeconds);
  const inputs = clips.flatMap((clip) => ['-i', clip]);
  const graph = clips.map((_, i) => `[${i}:v]fps=${FPS},settb=AVTB,format=yuv420p[v${i}]`);
  let last = 'v0';
  let total = lengths[0];
  for (let i = 1; i < clips.length; i += 1) {
    const join = snapJoin(joins[i - 1]);
    graph.push(`[${last}][v${i}]xfade=transition=fade:duration=${join.toFixed(4)}:offset=${(total - join - 0.001).toFixed(4)}[x${i}]`);
    total += lengths[i] - join;
    last = `x${i}`;
  }
  ffmpeg([...inputs, '-filter_complex', graph.join(';'), '-map', `[${last}]`, ...ENCODE, out]);
  return Math.round(total * 1000) / 1000;
}
