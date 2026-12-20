---
layout: post
title: "Why Do Deep Networks Need Normalization?"
date: 2026-12-19
categories: [Deep Learning]
description: "Starting from why gradient descent hates mismatched scales, through internal covariate shift, to a BatchNorm forward pass traced step by step."
math: true
toc:
  - title: "Why do we need normalization at all?"
    url: "#why-do-we-need-normalization-at-all"
    children:
      - title: "Why does one shared learning rate struggle?"
        url: "#why-does-one-shared-learning-rate-struggle"
      - title: "What if each weight got its own learning rate?"
        url: "#what-if-each-weight-got-its-own-learning-rate"
  - title: "Why normalize inside the network, not just the inputs?"
    url: "#why-normalize-inside-the-network"
    children:
      - title: "What is internal covariate shift?"
        url: "#what-is-internal-covariate-shift"
  - title: "How does Batch Normalization work?"
    url: "#how-does-batch-normalization-work"
    children:
      - title: "How does it standardize each neuron?"
        url: "#how-does-it-standardize-each-neuron"
      - title: "Doesn't forcing mean 0 and variance 1 hurt the network?"
        url: "#doesnt-forcing-mean-0-variance-1-hurt"
      - title: "If gamma and beta can undo it, why normalize at all?"
        url: "#if-gamma-and-beta-can-undo-it"
  - title: "What does BatchNorm look like step by step?"
    url: "#what-does-batchnorm-look-like-step-by-step"
    children:
      - title: "What comes out of the hidden layer?"
        url: "#what-comes-out-of-the-hidden-layer"
      - title: "What does BatchNorm do to those numbers?"
        url: "#what-does-batchnorm-do-to-those-numbers"
  - title: "Why does BatchNorm actually work?"
    url: "#why-does-batchnorm-actually-work"
    children:
      - title: "Is covariate shift really why it works?"
        url: "#is-covariate-shift-really-why-it-works"
---

Almost every modern network has a normalization layer somewhere in it,
and it's easy to treat that layer as a ritual: add `BatchNorm`, training
gets faster, move on. This post asks why it's there at all. We start with
one tiny linear model to see why gradient descent struggles with
mismatched scales, follow that problem into deep networks, and then push
a small batch through Batch Normalization step by step so every number is
something you can check.

References:

- [Ioffe & Szegedy, *Batch Normalization: Accelerating Deep Network Training by Reducing Internal Covariate Shift* (ICML 2015)](https://arxiv.org/abs/1502.03167).
- [Santurkar, Tsipras, Ilyas & Mądry, *How Does Batch Normalization Help Optimization?* (NeurIPS 2018)](https://arxiv.org/abs/1805.11604).

## Why do we need normalization at all? {#why-do-we-need-normalization-at-all}

Because gradient descent hates wildly different scales.

Imagine predicting house prices from two features:

* `num_bedrooms` ($$x_1$$): ranges from 1 to 5
* `square_feet` ($$x_2$$): ranges from 500 to 5,000

Take a tiny linear model $$\hat{y} = w_1 x_1 + w_2 x_2$$ with squared
error loss:

$$
L(w_1, w_2) = (w_1 x_1 + w_2 x_2 - y)^2
$$

Differentiate with respect to each weight and the feature value lands
directly in the gradient:

$$
\frac{\partial L}{\partial w_1} = 2(\hat{y} - y) \cdot x_1 \qquad \text{vs.} \qquad \frac{\partial L}{\partial w_2} = 2(\hat{y} - y) \cdot x_2
$$

Nudge $$w_2$$ (attached to `square_feet`) by `+0.1` and the prediction
jumps by hundreds; the loss wall in the $$w_2$$ direction is **extremely
steep**. Nudge $$w_1$$ (attached to `num_bedrooms`) by the same `+0.1`
and the prediction barely moves; the loss floor in the $$w_1$$ direction
is **almost flat**.

That mismatch stretches the loss surface into a **long, narrow canyon**
instead of a round bowl. Gradient descent spends most of its time
zigzagging across the steep walls instead of rolling down the length of
the canyon toward the minimum.

<div id="loss-canyon" class="viz" aria-label="Interactive gradient descent on a stretched vs. round loss surface"></div>
<script src="/assets/js/loss-canyon.js" defer></script>
<noscript><p><em>(Interactive plot: enable JavaScript to see gradient descent on the canyon.)</em></p></noscript>

### Why does one shared learning rate struggle? {#why-does-one-shared-learning-rate-struggle}

The problem is that plain gradient descent moves every weight with a
**single shared learning rate** $$\eta$$:

$$
w_1 \leftarrow w_1 - \eta \frac{\partial L}{\partial w_1} \qquad \text{and} \qquad w_2 \leftarrow w_2 - \eta \frac{\partial L}{\partial w_2}
$$

* **Big learning rate:** $$w_1$$ makes progress along the flat floor, but
  $$\eta \cdot \frac{\partial L}{\partial w_2}$$ becomes huge, so $$w_2$$
  overshoots and diverges.
* **Tiny learning rate:** $$w_2$$ stays stable on the steep walls, but
  $$\eta \cdot \frac{\partial L}{\partial w_1}$$ is practically zero, so
  $$w_1$$ barely moves and training takes forever.

No single $$\eta$$ is right for both directions at once.

### What if each weight got its own learning rate? {#what-if-each-weight-got-its-own-learning-rate}

If one shared $$\eta$$ is the problem, the obvious fix is to stop sharing
it: give $$w_1$$ a big learning rate for the flat floor and $$w_2$$ a
small one for the steep walls.

$$
w_1 \leftarrow w_1 - \eta_1 \frac{\partial L}{\partial w_1} \qquad \text{and} \qquad w_2 \leftarrow w_2 - \eta_2 \frac{\partial L}{\partial w_2}, \qquad \eta_1 \gg \eta_2
$$

In this two-weight example that works. Pick $$\eta_1$$ about $$k^2$$
times larger than $$\eta_2$$ (where $$k$$ is the scale mismatch) and the
two directions move at the same pace, as if the canyon had been
rounded off. But hand-tuning one learning rate per weight doesn't scale
to a network with millions of weights, and the right values keep
changing as training moves to different parts of the loss surface.

Choosing those per-weight rates automatically, from each weight's recent
gradient sizes, is the idea behind **adaptive optimizers** such as
AdaGrad, RMSProp, and Adam. Per-weight learning rates are a real
improvement, so why normalize as well?

1. **A per-weight learning rate only changes the step size.** It doesn't
   stop activations from saturating `sigmoid`/`tanh` or growing out of
   control deep inside the network.
2. **Normalization changes the geometry itself.** When every feature
   shares roughly the same scale ($$\mu = 0, \sigma = 1$$), the steep walls
   and flat floor even out into something much closer to a round
   bowl. Then one shared $$\eta$$ works for every direction, and every
   optimizer has an easier job, adaptive or not.

## Why normalize inside the network, not just the inputs? {#why-normalize-inside-the-network}

In classical ML, normalizing the input features once before training is
usually enough. A deep network, though, stacks dozens or hundreds of
layers, each computing $$Z = XW + b$$ and passing the result through a
nonlinearity. Even if $$X$$ starts out nicely normalized, the scale of
the signal can drift as it moves through those layers:

* **Vanishing gradients from huge pre-activations.** When values entering
  `sigmoid` or `tanh` grow large (beyond roughly $$\pm 3$$), the curves
  flatten out, or saturate. On a flat curve the derivative is nearly
  `0`, so the gradient flowing back through that neuron vanishes and
  learning stalls.
* **Exploding gradients from compounding scale.** The same multiplications
  happen in the backward pass: backprop multiplies by each layer's weights
  on the way back, so factors larger than $$1$$ compound in the gradient
  too. Gradients grow geometrically, until updates blow up to `NaN` and
  training diverges.

Normalizing *inside* the forward pass keeps pre-activations near zero,
away from the saturated zones, and keeps their scale from compounding
layer after layer. There's also a third problem, and it's the one
BatchNorm was originally designed to solve.

### What is internal covariate shift? {#what-is-internal-covariate-shift}

Think of a deep network as a relay race between layers:

* Layer 1 ($$W_1$$) takes input $$X$$ and produces $$Z^{(1)}$$.
* Layer 2 ($$W_2$$) takes $$Z^{(1)}$$ and learns to map it to $$Z^{(2)}$$.

During backpropagation, $$W_1$$ and $$W_2$$ are updated *at the same
time*. The moment $$W_1$$ changes, the distribution (mean and variance)
of $$Z^{(1)}$$, which is Layer 2's *input*, shifts. From Layer 2's point
of view it's chasing a moving target: every time it gets good at reading
what Layer 1 sends, Layer 1 changes the center and scale of what it sends
on the next step.

That drift in the distribution of hidden-layer inputs during training is
called **internal covariate shift**.

## How does Batch Normalization work? {#how-does-batch-normalization-work}

Right after a layer computes its linear pre-activation $$Z$$ (usually
before the activation function), BatchNorm does two things for every
neuron (column) independently, using the current mini-batch of $$N$$
examples.

### How does it standardize each neuron? {#how-does-it-standardize-each-neuron}

For each neuron $$j$$, compute the batch mean and variance, then
standardize:

$$
\mu_j = \frac{1}{N} \sum_{i=1}^{N} Z_{i,j}, \qquad \sigma_j^2 = \frac{1}{N} \sum_{i=1}^{N} (Z_{i,j} - \mu_j)^2
$$

$$
\hat{Z}_{i,j} = \frac{Z_{i,j} - \mu_j}{\sqrt{\sigma_j^2 + \epsilon}}
$$

However $$W_1$$ shifts during training, BatchNorm strips out the batch
mean and variance, so each neuron's signal entering the next layer starts
from $$\mu = 0, \sigma = 1$$.

### Doesn't forcing mean 0 and variance 1 hurt the network? {#doesnt-forcing-mean-0-variance-1-hurt}

It can. Pinning every neuron to mean `0` and variance `1` keeps most
inputs to a `sigmoid` inside its nearly linear middle region, and takes
away flexibility from neurons that genuinely need a shifted or wider
range.

So BatchNorm adds two learnable parameters per neuron:

* $$\gamma$$ (gamma) controls the scale, initialized to `1`
* $$\beta$$ (beta) controls the shift, initialized to `0`

$$
Y_{i,j} = \gamma_j \hat{Z}_{i,j} + \beta_j
$$

### If gamma and beta can undo it, why normalize at all? {#if-gamma-and-beta-can-undo-it}

This is the question everyone asks. In principle the network could learn
$$\gamma_j = \sqrt{\sigma_j^2 + \epsilon}$$ and $$\beta_j = \mu_j$$ and
recover the original, unnormalized distribution exactly.

The difference is in *what controls* the distribution:

* **Without BatchNorm:** the distribution entering Layer 2 is dragged
  around by *every weight* in $$W_1$$ and every layer before it, all at
  once.
* **Standardization only:** Layer 2's input $$\hat{Z}$$ is fixed at mean
  `0`, variance `1`. Stable, but too rigid.
* **Standardization plus gamma and beta:** standardization acts like a
  firewall. It strips out the mean and variance drift coming from $$W_1$$,
  so the next layer always starts from a clean, normalized $$\hat{Z}$$.
  Then $$\gamma_j$$ and $$\beta_j$$ — two scalars per neuron, initialized
  at $$(1, 0)$$ and learned directly by backprop — act as decoupled knobs
  that scale and shift the output to whatever range each neuron actually
  needs.

Letting upstream layers dictate that distribution instead is messy: they
mix *feature discovery* with *scale control* in the same weights, so a
small weight update meant to learn a feature can multiply across depth,
push activations into saturation, and force the next layer to chase a
moving target.

In short, normalization separates *what* a layer computes from *how big*
its output is, and gives gradient descent a much cleaner handle on each.

## What does BatchNorm look like step by step? {#what-does-batchnorm-look-like-step-by-step}

Let's trace every number and tensor shape through a tiny network:

* **Batch size:** $$N = 3$$ examples
* **Input:** 2 features, so $$X$$ has shape `(3, 2)`
* **Hidden layer:** 3 neurons, so $$W_1$$ is `(2, 3)` and $$Z^{(1)}$$ is `(3, 3)`

The inputs and first-layer weights (biases left out to keep the
arithmetic short):

$$
\underbrace{X}_{(3 \times 2)} =
\begin{bmatrix} 1 & 2 \\ 3 & 4 \\ 5 & 6 \end{bmatrix}
\qquad
\underbrace{W_1}_{(2 \times 3)} =
\begin{bmatrix} 1 & 0 & 1 \\ 0 & 1 & 1 \end{bmatrix}
$$

### What comes out of the hidden layer? {#what-comes-out-of-the-hidden-layer}

$$
\underbrace{Z^{(1)}}_{(3 \times 3)} = \underbrace{X}_{(3 \times 2)} \; \underbrace{W_1}_{(2 \times 3)}
$$

The inner 2s match (each example has 2 features, and $$W_1$$ has 2 rows),
and the outer numbers give the result: 3 examples by 3 neurons. The easiest way to see it
is one example at a time: each row of $$X$$ is one example, and that row
times $$W_1$$ gives the same example's row of $$Z^{(1)}$$. Each entry is
the row multiplied element-wise with one column of $$W_1$$ and summed.
For the first example, $$[1, 2]$$:

$$
\begin{aligned}
[1, 2] \cdot W_1
&= [1 \cdot 1 + 2 \cdot 0,\ \ 1 \cdot 0 + 2 \cdot 1,\ \ 1 \cdot 1 + 2 \cdot 1] \\
&= [1,\ 2,\ 3]
\end{aligned}
$$

Doing the same for all three examples:

* Example 1: $$[1, 2] \cdot W_1 = [1,\ 2,\ 3]$$
* Example 2: $$[3, 4] \cdot W_1 = [3,\ 4,\ 7]$$
* Example 3: $$[5, 6] \cdot W_1 = [5,\ 6,\ 11]$$

Stacking those rows gives the full matrix:

$$
Z^{(1)} = \begin{bmatrix} 1 & 2 & 3 \\ 3 & 4 & 7 \\ 5 & 6 & 11 \end{bmatrix} \quad (3 \times 3)
$$

Rows are examples; columns are the 3 hidden neurons.

### What does BatchNorm do to those numbers? {#what-does-batchnorm-do-to-those-numbers}

BatchNorm works down each column (`axis=0`): one $$\mu$$ and one
$$\sigma$$ per neuron, computed across the 3 examples in the batch.

**1. Batch mean**, shape `(1, 3)`:

* Neuron 1: $$\frac{1 + 3 + 5}{3} = 3$$
* Neuron 2: $$\frac{2 + 4 + 6}{3} = 4$$
* Neuron 3: $$\frac{3 + 7 + 11}{3} = 7$$

$$
\mu = \begin{bmatrix} 3 & 4 & 7 \end{bmatrix}
$$

**2. Batch variance and standard deviation**, shape `(1, 3)`:

* Neuron 1: $$\frac{(1-3)^2 + (3-3)^2 + (5-3)^2}{3} = \frac{8}{3} \approx 2.667 \implies \sigma_1 \approx 1.633$$
* Neuron 2: $$\frac{(2-4)^2 + (4-4)^2 + (6-4)^2}{3} = \frac{8}{3} \approx 2.667 \implies \sigma_2 \approx 1.633$$
* Neuron 3: $$\frac{(3-7)^2 + (7-7)^2 + (11-7)^2}{3} = \frac{32}{3} \approx 10.667 \implies \sigma_3 \approx 3.266$$

In code, a tiny $$\epsilon$$ such as $$10^{-5}$$ goes inside
$$\sqrt{\sigma^2 + \epsilon}$$ to avoid dividing by zero. We leave it out
here to keep the arithmetic clean.

**3. Standardize**, $$\hat{Z}^{(1)} = \frac{Z^{(1)} - \mu}{\sigma}$$.
$$\mu$$ and $$\sigma$$ are single rows of shape `(1, 3)`, so they are
repeated down all 3 rows (broadcast) and applied element-wise, column by
column. First subtract each column's mean:

$$
\underbrace{\begin{bmatrix} 1 & 2 & 3 \\ 3 & 4 & 7 \\ 5 & 6 & 11 \end{bmatrix}}_{Z^{(1)}\; (3 \times 3)}
-
\underbrace{\begin{bmatrix} 3 & 4 & 7 \\ 3 & 4 & 7 \\ 3 & 4 & 7 \end{bmatrix}}_{\mu\; (1 \times 3),\ \text{repeated}}
=
\underbrace{\begin{bmatrix} -2 & -2 & -4 \\ 0 & 0 & 0 \\ 2 & 2 & 4 \end{bmatrix}}_{(3 \times 3)}
$$

Then divide each column by its own $$\sigma = [1.633,\ 1.633,\ 3.266]$$
($$\frac{-2}{1.633} \approx -1.225$$ and $$\frac{-4}{3.266} \approx -1.225$$):

$$
\underbrace{\hat{Z}^{(1)}}_{(3 \times 3)} = \begin{bmatrix} -1.225 & -1.225 & -1.225 \\ 0 & 0 & 0 \\ 1.225 & 1.225 & 1.225 \end{bmatrix}
$$

Check any column: the mean is `0`, and the variance is
$$\frac{1.5 + 0 + 1.5}{3} = 1$$. Notice that neuron 3 had twice the
spread of the other two, and after standardizing that difference is
gone. This is scale invariance, which turns out to be the key to why
BatchNorm works (more on that below): if $$W_1$$ had
produced columns ten times larger, or shifted by a hundred,
$$\hat{Z}^{(1)}$$ would come out exactly the same.

**4. Scale and shift**, $$Y^{(1)} = \gamma \odot \hat{Z}^{(1)} + \beta$$.
This is not a matrix multiplication. Like $$\mu$$ and $$\sigma$$,
$$\gamma$$ and $$\beta$$ are rows of shape `(1, 3)`, one value per
neuron, repeated down every row and applied element-wise ($$\odot$$):

$$
\underbrace{Y^{(1)}}_{(3 \times 3)} = \underbrace{\gamma}_{(1 \times 3)} \odot \underbrace{\hat{Z}^{(1)}}_{(3 \times 3)} + \underbrace{\beta}_{(1 \times 3)}
$$

At initialization $$\gamma = [1, 1, 1]$$ and $$\beta = [0, 0, 0]$$, so
on the first pass $$Y^{(1)} = \hat{Z}^{(1)}$$. To see what they do once
training has moved them, say to $$\gamma = [2, 1, 0.5]$$ and
$$\beta = [1, 0, -1]$$:

Both rows get broadcast into `(3, 3)` matrices. First $$\gamma$$, then
$$\beta$$:

$$
\gamma =
\begin{bmatrix} 2 & 1 & 0.5 \\ 2 & 1 & 0.5 \\ 2 & 1 & 0.5 \end{bmatrix}
\qquad
\beta =
\begin{bmatrix} 1 & 0 & -1 \\ 1 & 0 & -1 \\ 1 & 0 & -1 \end{bmatrix}
$$

Now multiply element-wise and add:

$$
\begin{aligned}
\gamma \odot \hat{Z}^{(1)} &=
\begin{bmatrix} -2.45 & -1.225 & -0.613 \\ 0 & 0 & 0 \\ 2.45 & 1.225 & 0.613 \end{bmatrix}
\\
\underbrace{Y^{(1)}}_{(3 \times 3)} &=
\begin{bmatrix} -1.45 & -1.225 & -1.613 \\ 1 & 0 & -1 \\ 3.45 & 1.225 & -0.388 \end{bmatrix}
\end{aligned}
$$

Each column now has its own center and spread: neuron 1 has mean
$$\beta_1 = 1$$ and twice the spread, neuron 2 is unchanged, and neuron
3 has mean $$-1$$ and half the spread. The shape stays `(3, 3)`
throughout, and this $$Y^{(1)}$$ is what the next layer receives.

## Why does BatchNorm actually work? {#why-does-batchnorm-actually-work}

We've now seen exactly what BatchNorm computes. The
[original BatchNorm paper](https://arxiv.org/abs/1502.03167) said it
works by reducing internal covariate shift, but later research tells a
different story.

### Is covariate shift really why it works? {#is-covariate-shift-really-why-it-works}

Probably not, or at least not mainly.
[How Does Batch Normalization Help Optimization?](https://arxiv.org/abs/1805.11604)
tested this directly. Each noisy layer still ran normal BatchNorm first
(subtract $$\mu$$, divide by $$\sigma$$, apply $$\gamma$$ and $$\beta$$),
and only then was its output shifted and scaled by random amounts drawn
fresh at every training step. That re-introduced covariate shift on
purpose: the next layer's input distribution now jumped around every
step. Yet the networks still trained about as well as with standard
BatchNorm, and far better than without it.

Losing the stable distribution didn't matter; keeping the division by
$$\sigma$$ did. The paper's explanation is that BatchNorm makes the
**optimization landscape smoother**: the loss and its gradients change
more gradually (better Lipschitz behavior). With more predictable
gradients, gradient descent can take larger steps without exploding or
stalling. Internal covariate shift is still a useful way to *picture*
what BatchNorm does, but the smoother landscape is the better
explanation of *why* it helps.

So where does the smoothness come from? From dividing by $$\sigma$$,
twice over. First, it makes the layer's output scale-invariant: if
$$W_1$$ doubles, $$Z$$ and $$\sigma$$ double together, and $$\hat{Z}$$
doesn't change at all, so the steep canyon walls that scale mismatches
build simply stop depending on the weights. Second, it divides the
backward gradient by $$\sigma$$, so a layer whose activations grow too
large automatically gets smaller updates. With the sharp walls gone and
gradients self-limiting, the gradient at your current point stays a good
guide a few steps away, which is why a larger learning rate suddenly
works.

$$\gamma$$ and $$\beta$$ are not the source of any of this; they only
restore the flexibility standardization takes away. The noise experiment
fits the same story: noise added *after* the division makes the input
jumpy but never makes the loss more sensitive to the weights. In effect,
BatchNorm repeats the input-normalization fix at every layer, on every
batch, so mismatched scales inside the network can never rebuild the
canyon.

---

We started by asking why normalization is everywhere. The answer begins
with one shared learning rate: mismatched scales turn the loss surface
into a canyon where any single $$\eta$$ either explodes in one direction
or stalls in another. Normalizing inputs fixes that once, but inside a
deep network the scale keeps drifting, saturating activations and
compounding layer by layer.

BatchNorm resets each neuron to mean `0` and variance `1` across the
batch, then hands control of the scale and shift back to the network
through $$\gamma$$ and $$\beta$$. The original story was internal
covariate shift; the better-supported one is a smoother loss landscape.
Either way, the worked example shows the mechanism: one $$\mu$$ and one
$$\sigma$$ per column, and whatever $$W_1$$ does to the center and spread
of its outputs, the next layer never has to chase it.

If you want to go further, the [Batch Normalization playlist by ML For
Nerds](https://www.youtube.com/watch?v=OGQ0qBD6qFw&list=PL1u-h-YIOL0vd6_jKHmIxPFT5UI8VMYyR&index=4)
covers the backward pass on a computational graph and inference-time
moving averages.
