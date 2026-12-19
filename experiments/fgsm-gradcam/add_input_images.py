"""Add the input images to ReGap results exported before results carried them.

The committed results in results/regap/ hold a Grad-CAM overlay for each logged
sample, not the input itself. This script rebuilds the clean and FGSM inputs the
way `fgsm_gradcam.py evaluate` does (same checkpoint, subset and batches),
checks that every logged predicted label and confidence comes out the same, and
stores both inputs as 32x32 PNG data URLs under original.image and
perturbed.image. Nothing else in the files changes.

    python add_input_images.py --checkpoint results/resnet18_cifar10.pt \\
        results/regap/*.json ../../apps/web/public/case-study/regap-demo-workspace.json

New runs of fgsm_gradcam.py write the images themselves.
"""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

import numpy as np
import torch

from fgsm_gradcam import (
    CLASSES,
    build_model,
    ensure_cifar10,
    load_split,
    perturb_all,
    seed_everything,
    stratified_indices,
    to_data_url,
)

SAMPLE_ID = re.compile(r"CIFAR-10 test #(\d+)")
# Logged confidences are rounded to 4 decimals.
CONFIDENCE_TOLERANCE = 1e-3


def results_in(data) -> list[dict]:
    """Results of a results file (a list) or of a workspace export."""
    if isinstance(data, list):
        return data
    return [result for experiment in data.get("experiments", []) for result in experiment.get("results", [])]


def with_image(outcome: dict, image: str) -> dict:
    """The outcome with `image` placed before `heatmap`, so the files read in order."""
    out = {key: value for key, value in outcome.items() if key not in ("image", "heatmap")}
    out["image"] = image
    if "heatmap" in outcome:
        out["heatmap"] = outcome["heatmap"]
    return out


def predict(model, x: torch.Tensor, batch=100) -> tuple[np.ndarray, np.ndarray]:
    """Predicted class and its probability, in the batches evaluate uses."""
    preds, confs = [], []
    with torch.no_grad():
        for start in range(0, len(x), batch):
            prob = model(x[start : start + batch]).softmax(1)
            preds.append(prob.argmax(1).numpy())
            confs.append(prob.max(1).values.numpy())
    return np.concatenate(preds), np.concatenate(confs)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("files", nargs="+", type=Path)
    parser.add_argument("--checkpoint", required=True)
    parser.add_argument("--data-dir", default="./data")
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--per-class", type=int, default=100)
    args = parser.parse_args()

    # The same model, subset and batches as evaluate, so FGSM sees the same gradients.
    seed_everything(args.seed)
    model = build_model()
    model.load_state_dict(torch.load(args.checkpoint, map_location="cpu"))
    model.eval()
    for param in model.parameters():
        param.requires_grad_(False)
    x_all, y_all = load_split(ensure_cifar10(Path(args.data_dir)), train=False)
    idx = stratified_indices(y_all, args.per_class, args.seed)
    position = {int(cifar_index): i for i, cifar_index in enumerate(idx)}
    x = torch.from_numpy(x_all[idx])
    y = torch.from_numpy(y_all[idx])
    clean = predict(model, x)
    attacked: dict[int, tuple[torch.Tensor, tuple[np.ndarray, np.ndarray]]] = {}

    worst = 0.0
    for path in args.files:
        raw = path.read_text(encoding="utf-8")
        data = json.loads(raw)
        count = 0
        for result in results_in(data):
            match = SAMPLE_ID.fullmatch(result["sampleId"])
            if not match or result["attack"] != "FGSM":
                continue
            i = position.get(int(match.group(1)))
            if i is None:
                raise SystemExit(f"{path}: {result['sampleId']} is not in the evaluated subset")
            if CLASSES[int(y[i])] != result["trueLabel"]:
                raise SystemExit(f"{path}: {result['id']} has true label {result['trueLabel']}, "
                                 f"CIFAR-10 says {CLASSES[int(y[i])]}")
            level = round(result["epsilon"] * 255)
            if level not in attacked:
                x_adv = perturb_all(model, x, y, level / 255, torch.device("cpu"), "fgsm", None)
                attacked[level] = (x_adv, predict(model, x_adv))
            x_adv, perturbed = attacked[level]
            for side, (preds, confs) in (("original", clean), ("perturbed", perturbed)):
                logged = result[side]
                label = CLASSES[int(preds[i])]
                if logged["predictedLabel"] != label:
                    raise SystemExit(f"{path}: {result['id']} {side} predicted {label}, "
                                     f"logged {logged['predictedLabel']}")
                gap = abs(logged["confidence"] - float(confs[i]))
                worst = max(worst, gap)
                if gap > CONFIDENCE_TOLERANCE:
                    raise SystemExit(f"{path}: {result['id']} {side} confidence {confs[i]:.4f}, "
                                     f"logged {logged['confidence']}")
            result["original"] = with_image(result["original"], to_data_url(x[i].numpy().transpose(1, 2, 0), 32))
            result["perturbed"] = with_image(
                result["perturbed"], to_data_url(x_adv[i].numpy().transpose(1, 2, 0), 32)
            )
            count += 1
        # Keep each file's own formatting so the diff shows only the new images.
        text = json.dumps(data, indent=1, ensure_ascii=raw.isascii())
        path.write_text(text + ("\n" if raw.endswith("\n") else ""), encoding="utf-8")
        print(f"{path}: added images to {count} results")
    print(f"Largest confidence difference from the logs: {worst:.1e}")


if __name__ == "__main__":
    main()
