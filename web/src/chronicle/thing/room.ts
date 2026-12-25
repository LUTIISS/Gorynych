/*
 * The light of the room in which the table stands. It is a real one, with one round window: "Church Museum Table" from Poly Haven (CC0). The table and the
 * dough in ./photos were rendered with Blender in that room, and these numbers were measured in its panorama, so whatever is held over the table is lit by
 * the same window as the table itself.
 */

/** Towards the window, its colour in the units of the photograph, and half of the angle under which it is seen. */
export const SUN = [-0.742966, -0.270553, 0.612211] as const;
export const GLOW = [8.44007, 8.35933, 7.45529] as const;
export const HALF_ANGLE = 0.0828334;
/** So far the panorama is turned. */
export const SPIN = 2.164208;
/** What comes from everywhere else, as nine spherical harmonics of red, green and blue. */
export const AROUND = [
  [4.269289, 2.640031, 1.902415],
  [0.099499, 0.039415, -0.063449],
  [-0.790009, -0.056042, 0.399147],
  [-1.356238, -1.198133, -1.176323],
  [0.23034, 0.173756, 0.164911],
  [-0.411743, -0.321719, -0.271423],
  [0.348128, 0.158353, 0.082491],
  [-0.575919, -0.416009, -0.398304],
  [0.292626, 0.236081, 0.242319],
] as const;
