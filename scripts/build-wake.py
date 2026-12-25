"""Key the green-screen wake clip and encode a silent, transparent VP9 WebM."""

from pathlib import Path
import subprocess

import cv2
import numpy as np


def key_frame(frame):
    # Green excess estimates the amount of screen showing through fine fur.
    blue, green, red = cv2.split(frame.astype(np.float32))
    excess = green - np.maximum(red, blue)
    opacity = np.clip((180 - excess) / (180 - 10), 0, 1)

    # Only the dog is connected to its torso. Discard stray background marks
    # without eroding the soft matte along the silhouette.
    _, labels, stats, _ = cv2.connectedComponentsWithStats((opacity > 0.45).astype(np.uint8))
    if len(stats) < 2:
        raise ValueError("Missing subject in green-screen frame")
    main = 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])
    keep = cv2.dilate((labels == main).astype(np.uint8), np.ones((5, 5), np.uint8))
    opacity *= keep

    # Neutralize reflected green on the coat; keep brown and pink markings.
    green = np.minimum(green, np.maximum(blue, red) + 2)
    return cv2.merge((blue, green, red, opacity * 255)).astype(np.uint8)


def align_return(first, last):
    # The generated dog settles a few pixels to the right. Distribute that
    # registration correction over the final quarter second, preserving the
    # original timing and a single source frame for each pose.
    def gray(frame):
        return cv2.cvtColor(frame, cv2.COLOR_BGRA2GRAY)

    flow = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    offset = flow.calc(gray(first), gray(last[-1]), None)
    offset = cv2.GaussianBlur(offset, (0, 0), 18)
    grid = np.indices(first.shape[:2], dtype=np.float32)[::-1].transpose(1, 2, 0)
    for index, frame in enumerate(last, 1):
        t = index / len(last)
        yield cv2.remap(frame, grid + offset * (t * t * (3 - 2 * t)), None, cv2.INTER_LINEAR)


def build():
    assets = Path(__file__).resolve().parents[1] / "assets" / "states"
    source = assets / "wake-chroma.mp4"
    destination = assets / "wake.webm"
    video = cv2.VideoCapture(str(source))
    if not video.isOpened():
        raise ValueError(f"Cannot open {source}")
    # One fixed crop throughout, centered on the sleeping pose with space
    # for the ear tips. Source timestamps alternate between 33 and 50 ms.
    x, y, width, height = 24, 0, 1200, 566
    command = [
        "ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgra",
        "-s", f"{width}x{height}", "-r", "24", "-i", "-", "-an",
        "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-auto-alt-ref", "0",
        "-crf", "17", "-b:v", "0", "-row-mt", "1", "-threads", "6", "-speed", "3",
        "-metadata", "comment=AI-generated with Jimeng Seedance 1.0 Fast", str(destination),
    ]
    with subprocess.Popen(command, stdin=subprocess.PIPE) as encoder:
        tail = []
        for index in range(121):
            ok, frame = video.read()
            if not ok:
                raise ValueError(f"Missing source frame {index}")
            subject = key_frame(frame[y:y + height, x:x + width])
            if subject.shape[:2] != (height, width):
                raise ValueError("Crop outside input frame")
            if index == 0:
                first = subject
            if index < 115:
                encoder.stdin.write(subject.tobytes())
            else:
                tail.append(subject)
        for subject in align_return(first, tail):
            encoder.stdin.write(subject.tobytes())
        encoder.stdin.close()
        if encoder.wait():
            raise RuntimeError("VP9 encoding failed")
    video.release()


if __name__ == "__main__":
    build()
