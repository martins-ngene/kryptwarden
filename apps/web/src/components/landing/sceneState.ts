/** Shared, mutation-only state written by GSAP/pointer handlers and read in the R3F render loop.
 *  Kept in its own module so importing it doesn't pull three.js into the main bundle.
 *  intro: 0→1 particles gather · rise: 0→1 shield rises to centre · scroll: 0→1 shield → sphere */
export const sceneState = { scroll: 0, intro: 0, rise: 0, px: 0, py: 0 };
