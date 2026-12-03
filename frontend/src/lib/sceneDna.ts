// Scene DNA: the visual constants every frame in a scene inherits.
// Set once in the scene recipe, never re-asked per shot.
export const STYLE_OPTIONS = [
  { value: "", label: "Style: Auto" },
  { value: "photorealistic, cinematic, realistic photography, natural lighting, film grain", label: "Style: Realistic" },
  { value: "cinematic film still, dramatic lighting, movie production quality, 35mm film", label: "Style: Cinematic" },
  { value: "cartoon style, animated, clean lines, vibrant colors, flat shading", label: "Style: Cartoon" },
  { value: "anime style, cel shading, detailed illustration, studio quality", label: "Style: Anime" },
  { value: "oil painting, painterly brushstrokes, classical art style, rich textures", label: "Style: Oil Painting" },
  { value: "digital painting, concept art style, detailed environment art", label: "Style: Concept Art" },
];

export const ASPECT_RATIOS = [
  { value: "16:9", label: "16:9", width: 1344, height: 768 },
  { value: "2.39:1", label: "2.39:1", width: 1344, height: 562 },
  { value: "2:1", label: "2:1", width: 1344, height: 672 },
  { value: "1.85:1", label: "1.85:1", width: 1344, height: 726 },
  { value: "4:3", label: "4:3", width: 1024, height: 768 },
  { value: "1:1", label: "1:1", width: 1024, height: 1024 },
  { value: "9:16", label: "9:16", width: 768, height: 1344 },
];
