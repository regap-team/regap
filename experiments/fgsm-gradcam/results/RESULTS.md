# FGSM vs. Grad-CAM — results

Generated 2026-12-03T20:57:39.000Z by `fgsm_gradcam.py`. Subset: 1000 images, 100 per class, seed 0.

Clean accuracy: **89.9%** on the full 10k test set, **89.1%** on the evaluation subset.

Calibration, Grad-CAMs of randomly paired *different* test images: SSIM 0.674, Pearson r 0.630, top-20% IoU 0.454. 29.5% of unrelated pairs already reach SSIM ≥ 0.8, so similarity is only meaningful well above these values.

| ε | Perturbation | Accuracy | Flip rate | Attack success | Mean PSNR (dB) | CAM SSIM (all) | CAM SSIM (flipped) | CAM Pearson r | Top-20% IoU | Stealthy fooled |
|---|---|---|---|---|---|---|---|---|---|---|
| 1/255 | FGSM | 55.2% | 34.7% | 38.0% | 48.2 | 0.862 | 0.654 (n=347) | 0.863 | 0.723 | 121 / 339 |
| 1/255 | random ±ε | 89.0% | 0.5% | 0.3% | 48.2 | 0.997 | 0.585 (n=5) | 0.998 | 0.976 | 0 / 3 |
| 2/255 | FGSM | 28.9% | 61.1% | 67.6% | 42.2 | 0.779 | 0.676 (n=611) | 0.778 | 0.591 | 223 / 602 |
| 2/255 | random ±ε | 88.8% | 1.7% | 0.9% | 42.2 | 0.991 | 0.614 (n=17) | 0.992 | 0.949 | 2 / 8 |
| 4/255 | FGSM | 10.3% | 80.2% | 88.4% | 36.1 | 0.713 | 0.668 (n=802) | 0.702 | 0.501 | 280 / 788 |
| 4/255 | random ±ε | 88.0% | 4.2% | 2.6% | 36.1 | 0.973 | 0.563 (n=42) | 0.975 | 0.892 | 5 / 23 |
| 8/255 | FGSM | 4.3% | 86.6% | 95.2% | 30.2 | 0.680 | 0.654 (n=866) | 0.666 | 0.465 | 265 / 848 |
| 8/255 | random ±ε | 82.8% | 11.1% | 8.8% | 30.2 | 0.926 | 0.617 (n=111) | 0.934 | 0.788 | 20 / 78 |

*Stealthy fooled* = clean-correct, fooled by FGSM, and predicted-class CAM SSIM >= 0.8.
Means are over the subset; ± values in `metrics.json` are 95% normal-approximation CIs (Wilson intervals for rates).
