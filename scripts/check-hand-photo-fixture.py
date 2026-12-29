"""Offline native model check, not a browser/device or live-gesture test.

Install matching official MediaPipe 0.10.35 in an isolated environment. Pass
the pinned .task and the public MediaPipe thumb_up.jpg fixture. Neither
photo nor model is downloaded by this script.
"""
import argparse
import hashlib
import time

import mediapipe as mp
import numpy as np
from mediapipe.tasks import python
from mediapipe.tasks.python import vision
from PIL import Image, ImageOps


def check_sha(path, expected):
    with open(path, "rb") as file:
        actual = hashlib.sha256(file.read()).hexdigest()
    if actual != expected:
        raise ValueError(f"Unexpected SHA-256 for {path}: {actual}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model")
    parser.add_argument("fixture")
    args = parser.parse_args()
    check_sha(args.model, "fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1")
    check_sha(args.fixture, "5d673c081ab13b8a1812269ff57047066f9c33c07db5f4178089e8cb3fdc0291")
    assert mp.__version__ == "0.10.35", "Native/browser model runtime version mismatch"
    original = Image.open(args.fixture).convert("RGB")

    def make_frame(w, h, mode):
        frame = Image.new("RGB", (w, h), "#777777")
        if mode == "empty":
            return frame
        width = w // 2 if mode == "pair" else w
        image = ImageOps.contain(original, (width, h))
        offset = ((width - image.width) // 2, (h - image.height) // 2)
        frame.paste(image, offset)
        if mode == "pair":
            frame.paste(ImageOps.mirror(image), (w - offset[0] - image.width, offset[1]))
        return frame

    for w, h in [(320, 240), (640, 480)]:
        options = vision.HandLandmarkerOptions(
            base_options=python.BaseOptions(model_asset_path=args.model),
            running_mode=vision.RunningMode.VIDEO,
            num_hands=2,
            min_hand_detection_confidence=0.55,
            min_hand_presence_confidence=0.55,
            min_tracking_confidence=0.5,
        )
        with vision.HandLandmarker.create_from_options(options) as detector:
            timestamp = 0
            for mode, count in [("single", 1), ("pair", 2), ("single", 1), ("empty", 0)]:
                image = mp.Image(
                    image_format=mp.ImageFormat.SRGB,
                    data=np.array(make_frame(w, h, mode)),
                )
                readings = []
                for _ in range(6):
                    timestamp += 65
                    before = time.monotonic()
                    result = detector.detect_for_video(image, timestamp)
                    readings.append(
                        (len(result.hand_landmarks), round((time.monotonic() - before) * 1000, 1))
                    )
                matches = sum(n == count for n, _ in readings)
                print(f"{w}x{h} {mode}: {matches}/6 expected count; (count, CPU ms)={readings}", flush=True)
                assert matches >= 5, "Local fixture did not reach expected hand count"


if __name__ == "__main__":
    main()
