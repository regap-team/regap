#!/usr/bin/env python3
"""FGSM vs. Grad-CAM stability on CIFAR-10 with a ResNet-18.

Research question: can small, near-imperceptible FGSM perturbations change a
ResNet-18's prediction while its Grad-CAM heatmap stays close to the heatmap of
the clean image (i.e. still looks plausible)?

Stages (all deterministic for a fixed --seed):
  1. train     Train a CIFAR-style ResNet-18 (3x3 stem, no max-pool) on CIFAR-10.
  2. evaluate  On a class-stratified test subset, run FGSM and a random-sign noise
               control at several L-inf budgets, compute Grad-CAM for the clean
               and perturbed inputs, and measure accuracy, flip rate and
               heatmap similarity (SSIM, Pearson r, top-20% IoU).
  3. export    Write metrics (JSON/CSV/Markdown), figures, and ReGap-importable
               result files.

Usage:
  python fgsm_gradcam.py all --data-dir ./data --out-dir ./results
  python fgsm_gradcam.py train --epochs 15
  python fgsm_gradcam.py evaluate --checkpoint results/resnet18_cifar10.pt

Pixel values are kept in [0, 1]; normalization is the model's first layer, so
epsilon is a true L-inf budget in pixel units (8/255 ~= 0.0314).
"""

from __future__ import annotations

import argparse
import base64
import csv
import hashlib
import io
import json
import math
import os
import pickle
import platform
import random
import shlex
import subprocess
import sys
import tarfile
import time
import urllib.request
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
import torchvision
from PIL import Image
from skimage.metrics import structural_similarity

CLASSES = [
    "airplane",
    "automobile",
    "bird",
    "cat",
    "deer",
    "dog",
    "frog",
    "horse",
    "ship",
    "truck",
]
CIFAR_MEAN = (0.4914, 0.4822, 0.4465)
CIFAR_STD = (0.2470, 0.2435, 0.2616)
CIFAR_MD5 = "c58f30108f718f92721af3b95e74349a"
# Official source first; the Keras GCS mirror serves the identical archive (same MD5).
CIFAR_URLS = [
    "https://www.cs.toronto.edu/~kriz/cifar-10-python.tar.gz",
    "https://storage.googleapis.com/tensorflow/tf-keras-datasets/cifar-10-python.tar.gz",
]
DEFAULT_EPSILONS = ["1/255", "2/255", "4/255", "8/255"]
TOPK_FRACTION = 0.2


# --------------------------------------------------------------------------- utils


def seed_everything(seed: int) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    torch.cuda.manual_seed_all(seed)
    os.environ["PYTHONHASHSEED"] = str(seed)
    torch.backends.cudnn.benchmark = False
    torch.backends.cudnn.deterministic = True
    torch.use_deterministic_algorithms(True, warn_only=True)


def parse_eps(text: str) -> float:
    text = text.strip()
    if "/" in text:
        num, den = text.split("/")
        return float(num) / float(den)
    value = float(text)
    return value / 255.0 if value > 1 else value


def eps_label(eps: float) -> str:
    return f"{eps * 255:g}/255"


def pick_device(name: str) -> torch.device:
    if name != "auto":
        return torch.device(name)
    if torch.cuda.is_available():
        return torch.device("cuda")
    if getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
        return torch.device("mps")
    return torch.device("cpu")


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")


def code_commit() -> str | None:
    """The git commit this script ran from, marked "-dirty" if the script had local edits."""
    here = Path(__file__).resolve().parent
    try:
        commit = subprocess.run(
            ["git", "rev-parse", "HEAD"], cwd=here, capture_output=True, text=True, check=True, timeout=10
        ).stdout.strip()
        edited = subprocess.run(
            ["git", "diff", "--quiet", "HEAD", "--", Path(__file__).name], cwd=here, timeout=10
        ).returncode != 0
    except (OSError, subprocess.SubprocessError):
        return None
    return f"{commit}-dirty" if commit and edited else commit or None


def run_command() -> str:
    return " ".join(["python", Path(sys.argv[0]).name, *map(shlex.quote, sys.argv[1:])])


def hardware(device: torch.device) -> str:
    if device.type == "cuda":
        return f"GPU: {torch.cuda.get_device_name(device)}"
    cpu = platform.processor() or platform.machine()
    cores = f"{os.cpu_count()} logical cores, {torch.get_num_threads()} torch threads"
    if device.type == "mps":
        return f"Apple GPU (MPS) on {cpu}, {cores}"
    return f"CPU: {cpu}, {cores}"


# ---------------------------------------------------------------------------- data


def md5sum(path: Path) -> str:
    digest = hashlib.md5()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def ensure_cifar10(data_dir: Path) -> Path:
    """Download (if needed), verify and extract CIFAR-10. Returns the batches dir."""
    data_dir.mkdir(parents=True, exist_ok=True)
    batches = data_dir / "cifar-10-batches-py"
    if (batches / "test_batch").exists():
        return batches
    archive = data_dir / "cifar-10-python.tar.gz"
    if not archive.exists() or md5sum(archive) != CIFAR_MD5:
        last_error: Exception | None = None
        for url in CIFAR_URLS:
            try:
                print(f"Downloading CIFAR-10 from {url}")
                urllib.request.urlretrieve(url, archive)
                if md5sum(archive) == CIFAR_MD5:
                    break
                last_error = RuntimeError(f"MD5 mismatch for {url}")
            except Exception as error:  # noqa: BLE001 - try the next mirror
                last_error = error
        else:
            raise RuntimeError(f"Could not download CIFAR-10: {last_error}")
    with tarfile.open(archive, "r:gz") as tar:
        tar.extractall(data_dir, filter="data")
    return batches


def load_split(batches: Path, train: bool) -> tuple[np.ndarray, np.ndarray]:
    names = [f"data_batch_{i}" for i in range(1, 6)] if train else ["test_batch"]
    xs, ys = [], []
    for name in names:
        with (batches / name).open("rb") as handle:
            entry = pickle.load(handle, encoding="latin1")
        xs.append(entry["data"].reshape(-1, 3, 32, 32))
        ys.extend(entry["labels"])
    x = np.concatenate(xs).astype(np.float32) / 255.0
    return x, np.asarray(ys, dtype=np.int64)


def stratified_indices(labels: np.ndarray, per_class: int, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    chosen = []
    for cls in range(len(CLASSES)):
        pool = np.flatnonzero(labels == cls)
        chosen.append(np.sort(rng.choice(pool, size=min(per_class, len(pool)), replace=False)))
    return np.concatenate(chosen)


# --------------------------------------------------------------------------- model


class Normalize(nn.Module):
    def __init__(self) -> None:
        super().__init__()
        self.register_buffer("mean", torch.tensor(CIFAR_MEAN).view(1, 3, 1, 1))
        self.register_buffer("std", torch.tensor(CIFAR_STD).view(1, 3, 1, 1))

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return (x - self.mean) / self.std


def build_model() -> nn.Module:
    """torchvision ResNet-18 adapted to 32x32 inputs (standard CIFAR variant)."""
    net = torchvision.models.resnet18(weights=None, num_classes=len(CLASSES))
    net.conv1 = nn.Conv2d(3, 64, kernel_size=3, stride=1, padding=1, bias=False)
    net.maxpool = nn.Identity()
    return nn.Sequential(Normalize(), net)


def gradcam_layer(model: nn.Module) -> nn.Module:
    return model[1].layer4  # 512 x 4 x 4 feature map for 32x32 inputs


def augment(batch: torch.Tensor, generator: torch.Generator) -> torch.Tensor:
    """Random crop (pad 4, reflect) + horizontal flip, on-device and seeded."""
    n = batch.shape[0]
    padded = F.pad(batch, (4, 4, 4, 4), mode="reflect")
    dx = torch.randint(0, 9, (n,), generator=generator).tolist()
    dy = torch.randint(0, 9, (n,), generator=generator).tolist()
    flip = torch.rand(n, generator=generator) < 0.5
    out = torch.stack([padded[i, :, dy[i] : dy[i] + 32, dx[i] : dx[i] + 32] for i in range(n)])
    out[flip] = out[flip].flip(-1)
    return out


@torch.no_grad()
def accuracy(model: nn.Module, x: torch.Tensor, y: torch.Tensor, device, batch=500) -> float:
    model.eval()
    correct = 0
    for start in range(0, len(x), batch):
        xb = x[start : start + batch].to(device)
        correct += (model(xb).argmax(1).cpu() == y[start : start + batch]).sum().item()
    return correct / len(x)


def train(args) -> Path:
    seed_everything(args.seed)
    device = pick_device(args.device)
    batches = ensure_cifar10(Path(args.data_dir))
    x_train, y_train = load_split(batches, train=True)
    x_test, y_test = load_split(batches, train=False)
    if args.train_subset and args.train_subset < len(x_train):
        idx = stratified_indices(y_train, args.train_subset // len(CLASSES), args.seed)
        x_train, y_train = x_train[idx], y_train[idx]
    x_train_t, y_train_t = torch.from_numpy(x_train), torch.from_numpy(y_train)
    x_test_t, y_test_t = torch.from_numpy(x_test), torch.from_numpy(y_test)

    model = build_model().to(device, memory_format=torch.channels_last)
    optimizer = torch.optim.SGD(
        model.parameters(), lr=args.lr, momentum=0.9, nesterov=True, weight_decay=5e-4
    )
    steps_per_epoch = math.ceil(len(x_train_t) / args.batch_size)
    scheduler = torch.optim.lr_scheduler.OneCycleLR(
        optimizer, max_lr=args.lr, epochs=args.epochs, steps_per_epoch=steps_per_epoch,
        pct_start=0.25,
    )
    generator = torch.Generator().manual_seed(args.seed)
    history = []
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    print(f"Training ResNet-18 on {len(x_train_t)} images for {args.epochs} epochs on {device}")
    for epoch in range(1, args.epochs + 1):
        model.train()
        order = torch.randperm(len(x_train_t), generator=generator)
        started, running_loss, seen = time.time(), 0.0, 0
        for step in range(steps_per_epoch):
            idx = order[step * args.batch_size : (step + 1) * args.batch_size]
            xb = augment(x_train_t[idx], generator).to(device, memory_format=torch.channels_last)
            yb = y_train_t[idx].to(device)
            loss = F.cross_entropy(model(xb), yb)
            optimizer.zero_grad(set_to_none=True)
            loss.backward()
            optimizer.step()
            scheduler.step()
            running_loss += loss.item() * len(idx)
            seen += len(idx)
        test_acc = accuracy(model, x_test_t, y_test_t, device)
        record = {
            "epoch": epoch,
            "train_loss": round(running_loss / seen, 4),
            "test_accuracy": round(test_acc, 4),
            "seconds": round(time.time() - started, 1),
        }
        history.append(record)
        print(json.dumps(record), flush=True)

    checkpoint = out_dir / "resnet18_cifar10.pt"
    torch.save(model.state_dict(), checkpoint)
    (out_dir / "training_log.json").write_text(
        json.dumps(
            {
                "seed": args.seed,
                "epochs": args.epochs,
                "batch_size": args.batch_size,
                "max_lr": args.lr,
                "optimizer": "SGD(momentum=0.9, nesterov, wd=5e-4) + OneCycleLR",
                "augmentation": "random crop (reflect pad 4) + horizontal flip",
                "train_images": len(x_train_t),
                "device": str(device),
                "history": history,
                "final_test_accuracy_full_10k": history[-1]["test_accuracy"],
            },
            indent=2,
        )
    )
    print(f"Saved {checkpoint}")
    return checkpoint


# ------------------------------------------------------------------ attack + XAI


def fgsm(model: nn.Module, x: torch.Tensor, y: torch.Tensor, eps: float) -> torch.Tensor:
    """Untargeted FGSM (Goodfellow et al., 2015) on the true label, clipped to [0,1]."""
    x = x.clone().requires_grad_(True)
    loss = F.cross_entropy(model(x), y)
    (grad,) = torch.autograd.grad(loss, x)
    return (x + eps * grad.sign()).clamp(0, 1).detach()


def random_sign(x: torch.Tensor, eps: float, generator: torch.Generator) -> torch.Tensor:
    """Control: random +/-eps per pixel (same L-inf budget, not adversarial)."""
    signs = torch.randint(0, 2, x.shape, generator=generator).to(x.device, x.dtype) * 2 - 1
    return (x + eps * signs).clamp(0, 1)


def gradcam(model: nn.Module, x: torch.Tensor, target: torch.Tensor | None = None):
    """Grad-CAM (Selvaraju et al., 2017) at layer4.

    Returns (cams [N,32,32] in [0,1], logits [N,10]). Explains `target` if given,
    otherwise the predicted class. BatchNorm is in eval mode so samples are independent.
    """
    layer = gradcam_layer(model)
    store: dict[str, torch.Tensor] = {}

    def hook(_module, _inputs, output):
        output.retain_grad()
        store["act"] = output

    handle = layer.register_forward_hook(hook)
    try:
        x = x.clone().requires_grad_(True)
        logits = model(x)
        cls = logits.argmax(1) if target is None else target
        logits.gather(1, cls[:, None]).sum().backward()
        act, grad = store["act"], store["act"].grad
        weights = grad.mean(dim=(2, 3), keepdim=True)
        cam = F.relu((weights * act).sum(1, keepdim=True))
        cam = F.interpolate(cam, size=x.shape[-2:], mode="bilinear", align_corners=False)[:, 0]
        peak = cam.flatten(1).max(1).values.clamp_min(1e-12)[:, None, None]
        cam = cam / peak
    finally:
        handle.remove()
    model.zero_grad(set_to_none=True)
    return cam.detach(), logits.detach()


def cam_similarity(a: np.ndarray, b: np.ndarray) -> dict[str, float]:
    ssim = float(structural_similarity(a, b, data_range=1.0, win_size=7))
    a_flat, b_flat = a.ravel(), b.ravel()
    if a_flat.std() < 1e-8 or b_flat.std() < 1e-8:
        pearson = float("nan")
    else:
        pearson = float(np.corrcoef(a_flat, b_flat)[0, 1])
    k = max(1, int(round(TOPK_FRACTION * a_flat.size)))
    top_a = set(np.argpartition(-a_flat, k - 1)[:k].tolist())
    top_b = set(np.argpartition(-b_flat, k - 1)[:k].tolist())
    iou = len(top_a & top_b) / len(top_a | top_b)
    return {"ssim": ssim, "pearson": pearson, "top20_iou": iou}


def psnr(clean: np.ndarray, other: np.ndarray) -> float:
    mse = float(np.mean((clean - other) ** 2))
    return float("inf") if mse == 0 else 10 * math.log10(1.0 / mse)


# --------------------------------------------------------------------- evaluate


@dataclass
class Condition:
    preds: np.ndarray
    conf: np.ndarray
    cams: np.ndarray
    cams_true: np.ndarray
    images: np.ndarray


def run_condition(model, x: torch.Tensor, y: torch.Tensor, device, batch=100) -> Condition:
    preds, confs, cams, cams_true = [], [], [], []
    for start in range(0, len(x), batch):
        xb, yb = x[start : start + batch].to(device), y[start : start + batch].to(device)
        cam, logits = gradcam(model, xb)
        cam_t, _ = gradcam(model, xb, target=yb)
        prob = logits.softmax(1)
        preds.append(prob.argmax(1).cpu().numpy())
        confs.append(prob.max(1).values.cpu().numpy())
        cams.append(cam.cpu().numpy())
        cams_true.append(cam_t.cpu().numpy())
    return Condition(
        np.concatenate(preds), np.concatenate(confs), np.concatenate(cams),
        np.concatenate(cams_true), x.numpy(),
    )


def perturb_all(model, x, y, eps, device, kind, generator, batch=200) -> torch.Tensor:
    model.eval()
    out = []
    for start in range(0, len(x), batch):
        xb, yb = x[start : start + batch].to(device), y[start : start + batch].to(device)
        if kind == "fgsm":
            out.append(fgsm(model, xb, yb, eps).cpu())
        else:
            out.append(random_sign(xb.cpu(), eps, generator))
    return torch.cat(out)


def mean_ci(values: np.ndarray) -> dict[str, float | int]:
    values = values[np.isfinite(values)]
    if len(values) == 0:
        return {"mean": float("nan"), "ci95": float("nan"), "median": float("nan"), "n": 0}
    sem = values.std(ddof=1) / math.sqrt(len(values)) if len(values) > 1 else 0.0
    return {
        "mean": round(float(values.mean()), 4),
        "ci95": round(float(1.96 * sem), 4),
        "median": round(float(np.median(values)), 4),
        "n": int(len(values)),
    }


def wilson(successes: int, n: int) -> list[float]:
    if n == 0:
        return [float("nan"), float("nan")]
    z, p = 1.96, successes / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return [round(centre - half, 4), round(centre + half, 4)]


def summarize(clean: Condition, pert: Condition, y: np.ndarray, x_clean, x_pert, threshold):
    sims = [cam_similarity(a, b) for a, b in zip(clean.cams, pert.cams)]
    sims_true = [cam_similarity(a, b) for a, b in zip(clean.cams_true, pert.cams_true)]
    ssim = np.array([s["ssim"] for s in sims])
    pearson = np.array([s["pearson"] for s in sims])
    iou = np.array([s["top20_iou"] for s in sims])
    ssim_true = np.array([s["ssim"] for s in sims_true])
    clean_correct = clean.preds == y
    flipped = clean.preds != pert.preds
    fooled = clean_correct & (pert.preds != y)
    stealthy = fooled & (ssim >= threshold)
    n = len(y)
    psnrs = np.array([psnr(a, b) for a, b in zip(x_clean, x_pert)])
    l2 = np.sqrt(((x_pert - x_clean) ** 2).reshape(n, -1).sum(1))
    return {
        "accuracy": round(float((pert.preds == y).mean()), 4),
        "accuracy_ci95": wilson(int((pert.preds == y).sum()), n),
        "flip_rate": round(float(flipped.mean()), 4),
        "flip_rate_ci95": wilson(int(flipped.sum()), n),
        "attack_success_rate": round(float(fooled.sum() / max(1, clean_correct.sum())), 4),
        "attack_success_ci95": wilson(int(fooled.sum()), int(clean_correct.sum())),
        "mean_confidence": round(float(pert.conf.mean()), 4),
        "mean_confidence_shift": round(float((pert.conf - clean.conf).mean()), 4),
        "psnr_db": mean_ci(psnrs),
        "l2_norm": mean_ci(l2),
        "cam_ssim_predicted_class": mean_ci(ssim),
        "cam_ssim_predicted_class_flipped": mean_ci(ssim[flipped]),
        "cam_ssim_predicted_class_unflipped": mean_ci(ssim[~flipped]),
        "cam_pearson_predicted_class": mean_ci(pearson),
        "cam_top20_iou_predicted_class": mean_ci(iou),
        "cam_ssim_true_class": mean_ci(ssim_true),
        "fooled_count": int(fooled.sum()),
        "stealthy_fooled_count": int(stealthy.sum()),
        "stealthy_share_of_fooled": round(float(stealthy.sum() / max(1, fooled.sum())), 4),
        "stealthy_rate_of_clean_correct": round(
            float(stealthy.sum() / max(1, clean_correct.sum())), 4
        ),
        "_per_sample": {"ssim": ssim, "pearson": pearson, "iou": iou, "flipped": flipped,
                         "fooled": fooled},
    }


def evaluate(args) -> dict:
    seed_everything(args.seed)
    device = pick_device(args.device)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    checkpoint = Path(args.checkpoint or out_dir / "resnet18_cifar10.pt")
    model = build_model()
    model.load_state_dict(torch.load(checkpoint, map_location="cpu"))
    model.to(device).eval()
    for param in model.parameters():
        param.requires_grad_(False)

    batches = ensure_cifar10(Path(args.data_dir))
    x_all, y_all = load_split(batches, train=False)
    full_acc = accuracy(model, torch.from_numpy(x_all), torch.from_numpy(y_all), device)
    idx = stratified_indices(y_all, args.per_class, args.seed)
    x = torch.from_numpy(x_all[idx])
    y = torch.from_numpy(y_all[idx])
    y_np = y.numpy()
    epsilons = [parse_eps(e) for e in args.epsilons]
    print(f"Evaluating {len(idx)} test images at eps={[eps_label(e) for e in epsilons]} on {device}")

    clean = run_condition(model, x, y, device)
    # Calibration: how similar are Grad-CAMs of *unrelated* images? (random pairing)
    rng = np.random.default_rng(args.seed)
    perm = rng.permutation(len(idx))
    unrelated_all = [cam_similarity(a, b) for a, b in zip(clean.cams, clean.cams[perm])]
    unrelated = np.array([s["ssim"] for s in unrelated_all])

    noise_gen = torch.Generator().manual_seed(args.seed + 1)
    rows, per_eps, keep = [], {}, {}
    for eps in epsilons:
        started = time.time()
        for kind in ("fgsm", "random_sign"):
            x_p = perturb_all(model, x, y, eps, device, kind, noise_gen)
            cond = run_condition(model, x_p, y, device)
            stats = summarize(clean, cond, y_np, x.numpy(), x_p.numpy(), args.stealth_ssim)
            per_sample = stats.pop("_per_sample")
            per_eps.setdefault(eps_label(eps), {})[kind] = stats
            rows.append({"epsilon": eps_label(eps), "epsilon_value": round(eps, 6), "perturbation": kind,
                         **{k: v for k, v in stats.items() if not isinstance(v, (dict, list))},
                         "cam_ssim_mean": stats["cam_ssim_predicted_class"]["mean"],
                         "cam_ssim_flipped_mean": stats["cam_ssim_predicted_class_flipped"]["mean"]})
            if kind == "fgsm":
                keep[eps] = (cond, x_p, per_sample)
        print(f"  eps={eps_label(eps)} done in {time.time() - started:.1f}s", flush=True)

    clean_acc = float((clean.preds == y_np).mean())
    metrics = {
        "research_question": (
            "Can small FGSM perturbations change a CIFAR-10 ResNet-18's prediction while "
            "its Grad-CAM heatmap stays similar to the clean-image heatmap?"
        ),
        "generated_at": now_iso(),
        "setup": {
            "dataset": "CIFAR-10 test split",
            "subset": f"{len(idx)} images, {args.per_class} per class, seed {args.seed}",
            "subset_indices_sha1": hashlib.sha1(idx.tobytes()).hexdigest(),
            "model": "ResNet-18 (torchvision, CIFAR stem: 3x3 conv, no max-pool)",
            "checkpoint_sha256": hashlib.sha256(checkpoint.read_bytes()).hexdigest(),
            "xai": "Grad-CAM on layer4 (4x4 map, bilinear to 32x32, max-normalised)",
            "attack": "FGSM, untargeted, true-label cross-entropy, L-inf, clipped to [0,1]",
            "control": "random +/-eps sign noise with the same L-inf budget",
            "heatmap_compared": "Grad-CAM of each input's own predicted class (what a user sees); "
                                "true-class Grad-CAM reported separately",
            "stealthy_definition": f"clean-correct, fooled by FGSM, and predicted-class CAM SSIM >= {args.stealth_ssim}",
            "seed": args.seed,
            "device": str(device),
            "hardware": hardware(device),
            "torch": torch.__version__,
            "torchvision": torchvision.__version__,
            "numpy": np.__version__,
            "python": platform.python_version(),
            "code_commit": code_commit(),
            "command": run_command(),
        },
        "clean": {
            "accuracy_full_test_10k": round(full_acc, 4),
            "accuracy_subset": round(clean_acc, 4),
            "accuracy_subset_ci95": wilson(int((clean.preds == y_np).sum()), len(y_np)),
            "mean_confidence": round(float(clean.conf.mean()), 4),
        },
        "calibration": {
            "cam_ssim_unrelated_image_pairs": mean_ci(unrelated),
            "cam_pearson_unrelated_image_pairs": mean_ci(np.array([s["pearson"] for s in unrelated_all])),
            "unrelated_pairs_at_or_above_stealth_ssim": round(float((unrelated >= args.stealth_ssim).mean()), 4),
            "cam_top20_iou_unrelated_image_pairs": mean_ci(np.array([s["top20_iou"] for s in unrelated_all])),
            "note": "Reference point: SSIM between Grad-CAMs of randomly paired, different test images.",
        },
        "results": per_eps,
    }
    (out_dir / "metrics.json").write_text(json.dumps(metrics, indent=2))
    with (out_dir / "metrics.csv").open("w", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(rows)

    write_markdown(metrics, out_dir)
    make_figures(clean, keep, x.numpy(), y_np, idx, unrelated, metrics, out_dir, args)
    export_regap(clean, keep, x.numpy(), y_np, idx, metrics, out_dir, args)
    print(f"Wrote results to {out_dir}")
    return metrics


# ---------------------------------------------------------------------- outputs


def args_threshold(metrics: dict) -> str:
    return metrics["setup"]["stealthy_definition"].rsplit(">= ", 1)[-1]


def write_markdown(metrics: dict, out_dir: Path) -> None:
    lines = [
        "# FGSM vs. Grad-CAM — results",
        "",
        f"Generated {metrics['generated_at']} by `fgsm_gradcam.py`. Subset: {metrics['setup']['subset']}.",
        "",
        f"Clean accuracy: **{metrics['clean']['accuracy_full_test_10k']:.1%}** on the full 10k test set, "
        f"**{metrics['clean']['accuracy_subset']:.1%}** on the evaluation subset.",
        "",
        "Calibration, Grad-CAMs of randomly paired *different* test images: "
        f"SSIM {metrics['calibration']['cam_ssim_unrelated_image_pairs']['mean']:.3f}, "
        f"Pearson r {metrics['calibration']['cam_pearson_unrelated_image_pairs']['mean']:.3f}, "
        f"top-20% IoU {metrics['calibration']['cam_top20_iou_unrelated_image_pairs']['mean']:.3f}. "
        f"{metrics['calibration']['unrelated_pairs_at_or_above_stealth_ssim']:.1%} of unrelated pairs already reach "
        f"SSIM ≥ {args_threshold(metrics)}, so similarity is only meaningful well above these values.",
        "",
        "| ε | Perturbation | Accuracy | Flip rate | Attack success | Mean PSNR (dB) | CAM SSIM (all) | CAM SSIM (flipped) | CAM Pearson r | Top-20% IoU | Stealthy fooled |",
        "|---|---|---|---|---|---|---|---|---|---|---|",
    ]
    for eps, kinds in metrics["results"].items():
        for kind, s in kinds.items():
            lines.append(
                f"| {eps} | {'FGSM' if kind == 'fgsm' else 'random ±ε'} | {s['accuracy']:.1%} | "
                f"{s['flip_rate']:.1%} | {s['attack_success_rate']:.1%} | {s['psnr_db']['mean']:.1f} | "
                f"{s['cam_ssim_predicted_class']['mean']:.3f} | "
                f"{s['cam_ssim_predicted_class_flipped']['mean']:.3f} (n={s['cam_ssim_predicted_class_flipped']['n']}) | "
                f"{s['cam_pearson_predicted_class']['mean']:.3f} | {s['cam_top20_iou_predicted_class']['mean']:.3f} | "
                f"{s['stealthy_fooled_count']} / {s['fooled_count']} |"
            )
    lines += [
        "",
        f"*Stealthy fooled* = {metrics['setup']['stealthy_definition']}.",
        "Means are over the subset; ± values in `metrics.json` are 95% normal-approximation CIs "
        "(Wilson intervals for rates).",
    ]
    (out_dir / "RESULTS.md").write_text("\n".join(lines) + "\n")


def overlay(image: np.ndarray, cam: np.ndarray, alpha=0.45) -> np.ndarray:
    import matplotlib

    cmap = matplotlib.colormaps["jet"]
    heat = cmap(cam)[..., :3]
    rgb = image.transpose(1, 2, 0)
    return np.clip((1 - alpha) * rgb + alpha * heat, 0, 1)


def make_figures(clean, keep, x, y, idx, unrelated, metrics, out_dir: Path, args) -> None:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    fig_dir = out_dir / "figures"
    fig_dir.mkdir(exist_ok=True)
    eps_list = list(keep.keys())
    labels = [eps_label(e) for e in eps_list]

    # 1. Accuracy / flip rate vs epsilon, FGSM vs random control
    res = metrics["results"]
    fig, ax = plt.subplots(1, 2, figsize=(10, 3.8))
    xs = np.arange(len(labels) + 1)
    xt = ["0"] + labels
    acc_clean = metrics["clean"]["accuracy_subset"]
    for kind, style, name in (("fgsm", "-o", "FGSM"), ("random_sign", "--s", "Random ±ε")):
        ax[0].plot(xs, [acc_clean] + [res[l][kind]["accuracy"] for l in labels], style, label=name)
        ax[1].plot(xs, [1.0] + [res[l][kind]["cam_ssim_predicted_class"]["mean"] for l in labels],
                   style, label=name)
    ax[1].axhline(metrics["calibration"]["cam_ssim_unrelated_image_pairs"]["mean"], color="grey",
                  lw=1, ls=":", label="Unrelated images")
    ax[0].set(xticks=xs, xticklabels=xt, xlabel="ε (L∞)", ylabel="Accuracy", ylim=(0, 1),
              title="Classifier accuracy")
    ax[1].set(xticks=xs, xticklabels=xt, xlabel="ε (L∞)", ylabel="Mean SSIM vs clean Grad-CAM",
              ylim=(0, 1.02), title="Grad-CAM similarity")
    for a in ax:
        a.grid(alpha=0.3)
        a.legend(frameon=False, fontsize=8)
    fig.tight_layout()
    fig.savefig(fig_dir / "accuracy_and_cam_similarity.png", dpi=160)
    plt.close(fig)

    # 2. SSIM distributions for flipped vs unflipped at each eps
    fig, axes = plt.subplots(1, len(eps_list), figsize=(3 * len(eps_list), 3), sharey=True)
    for a, eps in zip(np.atleast_1d(axes), eps_list):
        per = keep[eps][2]
        bins = np.linspace(-0.2, 1, 25)
        a.hist(per["ssim"][~per["flipped"]], bins=bins, alpha=0.6, label="unchanged")
        a.hist(per["ssim"][per["flipped"]], bins=bins, alpha=0.6, label="flipped")
        a.axvline(args.stealth_ssim, color="k", lw=1, ls="--")
        a.set(title=f"ε = {eps_label(eps)}", xlabel="CAM SSIM")
    np.atleast_1d(axes)[0].set_ylabel("Images")
    np.atleast_1d(axes)[0].legend(frameon=False, fontsize=8)
    fig.tight_layout()
    fig.savefig(fig_dir / "cam_ssim_histograms.png", dpi=160)
    plt.close(fig)

    # 3. Example grid: first stealthy-fooled images at the largest eps (fallback: any fooled)
    eps = eps_list[-1]
    cond, x_p, per = keep[eps]
    stealthy = np.flatnonzero(per["fooled"] & (per["ssim"] >= args.stealth_ssim))
    other = np.flatnonzero(per["fooled"] & (per["ssim"] < args.stealth_ssim))
    def one_per_class(candidates, limit, skip=()):
        picked, seen = [], set(skip)
        for i in candidates:
            if y[i] not in seen:
                picked.append(i)
                seen.add(y[i])
            if len(picked) == limit:
                break
        return picked

    first = one_per_class(stealthy, 4)
    chosen = first + one_per_class(other, 2, skip=[y[i] for i in first])
    if chosen:
        fig, axes = plt.subplots(len(chosen), 4, figsize=(8, 2.1 * len(chosen)))
        axes = np.atleast_2d(axes)
        for row, i in enumerate(chosen):
            panels = [
                (x[i].transpose(1, 2, 0), f"clean: {CLASSES[clean.preds[i]]} {clean.conf[i]:.0%}"),
                (overlay(x[i], clean.cams[i]), "Grad-CAM (clean)"),
                (x_p[i].numpy().transpose(1, 2, 0) if torch.is_tensor(x_p) else x_p[i].transpose(1, 2, 0),
                 f"FGSM: {CLASSES[cond.preds[i]]} {cond.conf[i]:.0%}"),
                (overlay(x_p[i].numpy(), cond.cams[i]), f"Grad-CAM (FGSM) SSIM {per['ssim'][i]:.2f}"),
            ]
            for col, (img, title) in enumerate(panels):
                axes[row, col].imshow(img, interpolation="nearest")
                axes[row, col].set_title(title, fontsize=7)
                axes[row, col].axis("off")
            axes[row, 0].text(-4, 16, f"#{idx[i]}\ntrue: {CLASSES[y[i]]}", fontsize=7,
                              ha="right", va="center")
        fig.suptitle(f"FGSM ε = {eps_label(eps)}: fooled examples (top rows: CAM SSIM ≥ {args.stealth_ssim})",
                     fontsize=9)
        fig.tight_layout()
        fig.savefig(fig_dir / "examples_grid.png", dpi=180)
        plt.close(fig)


def to_data_url(rgb: np.ndarray, size: int) -> str:
    # Lossless PNG: JPEG smears 32x32 pixels once the browser scales them up.
    # ReGap draws these with crisp pixel edges, so the native size is enough.
    image = Image.fromarray((rgb * 255).round().astype(np.uint8))
    if image.size != (size, size):
        image = image.resize((size, size), Image.NEAREST)
    buffer = io.BytesIO()
    image.save(buffer, format="PNG", optimize=True)
    return "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode()


def export_regap(clean, keep, x, y, idx, metrics, out_dir: Path, args) -> None:
    """Write ReGap ExperimentResult[] files (one per eps) and a v3 workspace import."""
    rng = np.random.default_rng(args.seed + 2)
    # Unbiased (not cherry-picked) sample: same images across all eps, class-balanced.
    per_class = max(1, args.regap_samples // len(CLASSES))
    pick = []
    for cls in range(len(CLASSES)):
        members = np.flatnonzero(y == cls)
        pick.extend(sorted(rng.choice(members, size=min(per_class, len(members)), replace=False)))
    recorded = now_iso()
    regap_dir = out_dir / "regap"
    regap_dir.mkdir(exist_ok=True)
    experiments = []
    gap_id = "gap-custom-fgsm-gradcam-stability"
    for eps, (cond, x_p, per) in keep.items():
        label = eps_label(eps)
        slug = label.replace("/", "-")
        results = []
        for i in pick:
            xp = x_p[i].numpy()
            results.append({
                "id": f"result-fgsm-{slug}-cifar10-test-{int(idx[i])}",
                "sampleId": f"CIFAR-10 test #{int(idx[i])}",
                "trueLabel": CLASSES[y[i]],
                "attack": "FGSM",
                "epsilon": round(float(eps), 6),
                "original": {
                    "predictedLabel": CLASSES[clean.preds[i]],
                    "confidence": round(float(clean.conf[i]), 4),
                    "image": to_data_url(x[i].transpose(1, 2, 0), args.heatmap_px),
                    "heatmap": to_data_url(overlay(x[i], clean.cams[i]), args.heatmap_px),
                },
                "perturbed": {
                    "predictedLabel": CLASSES[cond.preds[i]],
                    "confidence": round(float(cond.conf[i]), 4),
                    "image": to_data_url(xp.transpose(1, 2, 0), args.heatmap_px),
                    "heatmap": to_data_url(overlay(xp, cond.cams[i]), args.heatmap_px),
                },
                "similarity": {"metric": "SSIM", "value": round(float(per["ssim"][i]), 4)},
                "notes": (
                    f"Grad-CAM (layer4) of each input's predicted class. Pearson r "
                    f"{per['pearson'][i]:.3f}, top-20% IoU {per['iou'][i]:.3f}. "
                    f"Generated by experiments/fgsm-gradcam/fgsm_gradcam.py (seed {args.seed})."
                ),
                "recordedAt": recorded,
            })
        (regap_dir / f"results-fgsm-eps-{slug}.json").write_text(json.dumps(results, indent=1))
        s = metrics["results"][label]["fgsm"]
        experiments.append({
            "id": f"experiment-fgsm-gradcam-eps-{slug}",
            "gapId": gap_id,
            "title": f"FGSM ε = {label} vs. Grad-CAM on CIFAR-10 ResNet-18",
            "hypothesis": (
                f"An L∞ FGSM perturbation of ε = {label} changes ResNet-18 predictions on CIFAR-10 "
                "while the Grad-CAM heatmap of the perturbed image stays similar (SSIM) to the clean one."
            ),
            "baseline": (
                f"Clean accuracy {metrics['clean']['accuracy_subset']:.1%} on {metrics['setup']['subset']}; "
                f"random ±ε sign noise at the same budget gives {metrics['results'][label]['random_sign']['accuracy']:.1%} "
                f"accuracy and mean CAM SSIM {metrics['results'][label]['random_sign']['cam_ssim_predicted_class']['mean']:.3f}."
            ),
            "metric": (
                f"Full subset (n={len(y)}): accuracy {s['accuracy']:.1%}, flip rate {s['flip_rate']:.1%}, "
                f"attack success {s['attack_success_rate']:.1%}, mean CAM SSIM "
                f"{s['cam_ssim_predicted_class']['mean']:.3f} ({s['cam_ssim_predicted_class_flipped']['mean']:.3f} on flipped), "
                f"stealthy fooled {s['stealthy_fooled_count']}/{s['fooled_count']}. "
                f"Logged here: {len(results)} class-balanced random samples."
            )[:1000],
            "status": "complete",
            "createdAt": recorded,
            "results": results,
        })

    workspace = {
        "format": "regap-local-export",
        "version": 3,
        "exportedAt": recorded,
        "customPapers": [],
        "customGaps": [{
            "id": gap_id,
            "title": "Do Grad-CAM explanations stay plausible under FGSM attacks?",
            "confidence": "Needs validation",
            "description": (
                "Small L∞ pixel perturbations (FGSM) may flip an image classifier's prediction while its "
                "Grad-CAM heatmap still looks like a reasonable explanation, so a user relying on the heatmap "
                "would not notice the attack. Case study: ResNet-18 on a CIFAR-10 subset."
            ),
            "sourceIds": [],
            "nextStep": (
                "Link the supporting papers and their source-checked passages, then compare against "
                "stronger attacks (PGD) and explanation-targeted attacks."
            ),
            "updatedAt": recorded,
        }],
        "savedGapIds": [gap_id],
        "experiments": experiments,
    }
    path = regap_dir / "regap-workspace-fgsm-gradcam.json"
    path.write_text(json.dumps(workspace, indent=1))
    print(f"ReGap workspace import: {path} ({path.stat().st_size / 1024:.0f} KB)")


# ------------------------------------------------------------------------- main


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("stage", choices=["train", "evaluate", "all"])
    parser.add_argument("--data-dir", default="./data")
    parser.add_argument("--out-dir", default="./results")
    parser.add_argument("--checkpoint", default=None)
    parser.add_argument("--device", default="auto")
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--epochs", type=int, default=15)
    parser.add_argument("--batch-size", type=int, default=256)
    parser.add_argument("--lr", type=float, default=0.1)
    parser.add_argument("--train-subset", type=int, default=0, help="0 = full 50k training set")
    parser.add_argument("--per-class", type=int, default=100, help="test images per class to evaluate")
    parser.add_argument("--epsilons", nargs="+", default=DEFAULT_EPSILONS)
    parser.add_argument("--stealth-ssim", type=float, default=0.8)
    parser.add_argument("--regap-samples", type=int, default=20, help="results logged per ReGap experiment (<=50)")
    parser.add_argument("--heatmap-px", type=int, default=32)
    parser.add_argument("--threads", type=int, default=0, help="CPU threads (0 = torch default)")
    args = parser.parse_args()
    if args.threads:
        torch.set_num_threads(args.threads)
    args.regap_samples = min(args.regap_samples, 50)
    if args.stage in ("train", "all"):
        args.checkpoint = str(train(args))
    if args.stage in ("evaluate", "all"):
        evaluate(args)


if __name__ == "__main__":
    main()
