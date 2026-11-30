import { describe, it, expect, vi } from "vitest";
import { Mesh, ParticleContainer, Sprite, BufferImageSource } from "pixi.js";
import { Effect, type CodeLayer, type CodeLayerSlot } from "../../src/index.js";
import { PixiParticleRenderer } from "../../src/pixi/renderer.js";
import { makeDoc, makeLayer } from "../format/_helpers.js";

function codeLayer(over: Partial<CodeLayer> = {}): CodeLayer {
  return {
    id: "c1",
    name: "code",
    kind: "code",
    enabled: true,
    blend: "screen",
    offset: { x: 5, y: -7 },
    source: "function draw(p, t, ctx) {}",
    width: 8,
    height: 4,
    scale: 3,
    ...over,
  };
}

const rgba = (w: number, h: number, v = 200) => new Uint8ClampedArray(w * h * 4).fill(v);

describe("PixiParticleRenderer — code layer sprite (phase 18)", () => {
  it("code slot becomes a Sprite with nearest scaleMode and layer blend", () => {
    const fx = new Effect(makeDoc({ layers: [codeLayer()] }));
    fx.setEmitterPosition(10, 20);
    fx.step(1 / 60);
    const r = new PixiParticleRenderer(fx);
    const s = r.viewForLayer(0) as Sprite;
    expect(s).toBeInstanceOf(Sprite);
    expect(s.texture.source).toBeInstanceOf(BufferImageSource);
    expect(s.texture.source.scaleMode).toBe("nearest");
    expect(s.texture.source.alphaMode).toBe("premultiply-alpha-on-upload");
    expect(s.texture.source.width).toBe(8);
    expect(s.texture.source.height).toBe(4);
    expect(s.blendMode).toBe("screen");
    expect(s.anchor.x).toBe(0.5);
    expect(s.anchor.y).toBe(0.5);

    // Empty buffer hides the sprite.
    r.sync();
    expect(s.renderable).toBe(false);

    fx.codeSlots()[0]!.setBuffer(rgba(8, 4));
    r.sync();
    expect(s.renderable).toBe(true);
    expect(s.width).toBeCloseTo(24, 9);
    expect(s.height).toBeCloseTo(12, 9);
    expect([s.position.x, s.position.y]).toEqual([15, 13]); // emitter (10,20) + offset (5,-7)
    expect(s.tint).toBe(0xffffff);
    expect(s.alpha).toBe(1);

    fx.codeSlots()[0]!.clearBuffer();
    r.sync();
    expect(s.renderable).toBe(false);
    r.destroy();
  });

  it("tint and alpha come from the slot multipliers; a disabled layer stays hidden", () => {
    const doc = makeDoc({
      params: [
        { kind: "scalar", name: "fade", default: 0.5, min: 0, max: 1 },
        { kind: "color", name: "hue", default: { r: 1, g: 0, b: 0, a: 0.5 } },
      ],
      layers: [codeLayer({ tintParam: "hue", opacityParam: "fade" }), codeLayer({ id: "c2", enabled: false })],
    });
    const fx = new Effect(doc);
    const r = new PixiParticleRenderer(fx);
    for (const slot of fx.codeSlots()) slot.setBuffer(rgba(8, 4));
    r.sync();
    const s = r.viewForLayer(0) as Sprite;
    expect(s.tint).toBe(0xff0000);
    expect(s.alpha).toBeCloseTo(0.25, 9); // tint alpha 0.5 x opacity 0.5
    expect(r.viewForLayer(1)!.renderable).toBe(false);
    r.destroy();
  });

  it("sync uploads only on version change", () => {
    const fx = new Effect(makeDoc({ layers: [codeLayer()] }));
    const r = new PixiParticleRenderer(fx);
    const s = r.viewForLayer(0) as Sprite;
    const slot: CodeLayerSlot = fx.codeSlots()[0]!;
    slot.setBuffer(rgba(8, 4));
    const spy = vi.spyOn(s.texture.source, "update");
    r.sync();
    expect(spy).toHaveBeenCalledTimes(1);
    r.sync();
    r.sync();
    expect(spy).toHaveBeenCalledTimes(1);
    const next = rgba(8, 4, 9);
    slot.setBuffer(next);
    r.sync();
    expect(spy).toHaveBeenCalledTimes(2);
    expect((s.texture.source as BufferImageSource).resource).toBe(next);
    r.destroy();
  });

  it("sprite order follows document order between emitter containers", () => {
    const fx = new Effect(makeDoc({ layers: [makeLayer({ id: "a" }), codeLayer(), makeLayer({ id: "b" })] }));
    const r = new PixiParticleRenderer(fx);
    const a = r.viewForLayer(0);
    const s = r.viewForLayer(1);
    const b = r.viewForLayer(2);
    expect(a).toBeInstanceOf(ParticleContainer);
    expect(s).toBeInstanceOf(Sprite);
    expect(b).toBeInstanceOf(ParticleContainer);
    expect(r.container.children).toEqual([a, s, b]);
    // Emitter layers still render around the slot.
    for (let i = 0; i < 10; i++) fx.step(1 / 60);
    r.sync();
    expect((b as ParticleContainer).particleChildren.length).toBeGreaterThan(0);
    r.destroy();
  });

  it("viewForLayer on a trail layer holds both the ribbon and the particles", () => {
    const trail = makeLayer({
      id: "t",
      trail: { mode: "connect", maxPoints: 8, minVertexDistance: 2, width: { mode: "constant", value: 5 }, color: null },
    });
    const r = new PixiParticleRenderer(new Effect(makeDoc({ layers: [trail, makeLayer({ id: "p" })] })));
    const root = r.viewForLayer(0)!;
    expect(root).not.toBeInstanceOf(ParticleContainer);
    expect(root.children.length).toBe(2);
    expect(root.children[0]).toBeInstanceOf(Mesh); // ribbon behind the sprites
    expect(root.children[1]).toBeInstanceOf(ParticleContainer);
    // One root per layer, so hiding layer i hides exactly that layer.
    expect(r.container.children).toEqual([root, r.viewForLayer(1)]);
    expect(r.viewForLayer(1)).toBeInstanceOf(ParticleContainer);
    expect(r.viewForLayer(2)).toBeUndefined();
    r.destroy();
  });

  it("sync never overrides a host-hidden code root (solo), and still gates on buffer and enabled", () => {
    const fx = new Effect(
      makeDoc({ layers: [codeLayer(), codeLayer({ id: "c2" }), codeLayer({ id: "c3", enabled: false })] }),
    );
    const r = new PixiParticleRenderer(fx);
    const [s1, s2, s3] = fx.codeSlots();
    s1!.setBuffer(rgba(8, 4));
    s3!.setBuffer(rgba(8, 4));
    const hidden = r.viewForLayer(0)!;
    hidden.visible = false; // editor solo hides layer 0
    r.sync();
    r.sync();
    expect(hidden.visible).toBe(false); // still hidden after sync
    expect(hidden.renderable).toBe(true); // buffer present: renders once the host shows it
    // Buffer-less and disabled layers do not render, while staying host-visible.
    expect(s2!.buffer).toBeNull();
    expect(r.viewForLayer(1)!.visible).toBe(true);
    expect(r.viewForLayer(1)!.renderable).toBe(false);
    expect(r.viewForLayer(2)!.visible).toBe(true);
    expect(r.viewForLayer(2)!.renderable).toBe(false);
    r.destroy();
  });
});
