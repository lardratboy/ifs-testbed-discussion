# The tracer stall, and the integer cell carry

A bug in v3's `traceTower`, found by the trace probe on the base-3 page before any radix change. At radix 4 it would have turned a third of the rays at L=7 into black pixels. v3 still has it, because v3 is kept unchanged on purpose.

## The symptom

On the base-3 page (M1, quick matrix, 5.1M rays), **8,681 rays ran out of the 768-step budget**. All of them were at L=6 or L=7:

| axis | truncated |
|---|---|
| shell subsets | 1,456 |
| Td tetrahedra | 1,416 |
| convex polyhedra | 101 |
| graph-directed | 176 |
| symmetry groups | 3,608 |
| seed scan | 1,924 |

For seed scan: 0 at L=2 and L=4, 245 at L=6, 1,679 at L=7. v3's own comment said plain rule stacks "stay under ~65 steps". These rays use 768.

## What `explain()` showed

```
row #42.0  L=6  pixel [44,17]  dir (−0.026148, −0.739896, −0.672213)
  shader: truncated, 768 steps
  reference: hit cell (687, 151, 485) at t = 3.4868
```

Nothing about this ray is grazing: no direction component is tiny. And the epsilon at L=6 is `2/729 · 1e−3 = 2.7e−6`, while one float step of t near 3.5 is 2.4e−7. So `t += eps` moves t by about 11 float steps. It is not the "epsilon below one float step" failure I predicted in the plan.

## The mechanism

v3 found the ray's cell anew at every step, from the point:

```glsl
vec3 p = o + t * d;
ivec3 c = clamp(ivec3(floor((p * 0.5 + 0.5) * float(S))), ...);
```

After skipping an empty block, it set `t = te + eps`, where `te` is the block's exit. The epsilon moves the point **along axis a by `eps · |d[a]|`**. If the ray leaves the block through an x face and `|d.x|` is small, the point moves in x by only:

```
eps · |d.x| = 2.7e−6 × 0.026 ≈ 7e−8 world  ≈ 2.6e−5 cell (at S = 729)
```

But the point `o + t·d` itself carries float32 rounding of about one float step of `o.x` (≈ 0.98): 6e−8 world, or 2.2e−5 cell. The two are the same size. So `floor()` can return **the cell the ray just left**. `classify()` then names the same empty block, `te` comes out the same, `t = te + eps` is the same, and the loop repeats until the budget runs out. The pixel stays black.

The axis that matters is the *exit* axis, and its direction component can be anywhere from 1 down to about 1e−6. **No epsilon on t fixes this for every ray**: whatever eps you choose, some ray leaves through a face it barely moves along. A larger eps also starts skipping real cells on the other axes.

v3 already knew this for one path. Its exit-solid branch (eye inside material) carries the crossed cell explicitly:

```glsl
// Carry the crossed cell explicitly: near-parallel rays can otherwise
// round back into the same solid cell even after adding an epsilon.
```

The fix is to do the same on **both** paths.

## The fix

[sol-v4-tower-contact-sheet.html](../sol-v4-tower-contact-sheet.html), `traceTower`, the block comment starting "Carry the crossed cell explicitly":

- `cell` is found from the point once, at entry, and then **carried**. On each axis whose block face is crossed at `te`, the next cell is `lo + size` or `lo − 1`, exactly. The other axes come from the point, clamped into the block just left.
- After a **convexity-shortcut** jump (`te` moved past the block exit to a plane), the point is trusted instead, since it is well beyond the block. It is only kept from landing back inside the block it just rejected.
- The loop ends when `t ≥ tExit` or when `cell` leaves `[0, S)`. Both mean the ray left the box.
- The exit-solid path behaves exactly as before.

`traceCPU` (the reference) uses the same carry rule in float64. The trace probe's agreement therefore says the float32 shader and the float64 walk agree up to grazes. It does not say "the shader agrees with itself".

## The numbers

All four rows use the same rays: the quick matrix's trace cases, every row of every axis at L = 2, 4, 6 and 7, three cameras, 64×64 rays.

| page | rays | truncated | graze | bad | steps p50 / p99 / p99.9 / max |
|---|---|---|---|---|---|
| base 3, v3 tracer | 5,111,808 | **8,681** | 2,094 ¹ | 1 ¹ | – / – / 768 / 768 ² |
| base 3, with carry | 5,111,808 | **0** | 196 | 0 | 2 / 26 / 58 / 450 |
| radix 4, v3 tracer (spliced in to measure) | 5,111,808 | **480,794** | 1,642 | 0 | – / – / 768 / 768 |
| radix 4, with carry (the port) | 5,111,808 | **0** | 924 | 0 | 3 / 30 / 60 / 705 |

¹ Measured under the first graze rule (a short chord through the missed cell). The one "bad" ray was the near-parallel graze that led to the shrunken-box rule ([lockstep-verification.md](lockstep-verification.md#c-trace-probe)). The carry also removes most grazes, because a carried cell can't drift back across a face.

² Aggregate percentiles weren't recorded for the two v3-tracer runs. Per axis, the base-3 run had p50 2–3 and p99 20–77, and every axis had a p99.9 or max at the 768 cap.

The radix-4 run without the fix, by level:

| L | rays | truncated | share |
|---|---|---|---|
| 2 | 1,277,952 | 0 | 0 |
| 4 | 1,277,952 | 17 | 0.001% |
| 6 | 1,277,952 | 41,632 | 3.3% |
| 7 | 1,277,952 | 439,145 | **34.4%** |

Radix 4 is hit much harder at the same L because cells are smaller: S = 16384 at L=7 against 2187. That makes `eps · |d[a]|` smaller in cell units against the same float32 rounding of the point. This is the precision cliff ifsandwhats.md §3 predicted ("float precision … runs out around L≈13–14"), arriving early through the epsilon rather than through the cell size. In binary terms, radix-4 L=7 is binary depth 14.

Radix-4 cell **boundaries** are exact dyadic floats (§10.1), but that doesn't save v3's loop. The trouble is the rounded *point* `o + t·d`, not the boundary. The engine's planned `[1,2)³` mantissa trick (§10.1) and integer region-local coordinates (§3) are the long-term answer. The carry is the testbed's answer, and it is enough here.

## How it was measured

- Base 3 before and after: `TESTBED_QUICK=1 node --test test/browser/lockstep.test.js` on the M1 page, before and after the change.
- Radix 4 without the fix: a temp copy of the final page with v3's `traceTower` body spliced in (plus the two probe counters), run through `node test/browser/explain.mjs '{"kind":"trace","full":false}'` with `TESTBED_PAGE` pointing at it, then deleted.

## What v3 still does

v3 is unchanged (decision D2), so its sheet still truncates rays at L=6–7, visible as scattered black pixels at the default 384-step quality. Backporting means copying v4's `traceTower` loop. The function is radix-agnostic. That is your call ([follow-ups.md](follow-ups.md)).
