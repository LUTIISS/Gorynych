import type { Matrix } from "../biscuit";
import { photo, type Program, programOf, sheet } from "./gl";
import * as steps from "./oven.glsl";

const SIZE = 1024;
/** Points in a centimetre: the plane of 1000 by 1000 is 11.2 of them wide. */
const CM = SIZE / 11.2;
/** The height needs no more than this. */
const HEIGHT_SIZE = 640;

interface Shape {
  d: string;
  matrix?: Matrix;
}

/** On the front: icing, in the colour of the drawing. */
export interface Pouring extends Shape {
  color: string;
  isPale?: boolean;
  /** In centimetres. */
  thick: number;
}
type Ladle = Pouring & { sugar: readonly [number, number, number] };

/** Into the back: a shape, or letters whose line begins at 0. */
export type Pressed = Shape | { letters: string; font: string; matrix: Matrix };

export type Dough = Record<"front" | "frontRelief" | "height" | "back" | "backRelief", TexImageSource>;
export type Baked = Record<keyof Dough, WebGLTexture>;

export interface Oven {
  /** What is poured on it from below to above, what is pressed into its back, and by how many sixteenths its dough is turned. */
  bake(front: readonly Ladle[], back: readonly Pressed[], sixteenths: number): Baked;
  forget(baked: Baked): void;
  /** This machine has no graphics chip, or none that is worth the name: a gingerbread would take it seconds, and everything else would stand still. */
  isTooSlow(): boolean;
  /** For its side, which no drawing knows. */
  crust: WebGLTexture;
}

/**
 * Bakes a deed out of its flat drawing, on the graphics chip and in a blink: every colour is a pour of icing that rounds off at its edge, every letter on the
 * back is pressed into the dough. So one more deed is one more drawing, and nobody has to model it.
 */
export function buildOven(gl: WebGL2RenderingContext, dough: Dough): Oven {
  const programs = Object.fromEntries(Object.entries(steps).map(([name, source]) => [name, programOf(gl, source)])) as Record<keyof typeof steps, Program>;
  const raw = Object.fromEntries(Object.entries(dough).map(([name, picture]) => [name, photo(gl, picture, { edge: name.endsWith("Relief") ? "repeats" : "ends" })])) as Baked;
  const frame = gl.createFramebuffer();
  const [masks, half, soft, ice, said] = [0, 1, 2, 3, 4].map(() => sheet(gl, SIZE)) as [WebGLTexture, WebGLTexture, WebGLTexture, WebGLTexture, WebGLTexture];
  // Ten bits are enough for a height, and every chip can paint on this one.
  const high = sheet(gl, SIZE, 1, gl.RGB10_A2);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const pen = canvas.getContext("2d")!;

  function aim(targets: readonly WebGLTexture[], size: number) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    for (const place of [0, 1]) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + place, gl.TEXTURE_2D, targets[place] ?? null, 0);
    gl.drawBuffers(targets.map((_, place) => gl.COLOR_ATTACHMENT0 + place));
    gl.viewport(0, 0, size, size);
  }

  function run(step: keyof typeof steps, targets: readonly WebGLTexture[], numbers: Record<string, number | readonly number[]>, sources: Record<string, WebGLTexture>, size = SIZE) {
    const { use, at } = programs[step];
    use();
    aim(targets, size);
    gl.uniform1f(at("size"), size);
    for (const [place, [name, source]] of Object.entries(sources).entries()) {
      gl.activeTexture(gl.TEXTURE0 + place);
      gl.bindTexture(gl.TEXTURE_2D, source);
      gl.uniform1i(at(name), place);
    }
    for (const [name, value] of Object.entries(numbers)) {
      if (typeof value === "number") gl.uniform1f(at(name), value);
      else if (value.length === 2) gl.uniform2fv(at(name), value);
      else gl.uniform4fv(at(name), value);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Up to three drawings at once, one in each colour, so blurred that every point knows how deep it lies. */
  function press(drawings: readonly (readonly Pressed[])[], strength: number, push: number, target: WebGLTexture, isMirrored = false) {
    const scale = SIZE / 1000;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.globalCompositeOperation = "source-over";
    pen.fillStyle = "#000";
    pen.fillRect(0, 0, SIZE, SIZE);
    pen.globalCompositeOperation = "lighter";
    for (const [place, shapes] of drawings.entries()) {
      pen.fillStyle = ["#f00", "#0f0", "#00f"][place]!;
      for (const shape of shapes) {
        pen.setTransform(isMirrored ? -scale : scale, 0, 0, scale, SIZE / 2, SIZE / 2);
        if (shape.matrix) pen.transform(...shape.matrix);
        if ("d" in shape) {
          pen.fill(new Path2D(shape.d), "evenodd");
        } else {
          pen.font = shape.font;
          pen.fillText(shape.letters, 0, 0);
        }
      }
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, masks);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    const step = 1 / SIZE;
    run("blur", [half], { along: [step, 0], strength, push }, { from: masks, grain: raw.frontRelief });
    run("blur", [target], { along: [0, step], strength, push: 0 }, { from: half, grain: raw.frontRelief });
  }

  function ladleOut(front: readonly Ladle[]) {
    const strength = 0.055 * CM;
    aim([ice, high], SIZE);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    for (let first = 0; first < front.length; first += 3) {
      const some = front.slice(first, first + 3);
      press(some.map((one) => [one]), strength, 0.004, soft);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      for (const [place, { sugar, isPale, thick }] of some.entries()) {
        const pick = [0, 1, 2, 3].map((channel) => Number(channel === place));
        run("pour", [ice, high], { pick, tone: [...sugar, isPale ? 0.5 : 1], strength, thick: thick / 0.25, edge: 0.095 * CM }, { masks: soft, grain: raw.frontRelief });
      }
      gl.disable(gl.BLEND);
    }
  }

  return {
    crust: raw.front,
    bake(front, back, sixteenths) {
      gl.disable(gl.BLEND);
      ladleOut(front);
      const strength = 0.022 * CM;
      press([back], strength, 0.0016, said, true);
      const turn = [Math.cos((sixteenths * Math.PI) / 8), Math.sin((sixteenths * Math.PI) / 8)];
      const levels = Math.log2(SIZE) + 1;
      const baked: Baked = {
        front: sheet(gl, SIZE, levels),
        frontRelief: sheet(gl, SIZE, levels, gl.RGBA8, "repeats"),
        height: sheet(gl, HEIGHT_SIZE, 9),
        back: sheet(gl, SIZE, levels),
        backRelief: sheet(gl, SIZE, levels, gl.RGBA8, "repeats"),
      };
      run("front", [baked.front], { turn }, { dough: raw.front, ice });
      run("frontRelief", [baked.frontRelief], { turn }, { dough: raw.frontRelief, ice, high });
      run("height", [baked.height], { turn, strength }, { dough: raw.height, ice, high, said }, HEIGHT_SIZE);
      run("back", [baked.back], { turn, strength }, { dough: raw.back, said });
      run("backRelief", [baked.backRelief], { turn, strength }, { dough: raw.backRelief, said });
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.activeTexture(gl.TEXTURE0);
      for (const one of Object.values(baked)) {
        gl.bindTexture(gl.TEXTURE_2D, one);
        gl.generateMipmap(gl.TEXTURE_2D);
      }
      return baked;
    },
    forget: (baked) => Object.values(baked).forEach((one) => gl.deleteTexture(one)),
    isTooSlow() {
      const tries = Array.from({ length: 3 }, (_, round) => {
        const start = performance.now();
        // The first round is for the browser, which only now gets the shader ready.
        for (let one = 0; one < (round ? 8 : 1); one++) run("blur", [half], { along: [1 / SIZE, 0], strength: 5, push: 0 }, { from: raw.front, grain: raw.frontRelief }, SIZE / 2);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        return performance.now() - start;
      });
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      // Fifty million looks at a picture: a few milliseconds for any graphics chip.
      return Math.min(...tries.slice(1)) > 60;
    },
  };
}
