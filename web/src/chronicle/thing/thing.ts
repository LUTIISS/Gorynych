import { AHEAD, EYE, type Home, meets, type Panel, RIGHT, type Sight, sightOf, type Stand, standOf, UP } from "./eye";
import { filmOf, photo, programOf, readFilm } from "./gl";
import { coloring } from "./icing";
import { type Baked, buildOven, type Pouring, type Pressed } from "./oven";
import type { Photos } from "./photos";
import { beginning, bite, goHome, isMoving, type Pose, release, sideOf, sizeOf, step, turnOver } from "./pose";
import { AROUND, GLOW, HALF_ANGLE, SPIN, SUN } from "./room";
import { picture } from "./thing.glsl";

export interface Recipe {
  front: readonly Pouring[];
  back: readonly Pressed[];
  /** By how many sixteenths its dough is turned, so that no two of them have the same cracks in the same place. */
  sixteenths: number;
}

/** Points of the window of the browser, as a pointer and a rectangle of the page say them. */
type Box = Pick<DOMRectReadOnly, "left" | "top" | "width" | "height">;

export interface Thing {
  /** It lies over the whole page. */
  canvas: HTMLCanvasElement;
  /** Where the window with the table is. */
  fit(box: Box, corner: number): void;
  /** Takes it from its place on the page. */
  open(home: Box, recipe: Recipe, how: Manner): void;
  close(home: Box, then: () => void): void;
  /** Its place on the page has moved meanwhile. */
  follow(home: Box): void;
  isInTheHand(): boolean;
  isUnder(x: number, y: number): boolean;
  grab(): void;
  turnTo(yaw: number, pitch: number): void;
  letGo(yawSpeed: number, pitchSpeed: number): void;
  bite(x: number, y: number): void;
  /** An arrow key: to the left, to the right, or let go. */
  push(way: -1 | 0 | 1): void;
  turnOver(): void;
  /** Its face on the table, as somebody would photograph it: whole, with nothing on it that is only the person's. */
  photograph(wide: number, high: number): HTMLCanvasElement;
  readonly pose: Readonly<Pose>;
  end(): void;
}

interface Manner {
  /** How it is tilted in its place under the pointer. */
  lean: readonly [yaw: number, pitch: number];
  /** For whoever does not want anything to move: it is there at once, and gone at once. */
  isStill: boolean;
  /** Another side looks at the person: 1 is the back. */
  onSide(side: 0 | 1): void;
}

/** While it lies still the same picture is drawn again and again, moved by a part of a point, and the mean of all has no steps at its edges. */
const SPOTS = [[0, 0], [0.25, -0.25], [-0.375, 0.125], [0.125, 0.375], [-0.125, -0.375], [0.375, 0], [-0.25, 0.3125], [0.0625, -0.125]] as const;
/** The longest step that is still computed as motion: whoever comes back to the page after a while finds it where it was. */
const LONGEST = 0.12;
const FINE = 0.009;
/** A machine that needs longer than this for a picture, twice one after the other, gets fewer points to compute while something moves. */
const LATE = 90;
const LESS = 0.6;
const LEAST = 0.36;

/** Everything a picture of it depends on. */
interface Scene {
  panel: Panel;
  sight: Sight;
  stand: Stand;
  /** So many points of the picture for one of the page. */
  sharp: number;
  /** How much of the table is there already. */
  shown: number;
  bites: Pose["bites"];
}

const eased = (value: number) => {
  const part = Math.min(1, Math.max(0, value));
  return part * part * (3 - 2 * part);
};

/**
 * A deed as a thing: it leaves its place on the page, is held over a table, can be turned and bitten, and goes back. Nothing is drawn while nothing moves.
 * Without a graphics chip there is none, and the page tells the same in words.
 */
export function buildThing({ dough, table, shade, room, colors: film }: Photos): Thing | undefined {
  const canvas = document.createElement("canvas");
  // Without a graphics chip a browser computes every point by itself. Not every one says so when it is asked, so the oven tries as well.
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, preserveDrawingBuffer: true, powerPreference: "low-power", failIfMajorPerformanceCaveat: true });
  if (!gl) return undefined;
  const oven = buildOven(gl, dough);
  if (oven.isTooSlow()) {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return undefined;
  }
  const program = programOf(gl, picture);
  const { at } = program;
  const still = { table: photo(gl, table, { isUpright: true }), shade: photo(gl, shade, { isUpright: true }), room: photo(gl, room, { isUpright: true, across: "repeats" }) };
  const steps = readFilm(film);
  const cube = filmOf(gl, steps);
  const sugarOf = coloring(steps);
  program.use();
  for (const [name, value] of Object.entries({ eye: EYE, ahead: AHEAD, right: RIGHT, up: UP, sun: SUN, glow: GLOW, around: AROUND.flat() })) gl.uniform3fv(at(name), [...value]);
  gl.uniform1f(at("wide"), Math.tan(HALF_ANGLE));
  gl.uniform1f(at("spin"), SPIN);

  const pose = beginning([0, 0], true);
  let isStill = false;
  let onSide: Manner["onSide"] = () => {};
  let baked: Baked | undefined;
  let home: Home = { x: 0, y: 0, size: 1 };
  let panel: Panel = { x: 0, y: 0, wide: 1, high: 1, corner: 0 };
  let sight: Sight = sightOf(panel);
  let stand: Stand = standOf(pose, home, panel, sight);
  let side: 0 | 1 = 0;
  let sharp = 1;
  let pace = 1;
  let late = 0;
  let frame = 0;
  let last = 0;
  // How often the picture that lies still was drawn already.
  let drawn = 0;
  let atHome: (() => void) | undefined;

  const tell = () => {
    const now = sideOf(pose);
    if (now === side) return;
    side = now;
    onSide(side);
  };
  /** Points of the page count from above, and those of the picture from below. */
  const fromBelow = (y: number) => canvas.getBoundingClientRect().bottom - y;
  const homeOf = ({ left, top, width, height }: Box): Home => ({ x: left + width / 2 - canvas.getBoundingClientRect().left, y: fromBelow(top + height / 2), size: width * 0.484 });

  /** As many points as the screen has, and fewer for a machine that does not keep up. */
  function sharpen(moves: boolean) {
    const most = Math.min(2, window.devicePixelRatio || 1);
    sharp = moves ? most * pace : pace < 1 ? Math.min(most, 1) : most;
    const { width, height } = canvas.getBoundingClientRect();
    const [wide, high] = [Math.round(width * sharp), Math.round(height * sharp)];
    if (canvas.width !== wide || canvas.height !== high) Object.assign(canvas, { width: wide, height: high });
  }

  function keepUp(took: number) {
    late = took > LATE ? late + 1 : 0;
    if (late < 2) return;
    pace = Math.max(LEAST, pace * LESS);
    late = 0;
  }

  function wake() {
    if (baked) frame ||= requestAnimationFrame(draw);
  }

  function draw(now: number) {
    frame = 0;
    if (last && isMoving(pose)) keepUp(now - last);
    const time = Math.min(LONGEST, last ? (now - last) / 1000 : 0.016);
    const steps = Math.ceil(time / FINE);
    last = now;
    for (let one = 0; one < steps; one++) step(pose, time / steps, isStill);
    tell();
    if (!pose.goal && pose.out <= 0.0015) {
      wipe();
      last = 0;
      const then = atHome;
      atHome = undefined;
      then?.();
      return;
    }
    stand = standOf(pose, home, panel, sight);
    const moves = isMoving(pose);
    if (moves) drawn = 0;
    if (drawn >= (pace < 1 ? 2 : SPOTS.length)) {
      last = 0;
      return;
    }
    if (drawn === 0) sharpen(moves);
    paint(onPage(), drawn);
    if (!moves) drawn += 1;
    wake();
  }

  function wipe() {
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
    gl!.clearColor(0, 0, 0, 0);
    gl!.clear(gl!.COLOR_BUFFER_BIT);
  }

  // The table is there soon after it has left the page, and gone before it has come back to it.
  const onPage = (): Scene => ({ panel, sight, stand, sharp, shown: pose.goal ? eased(pose.out * 1.35 - 0.1) : eased(pose.out * 2.4 - 1.4), bites: pose.bites });

  function paint({ panel, sight, stand, sharp, shown, bites }: Scene, which: number, target: WebGLFramebuffer | null = null, size: { width: number; height: number } = canvas) {
    if (!gl || !baked) return;
    const { height, front, frontRelief, back, backRelief } = baked;
    program.use();
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, size.width, size.height);
    for (const [place, [name, source]] of Object.entries({ height, front, frontRelief, back, backRelief, ...still, crust: oven.crust }).entries()) {
      gl.activeTexture(gl.TEXTURE0 + place);
      gl.bindTexture(gl.TEXTURE_2D, source);
      gl.uniform1i(at(name), place);
    }
    gl.activeTexture(gl.TEXTURE9);
    gl.bindTexture(gl.TEXTURE_3D, cube);
    gl.uniform1i(at("look"), 9);
    gl.uniform4f(at("panel"), panel.x * sharp, panel.y * sharp, (panel.wide / 2) * sharp, (panel.high / 2) * sharp);
    gl.uniform1f(at("corner"), panel.corner * sharp);
    gl.uniform1f(at("shown"), shown);
    gl.uniform4fv(at("view"), sight.view);
    gl.uniform2fv(at("shift"), SPOTS[which]!);
    gl.uniformMatrix3fv(at("turn"), false, stand.turn);
    gl.uniform3fv(at("at"), stand.at as unknown as number[]);
    gl.uniform4fv(at("bites"), [0, 1, 2, 3].flatMap((one) => { const bitten = bites[one]; return bitten ? [bitten.x, bitten.y, sizeOf(bitten), bitten.seed] : [0, 0, 0, 0]; }));
    if (which > 0) {
      gl.enable(gl.BLEND);
      gl.blendColor(0, 0, 0, 1 / (which + 1));
      gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
  }

  const again = () => {
    drawn = 0;
    wake();
  };

  return {
    canvas,
    pose,
    fit(box, corner) {
      const { left } = canvas.getBoundingClientRect();
      panel = { x: box.left + box.width / 2 - left, y: fromBelow(box.top + box.height / 2), wide: box.width, high: box.height, corner };
      sight = sightOf(panel);
      again();
    },
    open(from, { front, back, sixteenths }, { lean, ...how }) {
      ({ isStill, onSide } = how);
      if (baked) oven.forget(baked);
      baked = oven.bake(front.map((one) => ({ ...one, sugar: sugarOf(one.color) })), back, sixteenths);
      home = homeOf(from);
      Object.assign(pose, beginning(lean, isStill));
      [side, last, atHome] = [0, 0, undefined];
      // Its place on the page is empty from now on, so it has to be there in the same moment.
      stand = standOf(pose, home, panel, sight);
      sharpen(true);
      paint(onPage(), 0);
      again();
    },
    close(to, then) {
      home = homeOf(to);
      atHome = then;
      goHome(pose);
      again();
    },
    follow(to) {
      home = homeOf(to);
      again();
    },
    isInTheHand: () => pose.goal === 1 && pose.out > 0.9,
    isUnder: (x, y) => meets(x - canvas.getBoundingClientRect().left, fromBelow(y), stand, panel, sight).isOn,
    grab() {
      Object.assign(pose, { isHeld: true, yawSpeed: 0, pitchSpeed: 0, rest: undefined });
      again();
    },
    turnTo(yaw, pitch) {
      Object.assign(pose, { yaw, pitch: Math.max(-1.25, Math.min(1.25, pitch)) });
      tell();
      again();
    },
    letGo(yawSpeed, pitchSpeed) {
      release(pose, yawSpeed, pitchSpeed, isStill);
      again();
    },
    bite(x, y) {
      const where = meets(x - canvas.getBoundingClientRect().left, fromBelow(y), stand, panel, sight);
      bite(pose, where.x, where.y, Math.random);
      again();
    },
    push(way) {
      // Where nothing moves an arrow key shows the other side at once.
      if (isStill && way) turnOver(pose, way, isStill);
      else pose.push = isStill ? 0 : way;
      again();
    },
    turnOver() {
      turnOver(pose, 1, isStill);
      again();
    },
    photograph(wide, high) {
      const frame: Panel = { x: wide / 2, y: high / 2, wide, high, corner: 0 };
      const own = sightOf(frame);
      const scene: Scene = { panel: frame, sight: own, stand: standOf({ out: 1, yaw: 0, pitch: 0 }, home, frame, own), sharp: 1, shown: 1, bites: [] };
      const target = gl.createFramebuffer();
      const film = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, film);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, wide, high);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, film);
      for (const which of SPOTS.keys()) paint(scene, which, target, { width: wide, height: high });
      const points = new Uint8ClampedArray(wide * high * 4);
      gl.readPixels(0, 0, wide, high, gl.RGBA, gl.UNSIGNED_BYTE, points);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(target);
      gl.deleteRenderbuffer(film);
      return upright(new ImageData(points, wide, high));
    },
    end() {
      cancelAnimationFrame(frame);
      baked = undefined;
      canvas.remove();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}

/** The chip counts its rows from below. */
function upright(picture: ImageData): HTMLCanvasElement {
  const [below, above] = [document.createElement("canvas"), document.createElement("canvas")];
  for (const one of [below, above]) [one.width, one.height] = [picture.width, picture.height];
  below.getContext("2d")!.putImageData(picture, 0, 0);
  const pen = above.getContext("2d")!;
  pen.scale(1, -1);
  pen.drawImage(below, 0, -picture.height);
  pen.setTransform(1, 0, 0, 1, 0, 0);
  return above;
}
