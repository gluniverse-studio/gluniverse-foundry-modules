/** Foreground recipes for the editor. Apply one to any existing condition.
 *  The hex stores independent editable layers, never a pointer to this table. */
export const RECIPES = Object.freeze({
  ice: [
    { archetype: "flakes", drift: "left", scale: .7, opacity: .7, tintParticle: "#ddf8ff", tintGlow: "#7daee2" },
    { archetype: "frost", intensity: .75, tintParticle: "#b3edff", tintGlow: "#5096b7", blend: "screen" }
  ],
  wildfire: [
    { archetype: "mirage", tintParticle: "#ffa346", tintGlow: "#dc3826", speed: 1.4, opacity: .45 },
    { archetype: "embers", drift: "rise", tintParticle: "#f36313", tintGlow: "#ffe57b", blend: "add", intensity: .85 }
  ],
  equinox: [
    { archetype: "aurora", drift: "left", tintParticle: "#54edc2", tintGlow: "#9366f4", blend: "screen", speed: .65 },
    { archetype: "meteors", drift: "right", tintParticle: "#ceecff", tintGlow: "#669def", speed: .75, opacity: .8 }
  ],
  blossom: [
    { archetype: "petals", drift: "right", tintParticle: "#ffbed8", tintGlow: "#cb558b", scale: 1.35 },
    { archetype: "fireflies", drift: "still", tintParticle: "#fff6ab", tintGlow: "#ffb650", blend: "add" }
  ],
  tempest: [
    { archetype: "vortex", drift: "left", tintParticle: "#8c9fcc", tintGlow: "#364077", opacity: .85 },
    { archetype: "flashes", drift: "left", tintParticle: "#b4baff", tintGlow: "#9374ec", blend: "screen", opacity: .75 },
    { archetype: "shards", drift: "left", tintParticle: "#ffffff", tintGlow: "#aab8e2", opacity: .6, scale: .7 }
  ],
  omen: [
    { archetype: "shadow", tintParticle: "#413557", tintGlow: "#c72656" },
    { archetype: "eclipse", tintParticle: "#ff9961", tintGlow: "#ed3456", intensity: .8 },
    { archetype: "runes", drift: "rise", tintParticle: "#ffce8c", tintGlow: "#fc5a25", opacity: .72, blend: "screen" }
  ]
});
