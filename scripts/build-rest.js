// Offline video edit. Keep Muzhi's sleeping face, paws and tail still and take
// the rib and ear movement directly from the original transparent wake clip.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const assets = path.resolve(__dirname, '../assets/states');
const temp = fs.mkdtempSync(path.join(assets, '.rest-'));
const width = 1194;
const height = 566;
const stride = width * 4;
const frameSize = stride * height;
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { cwd: assets });
const raw = ['-f', 'rawvideo', '-pix_fmt', 'rgba'];
const ease = value => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};

function encode(name, fps, top, frames) {
  const file = path.join(temp, 'output.rgba');
  const out = fs.openSync(file, 'w');
  try {
    for (const frame of frames) fs.writeFileSync(out, frame.subarray(top * stride));
  } finally {
    fs.closeSync(out);
  }
  // Use the same horizontal grid as smile.webm (1080px dog, 140px
  // margins) and exactly 36px below the paws. Trim unused headroom.
  // Pad in RGBA. In 4:2:0 FFmpeg rounds odd offsets down to even values,
  // shifting the entire sleeping dog up and left by one pixel.
  const canvas = top ? 'scale=1138:410:flags=lanczos,format=rgba,pad=1360:540:111:99'
    : 'scale=1138:540:flags=lanczos,format=rgba,pad=1360:600:111:29';
  ffmpeg(...raw, '-s', width + 'x' + (height - top), '-r', String(fps), '-i', file,
    '-vf', 'format=rgba,' + canvas + ':color=black@0,setsar=1',
    '-an', '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0',
    '-crf', '17', '-b:v', '0', '-row-mt', '1', '-threads', '6', '-speed', '3',
    '-metadata', 'comment=Muzhi, edited from the Seedance wake clip', path.join(temp, name));
}

function blend(out, source, amount, left, right, bottom, feather) {
  if (!amount) return;
  for (let y = 0; y < bottom; y++) {
    const weight = feather ? amount * ease((bottom - y) / feather) : amount;
    for (let x = left; x < right; x++) {
      const t = feather ? weight * ease(Math.min(x - left, right - x) / feather) : weight;
      const i = y * stride + x * 4;
      // Mix premultiplied colors so RGB behind transparent fur never bleeds in.
      const a = (1 - t) * out[i + 3];
      const b = t * source[i + 3];
      if (a + b > 0) {
        for (let c = i; c < i + 3; c++) out[c] = Math.round((a * out[c] + b * source[c]) / (a + b));
      }
      out[i + 3] = Math.round(a + b);
    }
  }
}

function* breathing(rest, read) {
  const cycle = Array.from({ length: 35 }, (_, i) => read(i));
  // Vary the pauses between breaths. Only the third cycle has an ear flick.
  for (const [index, length] of [38, 42, 36, 40].entries()) {
    for (let i = 0; i < length; i++) {
      const frame = Buffer.from(rest);
      const t = ease(i / 5) * ease((34 - i) / 8);
      if (t) blend(frame, cycle[i], t, 360, 1020, 464, 106);
      if (index === 2 && i >= 9 && i <= 18) {
        const ear = [1, 3, 5, 7, 9, 10, 9, 7, 5, 3][i - 9];
        blend(frame, cycle[ear], ease(ear / 4), 134, 394, 318, 38);
      }
      yield frame;
    }
  }
}

function* lookUp(rest, read) {
  // Finish lowering the head before closing the eyes. Only use the ear
  // from the opening shot: using the full frame would reopen both eyes.
  for (let i = 0; i <= 120; i++) {
    if (i > 13 && i < 31) continue;
    const frame = read(i);
    if (i < 4) blend(frame, rest, 1 - ease(i / 4), 0, width, height);
    if (i >= 119) blend(frame, read(127 - i), (i - 118) / 2, 150, 385, 310, 36);
    yield frame;
  }
  for (let i = 6; i > 0; i--) {
    const frame = read(120);
    blend(frame, rest, 1 - ease(i / 7), 0, width, height);
    blend(frame, read(i), ease(i / 4), 150, 385, 310, 36);
    yield frame;
  }
  for (let i = 0; i < 7; i++) yield rest;
}

try {
  // The source's 1134px sleep pose is centered at x=603, baseline y=561.
  const input = path.join(temp, 'wake.rgba');
  // Match the darker, cooler coat in wake.webm to the sleep reference.
  ffmpeg('-c:v', 'libvpx-vp9', '-i', 'wake.webm', '-vf',
    'crop=1194:566:6:0,format=rgba,lutrgb=r=val+9:g=val+10:b=val+6', ...raw, input);
  if (fs.statSync(input).size !== 121 * frameSize) throw new Error('Expected the original 121-frame wake.webm');
  const still = path.join(temp, 'sleep.rgba');
  ffmpeg('-i', 'sleep.png', '-vf', 'scale=1134:396:flags=lanczos,pad=1194:566:30:165:color=black@0', ...raw, still);
  const rest = fs.readFileSync(still);
  const fd = fs.openSync(input, 'r');
  function read(index) {
    const buffer = Buffer.alloc(frameSize);
    if (fs.readSync(fd, buffer, 0, frameSize, index * frameSize) !== frameSize) {
      throw new Error('Incomplete video frame');
    }
    return buffer;
  }
  try {
    encode('breathe.webm', 12, 136, breathing(rest, read));
    encode('look.webm', 24, 0, lookUp(rest, read));
  } finally {
    fs.closeSync(fd);
  }
  for (const file of ['breathe.webm', 'look.webm']) fs.renameSync(path.join(temp, file), path.join(assets, file));
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
