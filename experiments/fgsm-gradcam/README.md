# FGSM vs. Grad-CAM on CIFAR-10 (ReGap case study)

**Research question.** Can small, near-imperceptible FGSM pixel perturbations change a ResNet-18's prediction while its Grad-CAM heatmap still looks plausible, i.e. similar to the heatmap of the clean image?

Scope: 1 dataset (CIFAR-10, class-balanced 1,000-image test subset), 1 classifier (ResNet-18), 1 explanation method (Grad-CAM), 1 attack (FGSM). Every number below comes from `results/metrics.json`, produced by `fgsm_gradcam.py` with seed 0.

## Results

Clean model: **89.9%** accuracy on the full 10,000-image test set (89.1% on the 1,000-image evaluation subset, 95% CI 87.0–90.9%).

| ε (L∞) | PSNR | Accuracy under FGSM | Accuracy under random ±ε | Prediction flip rate | Mean CAM SSIM, flipped images | Mean CAM SSIM, unflipped images | Fooled images with CAM SSIM ≥ 0.8 |
|---|---|---|---|---|---|---|---|
| 1/255 | 48.2 dB | 55.2% | 89.0% | 34.7% | 0.654 | 0.972 | 121 of 339 (35.7%) |
| 2/255 | 42.2 dB | 28.9% | 88.8% | 61.1% | 0.676 | 0.940 | 223 of 602 (37.0%) |
| 4/255 | 36.1 dB | 10.3% | 88.0% | 80.2% | 0.668 | 0.892 | 280 of 788 (35.5%) |
| 8/255 | 30.2 dB | 4.3% | 82.8% | 86.6% | 0.654 | 0.852 | 265 of 848 (31.3%) |

Calibration: Grad-CAMs of two *different*, randomly paired test images already have mean SSIM **0.674**, and **29.5%** of such unrelated pairs reach SSIM ≥ 0.8. Layer-4 Grad-CAM on 32×32 inputs is a 4×4 map, so most heatmaps are one centred blob.

![Accuracy and Grad-CAM similarity vs ε](results/figures/accuracy_and_cam_similarity.png)

### What this shows

1. **The classifier is not robust.** FGSM at ε = 1/255 (one intensity level per pixel, PSNR 48 dB) already drops accuracy from 89.1% to 55.2%. At 8/255 it reaches 4.3%. Random sign noise with the same budget barely matters (82.8% at 8/255), so the effect is adversarial and not just noise.
2. **Yes, the attack can leave a plausible-looking heatmap.** About a third of successfully attacked images (31–37% depending on ε) keep a predicted-class Grad-CAM with SSIM ≥ 0.8 to the clean one. Someone checking only the heatmap would see the "right" region highlighted for the wrong label. See `results/figures/examples_grid.png`.
3. **That rate is close to what unrelated images get.** On average, a flipped prediction changes the heatmap as much as swapping in a random other image (0.654–0.676 against 0.674). The 31–37% "stealthy" rate is only slightly above the 29.5% of unrelated pairs over the same threshold. So the honest conclusion is narrower: on low-resolution CIFAR-10, Grad-CAM's coarse heatmaps are too similar to each other to work as an attack detector. FGSM does not need to *preserve* the explanation for it to look plausible.
4. **The true-class explanation does break.** If you ask Grad-CAM about the true class instead of the predicted one, mean SSIM to the clean map falls from 0.885 (1/255) to 0.233 (8/255).

### Limitations

- One model trained for 10 epochs on CPU (89.9%), one seed, and one attack. FGSM is a single-step attack. PGD and attacks that target the explanation itself (as studied in the core literature) are the natural next experiments.
- SSIM on upsampled 4×4 maps is coarse. Pearson r and top-20% IoU are reported too (`metrics.csv`) and follow the same trend. "Plausible" is operationalised as similarity to the clean heatmap. No human rating was done.
- The 1,000 images are a class-balanced random subset. Rates carry Wilson 95% CIs in `metrics.json`, roughly ±3 percentage points.

## Reproduce

```bash
cd experiments/fgsm-gradcam
python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
python fgsm_gradcam.py all --epochs 10 --per-class 100   # trains, then evaluates
```

- **Colab:** [open `fgsm_gradcam_colab.ipynb` in Colab](https://colab.research.google.com/github/regap-team/regap/blob/main/experiments/fgsm-gradcam/fgsm_gradcam_colab.ipynb) (GPU runtime, a few minutes). On CPU, training takes about 1h45m (4 cores). Evaluation alone takes about 4 minutes.
- **Evaluate an existing checkpoint:** `python fgsm_gradcam.py evaluate --checkpoint results/resnet18_cifar10.pt`.
- **Determinism:** seeds are fixed for Python, NumPy and torch, and deterministic algorithms are enabled. Re-running the evaluation on the same checkpoint reproduces every number in `metrics.csv` and `metrics.json` (only the timestamps change). Retraining on a different device or thread count can give slightly different weights and so slightly different numbers.
- **Data:** CIFAR-10 is downloaded from the official Toronto URL, with Google's Keras mirror as a fallback. Both are checked against the official MD5 `c58f30108f718f92721af3b95e74349a`.
- **Run setup:** the `setup` block of `metrics.json` records the dataset, subset hash, model, checkpoint SHA-256, attack, explainer, control, seed and software versions, and from this version on also the hardware, the git commit the script ran from (marked `-dirty` if the script had local edits) and the exact command. **Fill from metrics.json** on an experiment's Reproducibility card in ReGap reads it. The committed results predate those three fields, so the demo workspace records the commit that added them along with this script (`895e5b2`) and the command above.
- **Input images:** the committed ReGap results first carried only the Grad-CAM overlays. `add_input_images.py` added each sample's clean and FGSM input afterwards: it rebuilds them from the checkpoint with the same subset and batches as `evaluate`, and checks that all 160 logged predicted labels and confidences come out the same (largest difference 5e-5, the rounding of the logs). New runs write the images directly.
- **Weights:** the checkpoint (43 MB) is not committed. The weights used here have SHA-256 `fca1b009ed1641cdac11337099ec9ceb66962c7329c1359eace8ea2295237223`.

### Method details

| | |
|---|---|
| Model | torchvision ResNet-18 with a CIFAR stem (3×3 conv, stride 1, no max-pool). Input normalisation is the first layer, so ε is in pixel units. |
| Training | Full 50k training set, 10 epochs, SGD (momentum 0.9, Nesterov, weight decay 5e-4), OneCycle LR (max 0.1), batch 256, random crop and horizontal flip. |
| Attack | Untargeted FGSM on the true label: `x' = clip(x + ε·sign(∇ₓ CE(f(x), y)), 0, 1)`. ε ∈ {1, 2, 4, 8}/255. |
| Control | Random ±ε sign noise at the same L∞ budget. |
| Explanation | Grad-CAM at `layer4`, ReLU, bilinear upsampling to 32×32, normalised by its max. Compared for each input's predicted class (what a user sees), plus the true class. |
| Similarity | SSIM (7×7 window), Pearson r, IoU of the top-20% pixels. |
| "Stealthy" | Clean-correct, fooled by FGSM, and predicted-class CAM SSIM ≥ 0.8. |

## Files

| Path | Contents |
|---|---|
| `fgsm_gradcam.py` | The whole pipeline: data, training, FGSM, Grad-CAM, metrics, figures, ReGap export |
| `results/RESULTS.md`, `metrics.json`, `metrics.csv` | All metrics, including FGSM and random-noise rows, confidence intervals and calibration |
| `results/training_log.json` | Per-epoch loss and test accuracy |
| `results/figures/` | Accuracy and similarity vs ε, SSIM histograms, example image and heatmap pairs |
| `results/regap/results-fgsm-eps-*.json` | 20 class-balanced random samples per ε, in ReGap's `ExperimentResult[]` format: for the clean and the FGSM input, the predicted label and confidence, the input itself (`image`) and its Grad-CAM overlay (`heatmap`), both 32×32 PNGs |
| `results/regap/regap-workspace-fgsm-gradcam.json` | A complete ReGap v3 workspace: one candidate gap and four completed experiments (one per ε) |
| `results/regap/regap-demo-workspace.json` | **The final-demo workspace:** the same experiments plus two papers with source-checked passages: the Hardening paper (Abdukhamidov et al., TDSC 2024; seven passages from pp. 3963–3964 and 3968) and the prior work the gap review found (Chakraborty et al., CVPR Workshops 2022; five passages from pp. 187–189). The gap carries its review history: a *revise* decision after the prior work turned up, the edit that narrowed it to 32×32 images, and a *retain* decision. Each experiment carries its complete run setup (Reproducibility card) |
| `build-demo-workspace.mjs` | Builds the demo workspace from the export above; the quotes are verbatim from the published PDFs |
| `add_input_images.py` | Added the input images to results exported before the export wrote them (see below) |
| `validate-regap-export.mjs` | Checks the export against ReGap's own import validators |

## Load the results into ReGap

- **Into an existing experiment:** in *Experiments*, use **Import results** on the experiment card and pick one `results-fgsm-eps-*.json`. Results are appended, IDs that are already present are skipped, and nothing else in the workspace changes.
- **For the final demo:** on an empty workspace, choose **Open the case study** on the welcome screen. It loads this file from the copy the app serves (`apps/web/public/case-study/`, kept identical by a unit test). In a workspace that already has records, use *Import backup* with `regap-demo-workspace.json` and choose **Replace** (export a backup first) or **Merge**. Traceability then shows one fully traced chain: both papers, their twelve quoted passages, the reviewed gap, and all four experiments. The Coverage matrix shows which attack × interpreter pairs the Hardening paper tested, and that FGSM × Grad-CAM is covered both by Chakraborty et al. and by our experiments. The gap's *Challenge and review* section shows how the review found that paper and narrowed the question. A browser that already has an older demo picks all of this up with *Import backup* → **Merge**.
- **Experiments only:** *Import backup* with `regap-workspace-fgsm-gradcam.json` gives the gap and experiments without the paper, for linking sources by hand.

The panel's summary counts only the 20 logged samples per ε (for example, 80% flip rate at 8/255). Each experiment's *success metric* field states the full 1,000-image numbers.

```bash
node --experimental-strip-types experiments/fgsm-gradcam/build-demo-workspace.mjs
node --experimental-strip-types experiments/fgsm-gradcam/validate-regap-export.mjs experiments/fgsm-gradcam/results/regap
```
