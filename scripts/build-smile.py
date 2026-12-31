"""Convert a green-screen clip starting in Muzhi's sleeping pose to silent VP9 Alpha."""

import argparse
import subprocess
import tempfile
from pathlib import Path

import cv2
import numpy as np


OUTPUT = Path(__file__).resolve().parents[1] / "assets/states/smile.webm"
WIDTH, HEIGHT = 1360, 1080
SLEEP_WIDTH, BOTTOM = 1080, 36


def key_frame(frame, number):
    blue, green, red = cv2.split(frame)
    neutral = cv2.max(blue, red)
    excess = cv2.subtract(green, neutral)
    border = np.concatenate((excess[0], excess[-1], excess[:, 0], excess[:, -1]))
    screen = float(np.median(border))
    if screen < 75:
        raise ValueError(f"第 {number} 帧未识别到纯绿背景，请使用均匀亮绿色背景的视频")

    # Estimate soft fur edges and retain only the largest connected silhouette.
    alpha = np.clip((screen * 0.9 - excess.astype(np.float32)) / (screen * 0.9 - 10), 0, 1)
    _, labels, stats, _ = cv2.connectedComponentsWithStats((alpha > 0.45).astype(np.uint8))
    if len(stats) < 2 or stats[1:, cv2.CC_STAT_AREA].max() < alpha.size * 0.01:
        raise ValueError(f"第 {number} 帧未检测到完整主体")
    main = 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])
    keep = cv2.dilate((labels == main).astype(np.uint8), np.ones((5, 5), np.uint8))
    matte = (255 * alpha * keep).astype(np.uint8)
    green = cv2.min(green, cv2.add(neutral, 2))
    return cv2.merge((blue, green, red, matte)), stats[main, :4]


def sleep_canvas():
    # Match the entire PNG box, including wispy alpha at the edges. A
    # thresholded silhouette is smaller and would enlarge the dog at rest.
    image = cv2.imread(str(OUTPUT.with_name("sleep.png")), cv2.IMREAD_UNCHANGED)
    if image is None or image.shape[-1] != 4:
        raise ValueError("无法读取透明睡姿图 sleep.png")
    height = round(SLEEP_WIDTH * image.shape[0] / image.shape[1])
    left = (WIDTH - SLEEP_WIDTH) // 2
    bottom = HEIGHT - BOTTOM
    canvas = np.zeros((HEIGHT, WIDTH, 4), np.uint8)
    canvas[bottom-height:bottom, left:left+SLEEP_WIDTH] = cv2.resize(
        image, (SLEEP_WIDTH, height), interpolation=cv2.INTER_AREA)
    return canvas


def settle(last, rest, steps):
    # Both poses are now in the same coordinate system. Only estimate
    # motion near the dog, not in the empty headroom above it.
    motion = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    y = min(cv2.boundingRect(f[:, :, 3])[1] for f in (last, rest))
    start, end = last[y:], rest[y:]
    a, b = (cv2.cvtColor(f, cv2.COLOR_BGRA2GRAY) for f in (start, end))
    forward = cv2.GaussianBlur(motion.calc(a, b, None).clip(-44, 44), (0, 0), 12)
    backward = cv2.GaussianBlur(motion.calc(b, a, None).clip(-44, 44), (0, 0), 12)
    grid = np.indices(a.shape, dtype=np.float32)[::-1].transpose(1, 2, 0)
    for i in range(1, steps):
        t = i / steps
        t = t * t * (3 - 2 * t)
        out = cv2.remap(start, grid - t * forward, None, cv2.INTER_LINEAR)
        back = cv2.remap(end, grid - (1 - t) * backward, None, cv2.INTER_LINEAR)
        frame = np.zeros_like(rest)
        frame[y:] = cv2.addWeighted(out, 1 - t, back, t, 0)
        yield frame
    yield rest


def jimeng_return(index, landing, opening):
    """Join the two moving shots before the chin comes to rest (zero-based)."""
    # The recorded descent ends with a curled tail, folded ear and open mouth.
    # The first 17 frames have matching paw placement and a closed jaw. Use
    # those in reverse for the last head tilt, not a dissolve after landing.
    target = opening[max(0, 109 - index)]
    if index >= 100:
        return target

    # Only the original Jimeng shot has these landmarks. The hindquarters
    # settle first, then the muzzle closes before it reaches the front legs.
    top = 420
    y, x = np.indices((HEIGHT - top, WIDTH), dtype=np.float32)

    def ease(t):
        t = np.clip(t, 0, 1)
        return t * t * (3 - 2 * t)

    delay = 3 * (1 - ease((x - 510) / 375))
    muzzle = ease((y + top - 820) / 60) * ease((x - 290) / 50) * ease((530 - x) / 75)
    t = ease((index - 92 - delay) / (5 - 2 * muzzle))[:, :, None]

    # Register the moving fur and silhouette in both directions. Invisible
    # pixels from the green screen must not influence the motion estimate.
    a, b = landing[top:], target[top:]

    def guide(frame):
        gray = cv2.cvtColor(frame, cv2.COLOR_BGRA2GRAY)
        return ((gray * 0.68 + 78) * (frame[:, :, 3] / 255)).astype(np.uint8)

    motion = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    grid = np.stack((x, y), axis=-1)
    left, right = guide(a), guide(b)

    def align(frame, start, end, weight):
        flow = motion.calc(start, end, None).clip(-100, 100)
        offset = cv2.GaussianBlur(flow, (0, 0), 8)
        return cv2.remap(frame, grid - weight * offset, None, cv2.INTER_LINEAR)

    first = align(a, left, right, t)
    second = align(b, right, left, 1 - t)
    # Interpolate in premultiplied alpha to avoid dark fringes around the tail.
    wa = (1 - t) * first[:, :, 3:]
    wb = t * second[:, :, 3:]
    result = np.zeros_like(landing)
    result[top:, :, :3] = (wa * first[:, :, :3] + wb * second[:, :, :3]) / np.maximum(wa + wb, 1)
    result[top:, :, 3:] = wa + wb
    return result


def encode(video, destination, jimeng):
    fps = video.get(cv2.CAP_PROP_FPS)
    if not np.isfinite(fps) or fps <= 0:
        raise ValueError("无法读取视频帧率")
    expected = int(video.get(cv2.CAP_PROP_FRAME_COUNT))
    if jimeng and expected != 121:
        raise ValueError("--jimeng 仅用于仓库内的 121 帧原片")
    opening = []
    command = [
        "ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgra",
        "-s", f"{WIDTH}x{HEIGHT}", "-r", str(fps), "-i", "-", "-an",
        "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-auto-alt-ref", "0",
        "-crf", "17", "-b:v", "0", "-row-mt", "1", "-threads", "6", "-speed", "3",
        "-metadata", "comment=AI-generated desktop pet animation", str(destination),
    ]
    rest = sleep_canvas()
    count = 0
    written = 0
    with subprocess.Popen(command, stdin=subprocess.PIPE) as encoder:
        while True:
            ok, frame = video.read()
            if not ok:
                break
            count += 1
            subject, (x, y, width, height) = key_frame(frame, count)
            if count == 1:
                # Lock the entire clip to the sleeping pose. Re-centering each
                # frame would make the paws slide when the dog stands up.
                scale = SLEEP_WIDTH / width
                dx = WIDTH / 2 - scale * (x + width / 2)
                dy = HEIGHT - BOTTOM - scale * (y + height)
                transform = np.array([[scale, 0, dx], [0, scale, dy]])

            if jimeng and count <= 6:
                continue
            if jimeng:
                # The wagging tail reaches the right camera edge.
                subject[:, -26:, 3] = subject[:, -26:, 3] * np.linspace(1, 0, 26)

            left, top, w, h = cv2.boundingRect(subject[:, :, 3])
            if (scale * left + dx < 0 or scale * top + dy < 0
                    or scale * (left + w) + dx > WIDTH or scale * (top + h) + dy > HEIGHT):
                raise ValueError(f"第 {count} 帧主体超出桌宠画布，请固定镜头并让牧之原地起身")
            canvas = cv2.warpAffine(subject, transform, (WIDTH, HEIGHT))
            # Ease out of the same still on click, before the head lifts.
            if written < 5:
                t = written / 5
                t = t * t * (3 - 2 * t)
                canvas = cv2.addWeighted(rest, 1 - t, canvas, t, 0)
            if jimeng:
                if written < 17:
                    opening.append(canvas)
                if written > 92:
                    canvas = jimeng_return(written, canvas, opening)
            encoder.stdin.write(canvas.tobytes())
            written += 1
        if jimeng and written:
            for _ in range(expected - written):
                encoder.stdin.write(rest.tobytes())
            written = expected
        elif written:
            for frame in settle(canvas, rest, 9):
                encoder.stdin.write(frame.tobytes())
                written += 1
            # Allow a settled interval before switching to the idle decoder.
            hold = max(1, int(np.ceil(fps * 0.42)))
            for _ in range(hold):
                encoder.stdin.write(rest.tobytes())
            written += hold
        encoder.stdin.close()
        if encoder.wait():
            raise RuntimeError("透明视频编码失败，请检查 FFmpeg 的 libvpx-vp9 支持")
    if not count or (expected > 0 and count < expected):
        raise ValueError(f"视频未完整解码，已读取 {count} 帧，预期 {expected} 帧")
    return written, fps


def build(source, output, jimeng):
    if not source.is_file():
        raise ValueError(f"找不到输入视频 {source}")
    if source.resolve() == output.resolve() or output.suffix.lower() != ".webm":
        raise ValueError("请将输出指定为与输入不同的 .webm 文件")
    output.parent.mkdir(parents=True, exist_ok=True)
    video = cv2.VideoCapture(str(source))
    try:
        if not video.isOpened():
            raise ValueError(f"无法打开 {source}")
        # Only replace the working clip after all frames have been encoded.
        with tempfile.TemporaryDirectory(dir=output.parent) as directory:
            temporary = Path(directory) / "smile.webm"
            count, fps = encode(video, temporary, jimeng)
            temporary.replace(output)
    finally:
        video.release()
    print(f"{output} · {count} 帧 · {fps:.2f} fps · {count / fps:.2f} 秒")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="以牧之趴睡开场的绿幕视频")
    parser.add_argument("output", nargs="?", type=Path, default=OUTPUT, help="默认写入 assets/states/smile.webm")
    parser.add_argument("--jimeng", action="store_true", help="仅用于仓库内的即梦原片，调整起止帧和尾尖")
    args = parser.parse_args()
    try:
        build(args.source, args.output, args.jimeng)
    except (OSError, ValueError, RuntimeError, cv2.error) as error:
        parser.error(str(error))
