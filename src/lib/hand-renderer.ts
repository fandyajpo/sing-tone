import { clamp, clamp01 } from "./hand-geometry";
import type { FingerName, Handedness } from "../types/hand";
import { HAND_CONNECTIONS } from "../types/hand";

/** One armed (visibly extended) fingertip, drawn as an interaction marker. */
export interface RenderFingertip {
  x: number;
  y: number;
  /** True while this fingertip is sounding a note. */
  active: boolean;
  /** Extension confidence 0..1, drawn as a partial ring. */
  extension: number;
  label: string | null;
  /** Which finger this is; a sounding marker is tagged T/I/M/R/P underneath. */
  finger?: FingerName;
  /** 1 immediately after a strike, decaying to 0. */
  pulse: number;
  /** active = sounding, detected = confident but not armed, unstable = low trust. */
  tone?: "active" | "detected" | "unstable";
  /** Vertical motion in canvas pixels over recent frames, drawn as a trail. */
  lean?: number;
}

/**
 * One tracked hand. The wireframe answers the question a performer always asks
 * first: is the tracker seeing my hand, and where does it think my fingers are?
 */
export interface RenderHand {
  side: Handedness;
  /** Chip heading, e.g. "Left hand" or "Left · degree". */
  label: string;
  /** Chip status, e.g. "96% · 3 of 5 held". */
  detail: string;
  /** The 21 MediaPipe landmarks in display space. */
  points: ReadonlyArray<{ x: number; y: number }>;
  /** Detection score 0..1, drawn as the chip's lock bar. */
  confidence: number;
}

const SIDE_TONE: Record<Handedness, { rgb: string; solid: string }> = {
  left: { rgb: "69, 99, 255", solid: "#4563ff" },
  right: { rgb: "255, 107, 97", solid: "#ff6b61" },
};

const FINGER_GLYPH: Record<FingerName, string> = {
  thumb: "T",
  index: "I",
  middle: "M",
  ring: "R",
  pinky: "P",
};

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  ember: number;
  drag: number;
}

const MAX_PARTICLES = 96;

function makeParticle(): Particle {
  return { x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, size: 1, ember: 0, drag: 0.9 };
}

/**
 * Draws the tracked hand, fingertip markers, note labels and particles.
 *
 * The wireframe and its chip exist to be read, not played: they tell a
 * performer which hand the tracker has locked, how confident it is, and which
 * finger each marker belongs to. All interaction still happens at exposed
 * fingertips, which carry the rings and the note names.
 */
export class HandVisionRenderer {
  private readonly pool: Particle[] = Array.from({ length: MAX_PARTICLES }, makeParticle);
  private readonly cursor = { index: 0 };
  private trailAccumulator = 0;
  /**
   * Gradients are position-independent when drawn through a translate, so each
   * tone is built once instead of rebuilt for every fingertip on every frame.
   * Creating one costs about 5× a cached fill.
   */
  private readonly glows = new Map<string, CanvasGradient>();
  private trailGradient: CanvasGradient | null = null;
  private alive = 0;

  burst(x: number, y: number, strength: number): void {
    const count = Math.round(6 + strength * 8);
    for (let i = 0; i < count; i += 1) this.spawn(x, y, 1.1, true);
  }

  /** Slow ambient sparks while a fingertip holds a note. */
  emit(x: number, y: number, dt: number): void {
    this.trailAccumulator += dt;
    if (this.trailAccumulator < 0.09) return;
    this.trailAccumulator = 0;
    this.spawn(x, y, 0.34, false);
  }

  private spawn(x: number, y: number, strength: number, energetic: boolean): void {
    const particle = this.pool[this.cursor.index % this.pool.length] ?? makeParticle();
    this.cursor.index += 1;
    if (particle.life <= 0) this.alive += 1;

    const angle = Math.random() * Math.PI * 2;
    const speed = (energetic ? 26 + Math.random() * 70 : 8 + Math.random() * 22) * strength;
    const life = energetic ? 0.55 + Math.random() * 0.7 : 0.9 + Math.random() * 0.8;

    particle.x = x;
    particle.y = y;
    particle.vx = Math.cos(angle) * speed;
    particle.vy = Math.sin(angle) * speed - (energetic ? 12 : 26);
    particle.life = life;
    particle.maxLife = life;
    particle.size = energetic ? 1.1 + Math.random() * 1.5 : 0.7 + Math.random() * 1;
    particle.ember = Math.random();
    particle.drag = energetic ? 0.9 : 0.96;
  }

  update(dt: number): void {
    if (this.alive === 0) return;
    for (const particle of this.pool) {
      if (particle.life <= 0) continue;
      particle.life -= dt;
      if (particle.life <= 0) this.alive -= 1;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vy += 16 * dt;
      const friction = Math.pow(particle.drag, dt * 60);
      particle.vx *= friction;
      particle.vy *= friction;
    }
  }

  draw(
    ctx: CanvasRenderingContext2D,
    tips: readonly RenderFingertip[],
    width: number,
    height: number,
    hands: readonly RenderHand[] = [],
  ): void {
    if (hands.length > 0) {
      ctx.save();
      for (const hand of hands) this.drawSkeleton(ctx, hand);
      ctx.restore();
    }

    ctx.save();
    ctx.globalCompositeOperation = "lighter";

    for (const tip of tips) {
      this.drawHalo(ctx, tip);
    }

    ctx.globalCompositeOperation = "source-over";

    for (const tip of tips) {
      this.drawMarker(ctx, tip, width);
    }

    ctx.globalCompositeOperation = "lighter";
    if (this.alive > 0) this.drawParticles(ctx);
    ctx.restore();

    // Chips last: they are labels and must never sit under a glow.
    for (const hand of hands) this.drawHandChip(ctx, hand, width, height);
  }

  /**
   * A quiet wireframe over the performer's real hand: palm body, bones and five
   * anchor joints. It stays thin and low-contrast so the camera reads as a
   * clean picture of the player, with the notes on top of it.
   */
  private drawSkeleton(ctx: CanvasRenderingContext2D, hand: RenderHand): void {
    const points = hand.points;
    if (points.length < 21) return;
    const tone = SIDE_TONE[hand.side];

    // Palm body: wrist, the four knuckles and the thumb base. These five never
    // cross each other on a real hand, so the fill stays stable.
    const wrist = points[0];
    if (wrist) {
      ctx.fillStyle = `rgba(${tone.rgb}, 0.05)`;
      ctx.beginPath();
      ctx.moveTo(wrist.x, wrist.y);
      for (const index of [5, 9, 13, 17]) {
        const point = points[index];
        if (point) ctx.lineTo(point.x, point.y);
      }
      ctx.closePath();
      ctx.fill();
    }

    // Bones, as one path and one stroke.
    ctx.strokeStyle = `rgba(${tone.rgb}, 0.38)`;
    ctx.lineWidth = 1.3;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    for (const [from, to] of HAND_CONNECTIONS) {
      const a = points[from];
      const b = points[to];
      if (!a || !b) continue;
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();

    // Five joints only: enough to read the pose, too few to clutter the feed.
    ctx.fillStyle = `rgba(${tone.rgb}, 0.72)`;
    for (const index of [0, 5, 9, 13, 17]) {
      const point = points[index];
      if (!point) continue;
      ctx.beginPath();
      ctx.arc(point.x, point.y, index === 0 ? 3.2 : 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /**
   * The wrist chip: hand name, live detection quality and a lock bar. It is the
   * one place that says "tracked" in plain words, so nobody has to infer
   * whether the wireframe is stale.
   */
  private drawHandChip(
    ctx: CanvasRenderingContext2D,
    hand: RenderHand,
    width: number,
    height: number,
  ): void {
    const wrist = hand.points[0];
    if (!wrist) return;
    const tone = SIDE_TONE[hand.side];

    ctx.save();
    ctx.globalCompositeOperation = "source-over";
    ctx.font = "600 9px ui-monospace, SFMono-Regular, Menlo, monospace";
    const title = hand.label.toUpperCase();
    const titleWidth = ctx.measureText(title).width;
    ctx.font = "500 8px ui-monospace, SFMono-Regular, Menlo, monospace";
    const detailWidth = ctx.measureText(hand.detail).width;

    // One compact line: name on the left, live detection on the right.
    const boxWidth = Math.max(88, titleWidth + detailWidth + 24);
    const boxHeight = 25;
    const boxX = clamp(wrist.x - boxWidth / 2, 6, Math.max(6, width - boxWidth - 6));
    const boxY = clamp(wrist.y + 16, 6, Math.max(6, height - boxHeight - 6));

    ctx.fillStyle = "rgba(13, 10, 8, 0.78)";
    drawRoundRect(ctx, boxX, boxY, boxWidth, boxHeight, 3);
    ctx.fill();
    ctx.strokeStyle = `rgba(${tone.rgb}, 0.7)`;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = tone.solid;
    ctx.fillRect(boxX + 1, boxY + 4, 2, boxHeight - 8);

    ctx.font = "600 9px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillStyle = "#f1e8d9";
    ctx.fillText(title, boxX + 9, boxY + 12.5);

    ctx.font = "500 8px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillStyle = "rgba(241, 232, 217, 0.62)";
    ctx.textAlign = "right";
    ctx.fillText(hand.detail, boxX + boxWidth - 8, boxY + 12.5);
    ctx.textAlign = "left";

    const lock = clamp01(hand.confidence);
    const barWidth = boxWidth - 18;
    ctx.fillStyle = "rgba(241, 232, 217, 0.14)";
    ctx.fillRect(boxX + 9, boxY + boxHeight - 4, barWidth, 1.5);
    ctx.fillStyle = `rgba(${tone.rgb}, 0.9)`;
    ctx.fillRect(boxX + 9, boxY + boxHeight - 4, barWidth * lock, 1.5);
    ctx.restore();
  }

  private drawHalo(ctx: CanvasRenderingContext2D, tip: RenderFingertip): void {
    const tone = tip.tone ?? (tip.active ? "active" : "detected");
    const radius = tone === "active" ? 28 : tone === "detected" ? 20 : 16;

    let glow = this.glows.get(tone);
    if (!glow) {
      glow = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
      glow.addColorStop(
        0,
        tone === "active"
          ? "rgba(232, 197, 138, 0.34)"
          : tone === "detected"
            ? "rgba(185, 130, 73, 0.2)"
            : "rgba(169, 155, 136, 0.12)",
      );
      glow.addColorStop(0.5, "rgba(185, 130, 73, 0.07)");
      glow.addColorStop(1, "rgba(185, 130, 73, 0)");
      this.glows.set(tone, glow);
    }

    ctx.save();
    ctx.translate(tip.x, tip.y);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawMarker(
    ctx: CanvasRenderingContext2D,
    tip: RenderFingertip,
    width: number,
  ): void {
    const tone = tip.tone ?? (tip.active ? "active" : "detected");
    const ringRadius = tone === "active" ? 11 : 9;
    const confidence = clamp01(tip.extension);
    const lean = Math.max(-26, Math.min(26, tip.lean ?? 0));

    // Directional trail behind a moving fingertip. One gradient serves every
    // marker: it is built along a fixed axis and scaled to the current lean.
    if (tone === "active" && Math.abs(lean) > 1.5) {
      if (!this.trailGradient) {
        const trail = ctx.createLinearGradient(0, 0, 0, -26);
        trail.addColorStop(0, "rgba(232, 197, 138, 0.35)");
        trail.addColorStop(1, "rgba(232, 197, 138, 0)");
        this.trailGradient = trail;
      }
      ctx.save();
      ctx.translate(tip.x, tip.y);
      ctx.scale(1, (Math.abs(lean) / 26) * (lean < 0 ? -1 : 1));
      ctx.strokeStyle = this.trailGradient;
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(0, -26);
      ctx.lineTo(0, 0);
      ctx.stroke();
      ctx.restore();
    }

    // Faint full ring.
    ctx.strokeStyle = "rgba(232, 197, 138, 0.18)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, ringRadius, 0, Math.PI * 2);
    ctx.stroke();

    // Extension confidence arc: a fingertip that is only just armed reads short.
    ctx.strokeStyle =
      tone === "active"
        ? "rgba(232, 197, 138, 0.95)"
        : tone === "detected"
          ? "rgba(185, 130, 73, 0.75)"
          : "rgba(169, 155, 136, 0.5)";
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.arc(
      tip.x,
      tip.y,
      ringRadius,
      -Math.PI / 2,
      -Math.PI / 2 + Math.PI * 2 * confidence,
    );
    ctx.stroke();

    if (tip.active && tip.pulse > 0) {
      const spread = 1 - tip.pulse;
      ctx.strokeStyle = `rgba(232, 197, 138, ${0.3 * tip.pulse})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, 8 + spread * 22, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle =
      tone === "active"
        ? "#f1e8d9"
        : tone === "detected"
          ? "rgba(185, 130, 73, 0.9)"
          : "rgba(169, 155, 136, 0.7)";
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, tone === "active" ? 3.4 : 2.4, 0, Math.PI * 2);
    ctx.fill();

    // Only a sounding fingertip is labelled; quiet fingers stay unadorned so
    // the camera picture keeps breathing room.
    if (tip.finger && tone === "active") {
      drawFingerTag(ctx, tip.x, tip.y + ringRadius + 9, FINGER_GLYPH[tip.finger]);
    }

    if (tip.label) {
      drawNoteLabel(ctx, tip.x, tip.y, tip.label, width);
    }
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    for (const particle of this.pool) {
      if (particle.life <= 0) continue;
      const alpha = clamp01(particle.life / particle.maxLife);
      const r = Math.round(214 + particle.ember * 18);
      const g = Math.round(150 + (1 - particle.ember) * 47);
      const b = Math.round(93 + particle.ember * 35);
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha * 0.42})`;
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, particle.size * (0.5 + alpha * 0.9), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawFingerTag(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  glyph: string,
): void {
  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  ctx.font = "600 8px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(13, 10, 8, 0.6)";
  ctx.fillText(glyph, x, y + 0.8);
  ctx.fillStyle = "rgba(241, 232, 217, 0.9)";
  ctx.fillText(glyph, x, y);
  ctx.restore();
}

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawNoteLabel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  label: string,
  width: number,
): void {
  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";

  const textWidth = ctx.measureText(label).width;
  const boxX = clamp(x + 14, 6, Math.max(6, width - textWidth - 18));
  const boxY = clamp(y - 27, 8, Number.POSITIVE_INFINITY);

  ctx.fillStyle = "rgba(25, 22, 19, 0.84)";
  drawRoundRect(ctx, boxX - 5, boxY, textWidth + 10, 15, 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(214, 164, 93, 0.6)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = "#f1e8d9";
  ctx.fillText(label, boxX, boxY + 10.6);
  ctx.restore();
}
