// The colours of Collie's figures (sprites.ts), one for each letter of a drawing. The animals keep their own, like a coat,
// in every theme. Hats and signs stand against the page, so they take the theme's.

/** The same everywhere. */
export const COAT: Record<string, string> = {
  W: "#f6f2ea", w: "#dfdcd8", s: "#b4b8c9", // wool
  F: "#7d8bab", f: "#5d6a88", L: "#5d6a88", n: "#3b445a", e: "#14171c", // face, ears and legs, nose, eye
  D: "#5b6b86", d: "#434f66", C: "#fbf7ee", K: "#14171c", T: "#f07178", // the dog
}; // prettier-ignore

/** From the theme: the name of the colour in media/themes.css, and how much darker the letter is than that, from 0 to 1. */
export const THEMED: Record<string, [name: string, darker: number]> = {
  Y: ["--yellow", 0], y: ["--yellow", 0.2], // what needs the person, and the hard hat
  B: ["--hat-review", 0], b: ["--hat-review", 0.25], M: ["--hat-spec", 0], m: ["--hat-spec", 0.25], A: ["--hat-pr", 0], a: ["--hat-pr", 0.25],
  0: ["--mark-0", 0], 1: ["--mark-1", 0], 2: ["--mark-2", 0], 3: ["--mark-3", 0], // the paint of a project
  G: ["--green", 0], g: ["--green", 0.25], R: ["--red", 0], X: ["--base", 0], z: ["--quiet", 0], // signs
  H: ["--faint", 0], h: ["--faint", 0.2], q: ["--tuft", 0], // fence, post and grass
}; // prettier-ignore

/** These are as light as a light page, and get an edge there. */
export const PALE = "WwC";
