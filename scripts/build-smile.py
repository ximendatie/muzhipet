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


def settle(last, first, steps):
    # Only bridge the small mismatch between two lying poses. Estimate
    # motion in both directions before blending so the muzzle stays sharp.
    motion = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    a, b = (cv2.cvtColor(f, cv2.COLOR_BGRA2GRAY) for f in (last, first))
    forward = cv2.GaussianBlur(motion.calc(a, b, None).clip(-32, 32), (0, 0), 9)
    backward = cv2.GaussianBlur(motion.calc(b, a, None).clip(-32, 32), (0, 0), 9)
    grid = np.indices(a.shape, dtype=np.float32)[::-1].transpose(1, 2, 0)
    for i in range(1, steps + 1):
        t = i / steps
        t = t * t * (3 - 2 * t)
        out = cv2.remap(last, grid - t * forward, None, cv2.INTER_LINEAR)
        back = cv2.remap(first, grid - (1 - t) * backward, None, cv2.INTER_LINEAR)
        yield cv2.addWeighted(out, 1 - t, back, t, 0)


def encode(video, destination, jimeng):
    fps = video.get(cv2.CAP_PROP_FPS)
    if not np.isfinite(fps) or fps <= 0:
        raise ValueError("无法读取视频帧率")
    expected = int(video.get(cv2.CAP_PROP_FRAME_COUNT))
    command = [
        "ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgra",
        "-s", f"{WIDTH}x{HEIGHT}", "-r", str(fps), "-i", "-", "-an",
        "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-auto-alt-ref", "0",
        "-crf", "17", "-b:v", "0", "-row-mt", "1", "-threads", "6", "-speed", "3",
        "-metadata", "comment=AI-generated desktop pet animation", str(destination),
    ]
    count = 0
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
                first = subject

            if jimeng:
                # Our 5s source opens on six near-identical frames. Reuse
                # their time for closing the eyes after lying down.
                if count <= 6:
                    continue
                # The wagging tail reaches the right camera edge.
                subject[:, -26:, 3] = subject[:, -26:, 3] * np.linspace(1, 0, 26)

            left, top, w, h = cv2.boundingRect(subject[:, :, 3])
            if (scale * left + dx < 0 or scale * top + dy < 0
                    or scale * (left + w) + dx > WIDTH or scale * (top + h) + dy > HEIGHT):
                raise ValueError(f"第 {count} 帧主体超出桌宠画布，请固定镜头并让牧之原地起身")
            canvas = cv2.warpAffine(subject, transform, (WIDTH, HEIGHT))
            encoder.stdin.write(canvas.tobytes())
        if jimeng and count > 6:
            for frame in settle(subject, first, 6):
                encoder.stdin.write(cv2.warpAffine(frame, transform, (WIDTH, HEIGHT)).tobytes())
        encoder.stdin.close()
        if encoder.wait():
            raise RuntimeError("透明视频编码失败，请检查 FFmpeg 的 libvpx-vp9 支持")
    if not count or (expected > 0 and count < expected):
        raise ValueError(f"视频未完整解码，已读取 {count} 帧，预期 {expected} 帧")
    return count, fps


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
